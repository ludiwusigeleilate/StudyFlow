'use strict';
// Runs against the generated Windows archive with a disposable app profile.
const {app,BrowserWindow,net,safeStorage}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRequire}=require('node:module');
const Module=require('node:module');
const root=path.resolve(__dirname,'..');
const unpacked=process.env.STUDYFLOW_PACKAGED_DIR?path.resolve(process.env.STUDYFLOW_PACKAGED_DIR):path.join(root,'release','win-unpacked');
const archive=path.join(unpacked,'resources','app.asar');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'studyflow-packaged-'));
app.setPath('userData',profile);
const timeout=setTimeout(()=>{console.error('Packaged application did not initialize');app.exit(1);},30000);

function seedPreviousProfile(previousArchive){
  const previous=path.resolve(previousArchive);
  assert(fs.existsSync(previous),'previous application archive is required');
  assert.notEqual(previous,archive,'upgrade must start from a different package');
  const requirePrevious=createRequire(path.join(previous,'package.json'));
  const {createWorkspaceStore}=requirePrevious('./electron/workspaces.cjs');
  const {createSecureSessionStore}=requirePrevious('./electron/secure-session.cjs');
  const {validateCloudConfiguration}=requirePrevious('./electron/cloud-service.cjs');
  const config=validateCloudConfiguration(requirePrevious('./cloud/studyflow-cloud.json'));
  assert(!config.error,'previous package must have a valid cloud configuration');
  const userId='10000000-0000-4000-8000-000000000001';
  const records={
    tasks:[{id:42,title:'升级前的高数任务',subject:'数学',minutes:45,actual:25,done:false,priority:'中',due:'2026-11-09',description:'教材第三章'}],
    notes:[{id:43,type:'mistake',title:'升级前的导数错题',content:'记得判断定义域。',subject:'数学',updated:'2026-11-09',reviewCount:2,nextReview:'2026-11-13'}],
    sessions:[{id:44,taskId:42,subject:'数学',date:'2026-11-09',minutes:25}],
    checkins:[],profile:{nickname:'升级测试账号',examYear:2028},settings:{appearance:'ghibli',onboardingVersion:2},theme:'dark',page:'notes'
  };
  const workspaces=createWorkspaceStore({baseDir:profile});
  let account;
  try{
    workspaces.saveState({...records,notes:[],sessions:[],tasks:[{...records.tasks[0],title:'隔离的访客任务'}]});
    account=workspaces.switchTo({envId:config.envId,userId});
    workspaces.saveState(records);
  }finally{workspaces.close();}
  const sessions=createSecureSessionStore(path.join(profile,'cloud-session.enc'),safeStorage);
  assert(sessions.save({...config,userId,email:'upgrade-test@example.invalid',refreshToken:'fixture-offline-upgrade-token'}),'previous application encrypted its offline account');
  return {records,workspaceId:account.workspaceId};
}

