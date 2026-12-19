'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');

async function run() {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studyflow-main-test-'));
  fs.writeFileSync(path.join(dir,'cloud-connection.json'),JSON.stringify({provider:'supabase',url:'https://abcdefghijklmnopqrst.supabase.co',anonKey:'sb_publishable_desktop_fixture_key_123456789'}));
  const appEvents={};
  const ipcHandlers=new Map();
  let tray, window, quitCalled=false, savedSnapshot,holdSnapshot=null,holdLogout=null;
  const netFetchCalls=[],openedReferences=[];
  // Keep the legacy CloudBase IPC regression independent of the publisher's current default.
  const envId='studyflow-desktop-test';
  const publisherFixture={configured:true,configuration:{provider:'cloudbase',envId,anonKey:`e30.${Buffer.from(JSON.stringify({role:'anon',sub:'anon',aud:envId})).toString('base64url')}.signature`}};
  class MockWindow {
    constructor(options){this.options=options;this.events={};this.webContents={
      setWindowOpenHandler:fn=>{this.openReference=fn;},on(){},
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
  const electron={app,BrowserWindow:MockWindow,Tray:MockTray,shell:{openExternal:async url=>{openedReferences.push(url);}},
    Menu:{buildFromTemplate:items=>items},Notification:MockNotification,
    net:{fetch:async(url,options)=>{
      netFetchCalls.push({url,options});
      if(url.includes('.supabase.co')){
        assert.equal(options.headers.apikey,'sb_publishable_desktop_fixture_key_123456789');
        const user={id:'12345678-1234-1234-1234-123456789012',email:'trial@example.org'};
        if(url.endsWith('/auth/v1/signup'))return {ok:true,status:200,text:async()=>JSON.stringify({user})};
        if(url.includes('/auth/v1/token?')||url.endsWith('/auth/v1/verify'))return {ok:true,status:200,text:async()=>JSON.stringify({access_token:'fixture.access.token',refresh_token:'supabase-refresh-fixture',expires_in:3600,user})};
        if(url.endsWith('/auth/v1/user'))return {ok:true,status:200,text:async()=>JSON.stringify(user)};
        if(url.endsWith('/auth/v1/recover'))return {ok:true,status:200,text:async()=>JSON.stringify({})};
        if(url.endsWith('/auth/v1/settings'))return {ok:true,status:200,text:async()=>JSON.stringify({external:{email:true}})};
        if(url.includes('/rest/v1/'))return {ok:true,status:200,text:async()=>JSON.stringify([])};
        if(url.endsWith('/auth/v1/logout'))return {ok:true,status:200,text:async()=>JSON.stringify({})};
        throw Error('Unexpected Supabase fixture request');
      }
      if(url.endsWith('/auth/v1/verification'))return {ok:true,status:200,text:async()=>JSON.stringify({verification_id:'demo-verification',expires_in:600,is_user:false})};
      if(url.endsWith('/auth/v1/verification/verify'))return {ok:true,status:200,text:async()=>JSON.stringify({verification_token:'demo-verified'})};
      if((url.endsWith('/auth/v1/signup')||url.endsWith('/auth/v1/signin'))&&url.includes('tcloudbasegateway.com'))return {ok:true,status:200,text:async()=>JSON.stringify({access_token:'mock-access',refresh_token:'mock-refresh',sub:'1234567',expires_in:3600})};
      if(url.includes('/v1/rdb/rest/studyflow_snapshots')){if(holdSnapshot)await holdSnapshot;return {ok:true,status:200,text:async()=>JSON.stringify([])};}
      if(url.endsWith('/auth/v1/user/signout')&&holdLogout)await holdLogout;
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
        if(name==='./desktop-widget.cjs')return require('../electron/desktop-widget.cjs');
        if(name==='./database.cjs')return require('../electron/database.cjs');
        if(name==='./sync-engine.cjs')return require('../electron/sync-engine.cjs');
        if(name==='./reminder-core.cjs')return require('../electron/reminder-core.cjs');
        if(name==='./ai-key-vault.cjs')return require('../electron/ai-key-vault.cjs');
        if(name==='./cloudbase-service.cjs')return require('../electron/cloudbase-service.cjs');
        if(name==='./cloud-service.cjs')return require('../electron/cloud-service.cjs');
        if(name==='./cloud-connection-store.cjs')return require('../electron/cloud-connection-store.cjs');
        if(name==='./update-service.cjs')return require('../electron/update-service.cjs');
        if(name==='electron-updater')return {autoUpdater:{}};
        if(name==='./ai-service.cjs')return {createAIService:options=>{const service=require('../electron/ai-service.cjs').createAIService(options),ask=service.ask;service.ask=async input=>input?.purpose==='reference-fixture'?{ok:true,webSources:[{url:'https://example.edu.cn/preparation'},{url:'javascript:alert(1)'},{url:'https://user:password@example.com/'}]}:ask(input);return service;}};
        if(name==='./workspaces.cjs')return require('../electron/workspaces.cjs');
        if(name==='./secure-session.cjs')return require('../electron/secure-session.cjs');
        if(name==='./public-cloud-config.cjs')return {readPublicCloudConfig:()=>publisherFixture};
        if(name==='./portable-config.cjs')return require('../electron/portable-config.cjs');
        return require(name);
      },
      __dirname:path.join(__dirname,'..','electron'),
      process:{argv:['electron','main.cjs','--studyflow-dev'],platform:'win32'},
      URL,console,setInterval:()=>1,clearInterval:()=>{},setTimeout:()=>1,clearTimeout:()=>{},
    },{filename:'electron/main.cjs'});
    await new Promise(resolve=>setImmediate(resolve));
    assert(window,'desktop window created');
    const reference=require('../shared/kaoyan-guide.json').sources[0].url;
    assert.equal(window.openReference({url:reference}).action,'deny');
    window.openReference({url:reference+'?extra=blocked'});window.openReference({url:'https://untrusted.example.org/'});
    assert.deepEqual(openedReferences,[reference],'only bundled source links may open an external browser');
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
    await ipcHandlers.get('studyflow:ai:ask')(sender,{purpose:'reference-fixture'});
    window.openReference({url:'https://example.edu.cn/preparation'});window.openReference({url:'javascript:alert(1)'});window.openReference({url:'https://user:password@example.com/'});
    assert.deepEqual(openedReferences,[reference,'https://example.edu.cn/preparation'],'validated dynamic search source opens externally, dangerous links remain blocked');
    const valid={tasks:[],notes:[],sessions:[],checkins:[],theme:'dark'};
    assert.equal(ipcHandlers.get('studyflow:data:save')(sender,valid).ok,true);
    assert.equal((await ipcHandlers.get('studyflow:data:load')(sender)).data.theme,'dark');
    assert.equal((await ipcHandlers.get('studyflow:data:load')({sender:{}})).ok,false,'untrusted IPC sender rejected');
    assert.equal(ipcHandlers.get('studyflow:ai:status')(sender).configured,false,'API key empty on boot');
    const bundledConfig=publisherFixture;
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
      ipcHandlers.get('studyflow:data:save')(sender,{...valid,theme:'light'});
      let releaseSync,releaseLogout;
      holdSnapshot=new Promise(resolve=>{releaseSync=resolve;});
      const stalledSync=ipcHandlers.get('studyflow:cloud:sync')(sender);await new Promise(resolve=>setImmediate(resolve));
      holdLogout=new Promise(resolve=>{releaseLogout=resolve;});
      const leaving=ipcHandlers.get('studyflow:cloud:signout')(sender);
      assert.equal(await Promise.race([leaving.then(()=>true),new Promise(resolve=>setImmediate(()=>resolve(false)))]),true,'desktop signout must not wait for cloud sync or remote signout');
      const signedOut=await ipcHandlers.get('studyflow:cloud:status')(sender);
      assert.equal(signedOut.user,null);assert.equal(signedOut.workspace.kind,'guest');
      assert.equal((await ipcHandlers.get('studyflow:data:load')(sender)).data.theme,'dark','guest cache stays intact');
      releaseSync();assert.equal((await stalledSync).ok,false,'stale account sync is discarded');holdSnapshot=null;
      releaseLogout();holdLogout=null;
      assert((await ipcHandlers.get('studyflow:cloud:signin')(sender,{email:'new@example.org',password:'example-strong-password'})).ok);
      assert.equal((await ipcHandlers.get('studyflow:data:load')(sender)).data.theme,'light','account cache survives offline signout');
    }

    const beforeFixed=await ipcHandlers.get('studyflow:cloud:status')(sender);
    fs.writeFileSync(path.join(dir,'cloud-connection.json'),'{invalid legacy preferences');
    for(const input of [{provider:'supabase'},{provider:'postgres',url:'https://other.example.com'},{provider:'publisher'}])assert.equal((await ipcHandlers.get('studyflow:cloud:configure')(sender,input)).ok,false);
    assert.equal((await ipcHandlers.get('studyflow:cloud:status')(sender)).provider,beforeFixed.provider,'connection remains publisher-owned');
    assert.equal((await ipcHandlers.get('studyflow:data:load')(sender)).data.theme,'light','rejected switching preserves the active account cache');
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
    if(!tray?.destroyed)appEvents['before-quit']?.();
    fs.rmSync(dir,{recursive:true,force:true});
  }
}

run().catch(error=>{console.error(error);process.exitCode=1;});
