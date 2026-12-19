'use strict';
// Runs inside Electron on the Windows builder, with a fresh disposable profile.
const {app,BrowserWindow,screen,ipcMain}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createDesktopWidget}=require('../electron/desktop-widget.cjs');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'studyflow-widget-native-'));
app.setPath('userData',profile);
const root=path.resolve(__dirname,'..');let widget,quitting=false,account='account-a';
const day=new Date().toLocaleDateString('sv-SE');let state={tasks:[{id:1,title:'原生浮窗测试',subject:'专业课',due:day,minutes:45,done:false}],examDate:'2028-12-23'};let opened;const nativeFailures=[];
const shots=path.join(root,'test-results/widget-transparent');fs.mkdirSync(shots,{recursive:true});
const wait=async check=>{const deadline=Date.now()+15000;while(Date.now()<deadline){if(await check())return;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('native widget did not reach expected state');};
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 try{
  widget=createDesktopWidget({BrowserWindow,screen,ipcMain,baseDir:profile,root,getState:()=>state,getWorkspaceId:()=>account,isQuitting:()=>quitting,onOpen:input=>{opened=input;}});
  widget.restore();assert.equal(BrowserWindow.getAllWindows().length,0);widget.open();let win=BrowserWindow.getAllWindows()[0];
  await wait(()=>win.webContents.executeJavaScript("document.querySelector('#tasks')?.textContent.includes('原生浮窗测试')"));await wait(()=>win.isVisible());if(!win.isAlwaysOnTop())nativeFailures.push('Windows native always-on-top flag is false despite pinned preference');
  assert.equal(win.getBackgroundColor().slice(0,7),'#000000');assert.equal(win.getOpacity(),1,'whole-window opacity must leave text opaque');
  const initial=await win.webContents.capturePage();fs.writeFileSync(path.join(shots,'native-translucent.png'),initial.toPNG());assert.equal(initial.toBitmap()[3],0,'native renderer corner has alpha zero');
  await win.webContents.executeJavaScript("document.querySelector('#appearance').click()");await wait(()=>win.webContents.executeJavaScript("!document.querySelector('#appearance-panel').hidden"));
  await win.webContents.executeJavaScript("document.querySelector('[data-opacity=\"0\"]').click()");await wait(()=>win.webContents.executeJavaScript("document.body.style.getPropertyValue('--background-alpha')==='0'"));
  await win.webContents.executeJavaScript("document.querySelector('#text-tone').value='light';document.querySelector('#text-tone').dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#appearance-close').click()");await wait(()=>win.webContents.executeJavaScript("document.body.dataset.textTone==='light'&&document.querySelector('#appearance-panel').hidden===true"));
  const clear=await win.webContents.capturePage();fs.writeFileSync(path.join(shots,'native-transparent.png'),clear.toPNG());assert.equal(clear.toBitmap()[3],0);assert.equal(await win.webContents.executeJavaScript("getComputedStyle(document.querySelector('#exam-days')).opacity"),'1');
  await win.webContents.executeJavaScript("document.querySelector('#pin').click()");await wait(()=>win.webContents.executeJavaScript("document.querySelector('#pin').getAttribute('aria-pressed')==='false'"));assert.equal(win.isAlwaysOnTop(),false);
  const replace=async selector=>{const previous=win;await previous.webContents.executeJavaScript(`document.querySelector('${selector}').click()`).catch(error=>{if(!previous.isDestroyed())throw error;});await wait(()=>{const next=BrowserWindow.getAllWindows().find(w=>w!==previous);if(next){win=next;return true;}return false;});await wait(()=>win.isVisible());await wait(()=>win.webContents.executeJavaScript("!!document.querySelector('#tasks')?.textContent.includes('原生浮窗测试')"));assert(previous.isDestroyed());assert.equal(win.isResizable(),false);assert.equal(win.getBackgroundColor().slice(0,7),'#000000');};
  await replace('#collapse');assert.equal(win.getBounds().height,144);
  await replace('#appearance');assert.equal(win.getBounds().height,440,'opening controls from collapsed state safely expands');
  await wait(()=>win.webContents.executeJavaScript("!document.querySelector('#appearance-panel').hidden"));
  await win.webContents.executeJavaScript("document.querySelector('#appearance-close').click()");
  const restored=await win.webContents.executeJavaScript('window.studyflowWidget.load()');assert.equal(restored.summary.backgroundOpacity,0);assert.equal(restored.summary.textTone,'light');
  await win.webContents.executeJavaScript("document.querySelector('.task').click()");await wait(()=>opened?.id===1);
  account='account-b';state={tasks:[],examDate:''};widget.refresh();await wait(()=>win.webContents.executeJavaScript("document.querySelector('#tasks').textContent.includes('今天还没有安排任务')"));
  const denied=await win.webContents.executeJavaScript("window.studyflowWidget.action({type:'task',id:1,workspaceId:'account-a'})");assert.equal(denied.ok,false);
  const intruder=new BrowserWindow({show:false,webPreferences:{preload:path.join(root,'electron','widget-preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false}});await intruder.loadFile(path.join(root,'dist','widget.html'));const read=await intruder.webContents.executeJavaScript('window.studyflowWidget.load()');assert.equal(read.ok,false,'second renderer cannot read data');intruder.destroy();
  await win.webContents.executeJavaScript("document.querySelector('#close').click()");await wait(()=>BrowserWindow.getAllWindows().length===0);assert.equal(JSON.parse(fs.readFileSync(path.join(profile,'desktop-widget.json'))).enabled,false);
  console.log('PASS Windows transparent widget: alpha corners, opaque text, opacity/text presets, recreation, preference retention and safe account isolation');
  assert.deepEqual(nativeFailures,[],'native window manager checks');
  console.log('PASS Windows native widget: real isolated renderer, visible window, pin/collapse sizes, task navigation, account reset, stale action, foreign renderer denied and close destroys resources');
  quitting=true;widget.close();app.exit(0);
 }catch(error){console.error(error);quitting=true;widget?.close();app.exit(1);}
}).catch(error=>{console.error(error);app.exit(1);});