async function verify(){
  assert(fs.existsSync(archive),'build the Windows installer before running this check');
  const compareTree=relative=>{
    const source=path.join(root,relative);
    for(const item of fs.readdirSync(source,{withFileTypes:true})){
      const name=path.join(relative,item.name);
      if(item.isDirectory())compareTree(name);
      else assert(fs.readFileSync(path.join(root,name)).equals(fs.readFileSync(path.join(archive,name))),`stale packaged file: ${name}`);
    }
  };
  for(const directory of ['electron','shared','dist'])compareTree(directory);
  assert.equal(JSON.parse(fs.readFileSync(path.join(archive,'package.json'))).version,JSON.parse(fs.readFileSync(path.join(root,'package.json'))).version,'packaged version matches release source');
  for(const name of ['@capacitor/cli','@capacitor/android','@capacitor/ios','vue','@vue/compiler-sfc','native-run']){
    assert(!fs.existsSync(path.join(archive,'node_modules',name,'package.json')),`${name} must stay out of the installed application`);
  }
  assert.deepEqual(fs.readdirSync(path.join(unpacked,'locales')).sort(),['en-US.pak','zh-CN.pak']);
  // Reject dependency fallback to the source workspace, including transitive imports.
  const resolve=Module._resolveFilename;
  Module._resolveFilename=function(request,parent,...args){
    const result=resolve.call(this,request,parent,...args);
    if(parent?.filename?.startsWith(archive+path.sep)&&path.isAbsolute(result))assert(result.startsWith(archive+path.sep),`packaged dependency escaped the archive: ${request}`);
    return result;
  };
  const packedRequire=createRequire(path.join(archive,'package.json'));
  assert.equal(typeof packedRequire('@cloudbase/js-sdk').init,'function','packaged CloudBase entry and dependencies load');
  assert(packedRequire('electron-updater').autoUpdater,'packaged updater loads');
  await app.whenReady();
  const upgrade=process.env.STUDYFLOW_UPGRADE_SOURCE_ASAR?seedPreviousProfile(process.env.STUDYFLOW_UPGRADE_SOURCE_ASAR):null;
  const originalFetch=net.fetch;
  net.fetch=url=>url==='https://yz.chsi.com.cn/yzwb/'?Promise.resolve(new Response('<h2>2027年全国硕士研究生招生考试</h2><p>初试时间为2026年12月19日至20日</p>')):Promise.reject(Error('packaged test is offline'));
  require(path.join(archive,'electron','main.cjs'));
  let window;
  for(let i=0;i<200;i++){
    window=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('index.html'));
    if(window&&!window.webContents.isLoadingMainFrame()&&await window.webContents.executeJavaScript("!!document.querySelector('#study-content')"))break;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert(window,'packaged main window opens');
  const state=await window.webContents.executeJavaScript('window.studyflowDesktop.loadData()');
  assert(state.ok&&Array.isArray(state.data.tasks),'packaged preload, IPC and SQLite initialize');
  if(upgrade){
    assert.equal(state.workspaceId,upgrade.workspaceId,'reopens the encrypted account cache offline');
    const {records}=upgrade;
    assert.deepEqual(state.data.tasks.map(({id,title,actual,description})=>({id,title,actual,description})),records.tasks.map(({id,title,actual,description})=>({id,title,actual,description})));
    assert.deepEqual(state.data.notes.map(({id,title,content,reviewCount,nextReview})=>({id,title,content,reviewCount,nextReview})),records.notes.map(({id,title,content,reviewCount,nextReview})=>({id,title,content,reviewCount,nextReview})));
    assert.deepEqual(state.data.sessions,records.sessions);
    assert.equal(state.data.theme,records.theme);
    assert.equal(state.data.settings.appearance,records.settings.appearance);
    const visibleNotes=await window.webContents.executeJavaScript("document.querySelector('.notes-page')?.textContent||''");
    assert(visibleNotes.includes(records.notes[0].title),'restored note appears in the real interface');
    const guest=packedRequire('./electron/database.cjs').openStudyDatabase(path.join(profile,'studyflow.sqlite'));
    try{assert.equal(guest.loadState().tasks[0].title,'隔离的访客任务');}finally{guest.close();}
    console.log('PASS packaged upgrade: previous archive SQLite, encrypted account cache, guest isolation, tasks, reviews, focus history and appearance');
  }
  const cloud=await window.webContents.executeJavaScript('window.studyflowDesktop.cloudStatus()');
  const published=JSON.parse(fs.readFileSync(path.join(root,'cloud','studyflow-cloud.json')));
  assert.equal(cloud.provider,published.provider,'packaged app uses the current published cloud provider');
  assert.equal(cloud.connection.url,published.url);
  assert(await window.webContents.executeJavaScript("!!document.querySelector('#study-content')"),'packaged Vue interface renders');
  const calendar=await window.webContents.executeJavaScript('window.studyflowDesktop.examCalendar()');
  assert.equal(calendar.ok,true,'packaged shared calendar module loads via IPC');
  assert.equal(calendar.record.date,'2026-12-19');
  net.fetch=originalFetch;
  console.log('PASS packaged Windows app: development tools excluded, Chinese/English locales, CloudBase/updater, native SQLite, preload/IPC and rendered interface');
}
verify().then(()=>{clearTimeout(timeout);app.exit(0);}).catch(error=>{console.error(error);clearTimeout(timeout);app.exit(1);});
