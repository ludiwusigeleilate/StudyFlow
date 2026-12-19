'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createDesktopWidget}=require('../electron/desktop-widget.cjs');
const {widgetSummary,clampBounds}=require('../electron/widget-core.cjs');
const day='2026-10-14';let account='a';let data={tasks:[{id:1,title:'<script>private</script>',due:day,subject:'法学',minutes:30,done:false},{id:2,title:'已完成',due:day,done:true},{id:3,title:'逾期',due:'2026-10-13',done:false}],notes:[{content:'private notes'}],profile:{avatar:'private avatar'},settings:{examToolsEnabled:true},examDate:'2026-12-19',cloudConfig:{anonKey:'private'}};
const summary=widgetSummary(data,account,new Date('2026-10-14T12:00:00'));assert.equal(summary.days,66);assert.equal(summary.completed,1);assert.equal(summary.tasks.length,2);assert(!JSON.stringify(summary).includes('private notes'));assert(!('notes' in summary));assert(!('profile' in summary));assert(!('cloudConfig' in summary));assert.equal(widgetSummary(data,account,new Date('2026-10-15T12:00:00')).todayTotal,0);
assert.equal(clampBounds({x:99999,y:-99999},[{x:-1920,y:0,width:1920,height:1080},{x:0,y:0,width:1920,height:1080}]).x,-360,'disconnected monitor is clamped');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studyflow-widget-')),handlers=new Map(),windows=[],opened=[];let quitting=false;
assert.equal(widgetSummary({...data,examDateEstimated:true},account).examDateEstimated,true,'reference date marker reaches widget renderer');
const generalWidget=widgetSummary({...data,settings:{examToolsEnabled:false}},account,new Date('2026-10-14T12:00:00'));assert.equal(generalWidget.examDate,'');assert.equal(generalWidget.days,null,'disabled exam tools do not add a countdown to the widget');
class Win{
 constructor(opts){this.opts=opts;this.bounds={x:opts.x,y:opts.y,width:opts.width,height:opts.height};this.events={};this.webContents={send:(name,value)=>{this.last=value;},on:()=>{},setWindowOpenHandler:()=>{}};windows.push(this);}
 once(n,fn){this.events[n]=fn;}on(n,fn){this.events[n]=fn;}loadFile(v){this.file=v;}loadURL(v){this.url=v;}show(){this.shown=true;}isDestroyed(){return !!this.destroyed;}getBounds(){return this.bounds;}setAlwaysOnTop(v){this.top=v;}setResizable(v){this.opts.resizable=v;}setSize(w,h){if(!this.opts.resizable)return;this.bounds.width=w;this.bounds.height=h;}close(){this.events.close?.();this.destroy();}destroy(){this.destroyed=true;this.events.closed?.();}
}
try{
 const args={BrowserWindow:Win,screen:{getAllDisplays:()=>[{workArea:{x:0,y:0,width:1920,height:1080}}]},ipcMain:{handle:(n,fn)=>handlers.set(n,fn)},baseDir:dir,root:path.resolve(__dirname,'..'),getState:()=>data,getWorkspaceId:()=>account,onOpen:item=>opened.push(item),isQuitting:()=>quitting};
 const controller=createDesktopWidget(args);controller.restore();assert.equal(windows.length,0,'disabled float allocates no renderer');controller.open();let win=windows[0],sender={sender:win.webContents};win.events['ready-to-show']();assert.equal(win.opts.webPreferences.sandbox,true);assert.equal(win.opts.webPreferences.backgroundThrottling,true);assert(win.file.endsWith('widget.html'));assert.equal(handlers.get('studyflow:widget:load')({sender:{}}).ok,false);
 const action=input=>handlers.get('studyflow:widget:action')(sender,input);
 assert.equal(win.opts.transparent,true,'native window must be transparent');assert.equal(win.opts.backgroundColor,'#00000000');
 assert.equal(action({type:'appearance',backgroundOpacity:0,textTone:'light'}).ok,true);assert.equal(win.last.backgroundOpacity,0);assert.equal(win.last.textTone,'light');
 for(const backgroundOpacity of [-1,101,NaN,'50'])assert.equal(action({type:'appearance',backgroundOpacity}).ok,false);
 assert.equal(action({type:'appearance',textTone:'invalid'}).ok,false);
 assert.equal(handlers.get('studyflow:widget:action')({sender:{}},{type:'appearance',backgroundOpacity:0}).ok,false);
 const rename=fs.renameSync;
 try{fs.renameSync=()=>{throw Error('fixture preference save failure');};assert.equal(action({type:'appearance',backgroundOpacity:90}).ok,false);}
 finally{fs.renameSync=rename;}
 assert.equal(handlers.get('studyflow:widget:load')(sender).summary.backgroundOpacity,0,'failed native preference write rolls back state');
 const collapse=()=>{const previous=win;assert(action({type:'collapse'}).ok);win=windows.at(-1);sender={sender:win.webContents};assert.notEqual(previous,win,'transparent size changes recreate a fixed-size window');assert(previous.destroyed);win.events['ready-to-show']();};
 action({type:'pin'});assert.equal(win.top,false);collapse();assert.equal(win.bounds.height,144);assert.equal(win.last.collapsed,true);assert.equal(win.opts.resizable,false);collapse();assert.equal(win.bounds.height,440);assert.equal(win.opts.resizable,false);collapse();
 action({type:'task',id:1,workspaceId:'a'});assert.equal(opened[0].id,1);account='b';data={tasks:[],examDate:''};controller.refresh();assert.equal(win.last.tasks.length,0,'old account records cleared');assert.equal(action({type:'task',id:1,workspaceId:'a'}).ok,false,'stale task action rejected');assert.equal(action({type:'ai',workspaceId:'b'}).ok,false);
 action({type:'close'});assert(win.destroyed);assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'desktop-widget.json'))).enabled,false,'close destroys and disables startup');controller.open();quitting=true;controller.close();assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'desktop-widget.json'))).enabled,true,'app exit preserves startup choice');
 const restart=createDesktopWidget(args);restart.restore();assert.equal(windows.at(-1).opts.height,144,'collapsed preference restored');windows.at(-1).events['ready-to-show']();assert.equal(windows.at(-1).last.backgroundOpacity,0);assert.equal(windows.at(-1).last.textTone,'light','appearance persists through restart');restart.close();
 console.log('PASS widget: minimal summary, no credentials, midnight, monitor clamp, lazy allocation, sandbox and sender guard, pin/collapse, stale account action, close/restart lifecycle');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
