'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');

async function run() {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studyflow-main-test-'));
  const appEvents={};
  const ipcHandlers=new Map();
  let tray, window, quitCalled=false, savedSnapshot;
  const netFetchCalls=[];
  class MockWindow {
    constructor(options){this.options=options;this.events={};this.webContents={
      setWindowOpenHandler(){},on(){},
    };window=this;this.hidden=false;}
    once(key,fn){this.events[key]=fn;}
    on(key,fn){this.events[key]=fn;}
    loadURL(value){this.url=value;}
    loadFile(value){this.file=value;}
    hide(){this.hidden=true;}
    show(){this.hidden=false;}
    focus(){this.focused=true;}
    isDestroyed(){return false;}
    isMinimized(){return false;}
  }
  MockWindow.getAllWindows=()=>window?[window]:[];
  class MockTray {
    constructor(icon){this.icon=icon;this.events={};tray=this;}
    setToolTip(text){this.tooltip=text;}
    setContextMenu(menu){this.menu=menu;}
    on(key,fn){this.events[key]=fn;}
    destroy(){this.destroyed=true;}
  }
  class MockNotification {
    static isSupported(){return true;}
    constructor(options){this.options=options;}
    on(){}
    show(){}
  }
  const app={
    requestSingleInstanceLock:()=>true,whenReady:()=>Promise.resolve(),getPath:()=>dir,
    isPackaged:false,setAppUserModelId(){},on(key,fn){appEvents[key]=fn;},
    quit(){quitCalled=true;},
  };
  const electron={app,BrowserWindow:MockWindow,Tray:MockTray,
    Menu:{buildFromTemplate:items=>items},Notification:MockNotification,
    net:{fetch:async(url,options)=>{
      netFetchCalls.push({url,options});
      if(url.endsWith('/auth/v1/verification'))return {ok:true,status:200,text:async()=>JSON.stringify({verification_id:'demo-verification',expires_in:600,is_user:false})};
      if(url.endsWith('/auth/v1/verification/verify'))return {ok:true,status:200,text:async()=>JSON.stringify({verification_token:'demo-verified'})};
      if(url.endsWith('/auth/v1/signup')&&url.includes('tcloudbasegateway.com'))return {ok:true,status:200,text:async()=>JSON.stringify({access_token:'mock-access',refresh_token:'mock-refresh',sub:'1234567',expires_in:3600})};
      return {ok:true,status:200,text:async()=>''};
    }},
    ipcMain:{handle:(name,fn)=>ipcHandlers.set(name,fn)},
    dialog:{showErrorBox:()=>{throw new Error('Database startup failed');}},
  };
  const source=fs.readFileSync(path.join(__dirname,'..','electron','main.cjs'),'utf8');
  try {
    vm.runInNewContext(source,{
      require(name){
        if(name==='electron')return electron;
        if(name==='./database.cjs')return {openStudyDatabase:()=>({
          loadState:()=>savedSnapshot||null,
          saveState:state=>{savedSnapshot=state;return {ok:true};},
          close(){},
        })};
        if(name==='./reminder-core.cjs')return require('../electron/reminder-core.cjs');
        if(name==='./ai-service.cjs')return require('../electron/ai-service.cjs');
        if(name==='./ai-key-vault.cjs')return require('../electron/ai-key-vault.cjs');
        if(name==='./cloudbase-service.cjs')return require('../electron/cloudbase-service.cjs');
        if(name==='./cloud-service.cjs')return require('../electron/cloud-service.cjs');
        if(name==='./cloud-connection-store.cjs')return require('../electron/cloud-connection-store.cjs');
        if(name==='./update-service.cjs')return require('../electron/update-service.cjs');
        if(name==='electron-updater')return {autoUpdater:{}};
        if(name==='./workspaces.cjs')return require('../electron/workspaces.cjs');
        if(name==='./secure-session.cjs')return require('../electron/secure-session.cjs');
        if(name==='./public-cloud-config.cjs')return require('../electron/public-cloud-config.cjs');
        if(name==='./portable-config.cjs')return require('../electron/portable-config.cjs');
        return require(name);
      },
      __dirname:path.join(__dirname,'..','electron'),
      process:{argv:['electron','main.cjs','--studyflow-dev'],platform:'win32'},
      console,setInterval:()=>1,clearInterval:()=>{},
    },{filename:'electron/main.cjs'});
    await new Promise(resolve=>setImmediate(resolve));
    assert(window,'desktop window created');
    assert.equal(window.options.webPreferences.backgroundThrottling,false,'tray background timer is not intentionally throttled');
    assert(tray&&tray.icon.endsWith('.ico'),'Windows tray icon created');
    assert.match(window.url,/127\.0\.0\.1:5173/,'development URL loaded');
    let prevented=false;
    window.events.close({preventDefault(){prevented=true;}});
    assert(prevented&&window.hidden,'window close hides to tray');
    tray.events['double-click']();
    assert.equal(window.hidden,false,'tray double-click restores the window');
    assert.equal(window.focused,true,'restored window gets focus');

    const sender={sender:window.webContents};
    const valid={tasks:[],notes:[],sessions:[],checkins:[],theme:'dark'};
    assert.equal(ipcHandlers.get('studyflow:data:save')(sender,valid).ok,true);
    assert.equal((await ipcHandlers.get('studyflow:data:load')(sender)).data.theme,'dark');
    assert.equal((await ipcHandlers.get('studyflow:data:load')(sender)).workspaceKind,'guest');
    assert.equal((await ipcHandlers.get('studyflow:data:load')({sender:{}})).ok,false,'untrusted IPC sender rejected');
    assert.equal(ipcHandlers.get('studyflow:ai:status')(sender).configured,false,'API key empty on boot');
    const bundledConfig=require('../electron/public-cloud-config.cjs').readPublicCloudConfig(
      path.join(__dirname,'..','cloud','studyflow-cloud.json'));
    const cloudStatus=await ipcHandlers.get('studyflow:cloud:status')(sender);
    assert.equal(cloudStatus.configured,bundledConfig.configured,'cloud status matches bundled public configuration');
    if(bundledConfig.configured)assert.equal(cloudStatus.managed,true,'publisher public cloud project is managed');
    assert.equal(ipcHandlers.get('studyflow:cloud:status')({sender:{}}).ok,false,'secure cloud IPC');
    if(cloudStatus.configured){
      const code=await ipcHandlers.get('studyflow:cloud:send-code')(sender,{email:'new@example.org'});
      assert.equal(code.ok,true,'CloudBase sends email verification before signup');
      const signup=await ipcHandlers.get('studyflow:cloud:signup')(sender,{email:'new@example.org',password:'example-strong-password',verificationCode:'123456'});
      assert.equal(signup.ok,true,'CloudBase signup completes after verification');
      assert.equal(netFetchCalls.length,3,'CloudBase verification and signup use Electron network stack');
      assert.match(netFetchCalls[2].url,/\/auth\/v1\/signup$/);
      assert.equal(netFetchCalls[2].options.headers.Authorization,undefined,'CloudBase signup does not send a JWT header');
      assert.equal((await ipcHandlers.get('studyflow:cloud:status')(sender)).workspace.kind,'account');
    }

    const quitItem=tray.menu.find(item=>item.label==='退出 StudyFlow');
    quitItem.click();
    assert(quitCalled,'tray Quit actually calls app.quit');
    prevented=false;
    window.events.close({preventDefault(){prevented=true;}});
    assert.equal(prevented,false,'quit bypasses close-to-tray interception');
    appEvents['before-quit']();
    assert.equal(tray.destroyed,true,'tray removed when quitting');
    console.log('PASS Electron shell mock: tray hide/restore/quit, secure database IPC');
  } finally {
    fs.rmSync(dir,{recursive:true,force:true});
  }
}

run().catch(error=>{console.error(error);process.exitCode=1;});
