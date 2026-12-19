'use strict';
const fs=require('node:fs'),path=require('node:path');
const {widgetSummary,clampBounds}=require('./widget-core.cjs');
function createDesktopWidget({BrowserWindow,screen,ipcMain,baseDir,root,devUrl,getState,getWorkspaceId,onOpen,isQuitting}){
 let win=null,timer=null,last='',moveTimer=null,appearanceOpen=false;
 const settingsPath=path.join(baseDir,'desktop-widget.json');let preferences={enabled:false,pinned:true,collapsed:false,backgroundOpacity:78,textTone:'auto'};
 try{const raw=JSON.parse(fs.readFileSync(settingsPath,'utf8'));preferences={enabled:raw.enabled===true,pinned:raw.pinned!==false,collapsed:raw.collapsed===true,bounds:raw.bounds,backgroundOpacity:Number.isInteger(raw.backgroundOpacity)&&raw.backgroundOpacity>=0&&raw.backgroundOpacity<=100?raw.backgroundOpacity:78,textTone:['auto','light','dark'].includes(raw.textTone)?raw.textTone:'auto'};}catch{}
 const save=()=>{try{fs.writeFileSync(settingsPath+'.tmp',JSON.stringify(preferences));fs.renameSync(settingsPath+'.tmp',settingsPath);return true;}catch(error){console.warn('浮窗设置保存失败：',error.message);return false;}};
 const summary=()=>({...widgetSummary(getState(),getWorkspaceId()),pinned:preferences.pinned,collapsed:preferences.collapsed,backgroundOpacity:preferences.backgroundOpacity,textTone:preferences.textTone,appearanceOpen});
 function refresh(){if(!win||win.isDestroyed())return;const next=summary(),signature=JSON.stringify(next);if(signature!==last){last=signature;win.webContents.send('studyflow:widget:update',next);}}
 function rememberBounds(){if(!win||win.isDestroyed())return;const bounds=win.getBounds();preferences.bounds={x:bounds.x,y:bounds.y};save();}
 function recreate(){
  // A transparent window must stay non-resizable. Recreate at the desired
  // height instead of temporarily changing the native resizable style.
  rememberBounds();clearInterval(timer);clearTimeout(moveTimer);timer=null;
  const previous=win;win=null;previous?.destroy();return open();
 }
 function open(){
  if(win&&!win.isDestroyed()){win.show();refresh();return {ok:true};}
  preferences.enabled=true;save();
  const areas=screen.getAllDisplays().map(display=>display.workArea),bounds=clampBounds(preferences.bounds,areas);
  win=new BrowserWindow({...bounds,height:preferences.collapsed?144:440,minWidth:320,minHeight:144,frame:false,resizable:false,show:false,skipTaskbar:true,alwaysOnTop:preferences.pinned,transparent:true,hasShadow:false,backgroundColor:'#00000000',title:'StudyFlow 桌面浮窗',icon:path.join(root,'assets','studyflow.png'),webPreferences:{preload:path.join(root,'electron','widget-preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,backgroundThrottling:true}});
  const instance=win;
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',event=>event.preventDefault());
  win.once('ready-to-show',()=>{if(win!==instance)return;win.show();win.setAlwaysOnTop(preferences.pinned,'floating');last='';refresh();});
  win.on('move',()=>{clearTimeout(moveTimer);moveTimer=setTimeout(rememberBounds,300);});
  win.on('close',()=>{rememberBounds();if(!isQuitting()){preferences.enabled=false;save();}});
  win.on('closed',()=>{if(win!==instance)return;win=null;clearInterval(timer);clearTimeout(moveTimer);timer=null;last='';});
  if(devUrl)win.loadURL(devUrl+'/widget.html');else win.loadFile(path.join(root,'dist','widget.html'));
  timer=setInterval(refresh,30_000);return {ok:true};
 }
 ipcMain.handle('studyflow:widget:load',event=>event.sender===win?.webContents?{ok:true,summary:summary()}:{ok:false,error:'不允许的读取来源'});
 ipcMain.handle('studyflow:widget:action',(event,input)=>{
  if(event.sender!==win?.webContents)return {ok:false,error:'不允许的调用来源'};
  if(input?.type==='close'){win.close();return {ok:true};}
  if(input?.type==='appearance'){
   if(input.backgroundOpacity!==undefined&&(!Number.isInteger(input.backgroundOpacity)||input.backgroundOpacity<0||input.backgroundOpacity>100))return {ok:false,error:'背景透明度需要在 0–100% 之间'};
   if(input.textTone!==undefined&&!['auto','light','dark'].includes(input.textTone))return {ok:false,error:'不支持的文字颜色'};
   const previous=preferences;
   preferences={...preferences,...(input.backgroundOpacity!==undefined?{backgroundOpacity:input.backgroundOpacity}:{}),...(input.textTone!==undefined?{textTone:input.textTone}:{})};
   if(!save()){preferences=previous;return {ok:false,error:'浮窗外观未能保存，请检查目录权限后重试'};}
   refresh();return {ok:true};
  }
  if(input?.type==='appearance-panel'){
   if(typeof input.open!=='boolean')return {ok:false,error:'无效的外观面板状态'};
   appearanceOpen=input.open;
   if(appearanceOpen&&preferences.collapsed){preferences.collapsed=false;save();return recreate();}
   refresh();return {ok:true};
  }
  if(input?.type==='pin'){preferences.pinned=!preferences.pinned;win.setAlwaysOnTop(preferences.pinned,'floating');save();refresh();return {ok:true};}
  if(input?.type==='collapse'){preferences.collapsed=!preferences.collapsed;appearanceOpen=false;save();return recreate();}
  if(['open','settings','task'].includes(input?.type)){
   if(input.workspaceId!==getWorkspaceId()){refresh();return {ok:false,error:'账号已切换，请重试'};}
   const task=input.type==='task'?getState()?.tasks?.find(task=>task.id===input.id):null;
   if(input.type==='task'&&!task){refresh();return {ok:false,error:'任务已更新或删除'};}
   onOpen({type:input.type,id:task?.id});return {ok:true};
  }
  return {ok:false,error:'未知操作'};
 });
 return {open,refresh,restore:()=>{if(preferences.enabled)open();},close:()=>{clearInterval(timer);clearTimeout(moveTimer);win?.destroy();win=null;}};
}
module.exports={createDesktopWidget};
