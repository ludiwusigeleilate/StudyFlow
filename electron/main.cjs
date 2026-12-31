'use strict';
const { app, BrowserWindow, ipcMain, Notification, Tray, Menu, dialog, safeStorage, net } = require('electron');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const fs = require('node:fs');
const { openStudyDatabase } = require('./database.cjs');
const { createWorkspaceStore } = require('./workspaces.cjs');
const { createAIService } = require('./ai-service.cjs');
const { createAIKeyVault } = require('./ai-key-vault.cjs');
const { createCloudService } = require('./cloud-service.cjs');
const { createCloudConnectionStore } = require('./cloud-connection-store.cjs');
const {createUpdateService}=require('./update-service.cjs');
const {autoUpdater}=require('electron-updater');
const { createSecureSessionStore } = require('./secure-session.cjs');
const { readPublicCloudConfig } = require('./public-cloud-config.cjs');
const { cloudConfigPath } = require('./portable-config.cjs');
const {
  DEFAULT, normalizeReminder, localDateKey, shouldFireReminder, reminderText, dueTitles,
} = require('./reminder-core.cjs');

const isDev = process.argv.includes('--studyflow-dev');
const devUrl = 'http://127.0.0.1:5173';
let mainWindow;
let reminderSettings = { ...DEFAULT };
let reminderInterval;
let settingsFile;
let studyDatabase;
let workspaces;
let tray;
let isQuitting = false;
let aiService;
let secureSessionStore;
let cloudSetupError='';
let cloudInitPromise=Promise.resolve();
let pendingCloudSync=null;
let updateService;
let updateInterval;
// Electron's Chromium network stack honors Windows system proxy settings.
// Keep the function lazy: net.fetch is only available after app.ready.
const cloudService=createCloudService({fetchImpl:(url,options)=>net.fetch(url,options),onSessionChanged:record=>{
  try{secureSessionStore?.save(record);}catch(error){console.warn('云端登录状态未能安全保存：',error.message);}
}});

function readLegacyCloudConnection(){
  try{
    return createCloudConnectionStore(path.join(app.getPath('userData'),'cloud-connection.json')).load();
  }catch(error){
    console.warn('忽略无效的旧版云连接配置：',error.message);
    return null;
  }
}

function initializeCloudAccount(){
  cloudInitPromise=Promise.resolve();
  secureSessionStore=createSecureSessionStore(path.join(app.getPath('userData'),'cloud-session.enc'),safeStorage);
  const stored=secureSessionStore.load();
  const configPath=cloudConfigPath({development:isDev,sourceRoot:path.join(__dirname,'..'),
    executablePath:process.execPath,portableExecutableDir:process.env?.PORTABLE_EXECUTABLE_DIR});
  const bundledConfigPath=path.join(__dirname,'..','cloud','studyflow-cloud.json');
  const publicConfig=readPublicCloudConfig(fs.existsSync(configPath)?configPath:bundledConfigPath);
  cloudSetupError=publicConfig.error||'';
  if(publicConfig.configured)cloudService.configure(publicConfig.configuration,{publicProject:true});
  // 兼容旧版本保存的登录状态：如果原账号属于自建学习服务器，就沿用原连接配置，
  // 不能因为发布者默认项目不同而打开空的访客工作区。
  if(stored&&!cloudService.matchesConfiguration(stored)){
    const result=cloudService.configure(stored,{publicProject:true});
    if(result.ok)cloudSetupError='';
  }
  if(stored&&cloudService.matchesConfiguration(stored)){
    let restored=false;
    if(typeof cloudService.restoreOffline==='function'){
      try{restored=cloudService.restoreOffline(stored)===true;}catch{restored=false;}
    }
    if(restored&&stored.userId){
      // 先打开原账号工作区，再按需联网刷新令牌；离线启动也能立即读取本地记录。
      workspaces.switchTo({envId:stored.envId,userId:stored.userId});
      return;
    }
    cloudInitPromise=cloudService.resume(stored.refreshToken,stored.email).then(result=>{
      if(result.ok)workspaces.switchTo({envId:cloudService.status().envId,userId:result.user.id});
      else console.warn('云端自动登录未完成，可从账号中心重试登录');
    });
    return;
  }
  // 没有可用登录状态时，沿用旧版本保存的自建服务器连接，让登录表单连接到原来的服务器。
  const legacy=readLegacyCloudConnection();
  if(legacy&&!cloudService.matchesConfiguration(legacy)){
    const result=cloudService.configure(legacy,{publicProject:true});
    if(result.ok)cloudSetupError='';
  }
}

function writeSettings() {
  const tempFile = `${settingsFile}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(reminderSettings, null, 2), 'utf8');
  fs.renameSync(tempFile, settingsFile);
}

function loadSettings() {
  settingsFile = path.join(app.getPath('userData'), 'reminder-settings.json');
  try {
    const raw = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    reminderSettings = normalizeReminder(raw, DEFAULT);
    reminderSettings.lastFiredDate =
      /^\d{4}-\d{2}-\d{2}$/.test(raw.lastFiredDate) ? raw.lastFiredDate : '';
  } catch {
    reminderSettings = { ...DEFAULT };
  }
}

function applyAutoStart() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: reminderSettings.autoStart });
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) { createWindow(); return; }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createTray() {
  const image = process.platform === 'win32' ? 'studyflow.ico' : 'studyflow.png';
  try {
    tray = new Tray(path.join(__dirname, '..', 'assets', image));
    tray.setToolTip('StudyFlow · 考研学习工作台');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '打开 StudyFlow', click: showMainWindow },
      { label: '预览今日任务提醒', click: () => notify('StudyFlow · 今日学习清单', reminderText(dueTitles(reminderSettings, new Date()))) },
      { type: 'separator' },
      { label: '退出 StudyFlow', click: () => { isQuitting = true; app.quit(); } },
    ]));
    tray.on('double-click', showMainWindow);
    if (process.platform !== 'win32') tray.on('click', showMainWindow);
  } catch (error) {
    // Without a tray icon, closing the window must quit instead of becoming unreachable.
    tray = null;
    console.warn('创建系统托盘失败：', error);
  }
}

function notify(title, body) {
  if (!Notification.isSupported()) return false;
  const item = new Notification({ title, body, silent: false });
  item.on('click', showMainWindow);
  item.show();
  return true;
}

function checkReminder() {
  const now = new Date();
  if (!shouldFireReminder(reminderSettings, now)) return;
  // Save a fired marker first, preventing duplicate notifications in the same day.
  reminderSettings.lastFiredDate = localDateKey(now);
  try { writeSettings(); } catch (error) { console.warn('保存提醒状态失败：', error); }
  notify('StudyFlow · 今日学习清单', reminderText(dueTitles(reminderSettings, now)));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1040,
    minHeight: 690,
    show: false,
    backgroundColor: '#f7f8fc',
    autoHideMenuBar: true,
    title: 'StudyFlow · 考研学习管理',
    icon: path.join(__dirname, '..', 'assets', process.platform === 'win32' ? 'studyflow.ico' : 'studyflow.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      // Keep the timer/checkpoint interval responsive after minimizing to tray.
      backgroundThrottling: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('close', event => {
    if (!isQuitting && tray) { event.preventDefault(); mainWindow.hide(); }
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    let allowed=false;
    try {
      if (isDev) allowed=new URL(url).origin===new URL(devUrl).origin;
      else {
        const destination=fileURLToPath(url);
        const rel=path.relative(path.join(__dirname,'..','dist'),destination);
        allowed=!rel.startsWith('..')&&!path.isAbsolute(rel);
      }
    } catch { allowed=false; }
    if (!allowed) event.preventDefault();
  });

  if (isDev) mainWindow.loadURL(devUrl);
  else mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  mainWindow.on('closed', () => { mainWindow = null; });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', showMainWindow);
  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId('com.studyflow.desktop');
    loadSettings();
    applyAutoStart();
    const aiVault=createAIKeyVault({filePath:path.join(app.getPath('userData'),'ai-keys.enc'),safeStorage});
    aiService=createAIService({fetchImpl:(url,options)=>net.fetch(url,options),loadStored:aiVault.load,saveStored:aiVault.save,canRemember:aiVault.enabled});
    try {
      workspaces = createWorkspaceStore({baseDir:app.getPath('userData'),dbFactory:openStudyDatabase});
    } catch (error) {
      dialog.showErrorBox('StudyFlow 数据库无法启动', `为了保护已有学习数据，软件已停止启动。\n\n${error.message}`);
      app.quit();
      return;
    }
    initializeCloudAccount();
    updateService=createUpdateService({configPath:path.join(__dirname,'..','cloud','studyflow-updates.json'),
      autoUpdater,packaged:app.isPackaged});
    if(updateService.status().configured){
      updateInterval=setInterval(()=>updateService.check(),6*60*60*1000);
      setTimeout(()=>updateService.check(),30_000);
      autoUpdater.on('update-available',()=>notify('StudyFlow 有新版本','可以在「设置与数据」中查看并下载更新。'));
    }

    ipcMain.handle('studyflow:reminder:update', (event, input) => {
      if (event.sender !== mainWindow?.webContents) return { ok: false };
      const next = normalizeReminder(input, reminderSettings);
      if (JSON.stringify(next) !== JSON.stringify(reminderSettings)) {
        const previousAutoStart = reminderSettings.autoStart;
        reminderSettings = next;
        writeSettings();
        if (previousAutoStart !== next.autoStart) applyAutoStart();
      }
      return { ok: true };
    });

    ipcMain.handle('studyflow:reminder:preview', (event) => {
      if (event.sender !== mainWindow?.webContents) return { ok: false };
      return { ok: notify('StudyFlow · 提醒预览', reminderText(dueTitles(reminderSettings, new Date()))) };
    });

    ipcMain.handle('studyflow:data:load', async event => {
      if (event.sender !== mainWindow?.webContents) return { ok:false, error:'不允许的数据读取来源' };
      try { await cloudInitPromise;return { ok:true, data:workspaces.loadState(), workspaceKind:workspaces.status().kind }; }
      catch (error) { return { ok:false, error:error.message }; }
    });
    ipcMain.handle('studyflow:data:save', (event, snapshot) => {
      if (event.sender !== mainWindow?.webContents) return { ok:false, error:'不允许的数据写入来源' };
      try { return workspaces.saveState(snapshot); }
      catch (error) { return { ok:false, error:error.message }; }
    });

    const secureHandle=(channel, handler)=>ipcMain.handle(channel,(event,...args)=>{
      if(event.sender!==mainWindow?.webContents)return {ok:false,error:'不允许的调用来源'};
      return handler(...args);
    });
    secureHandle('studyflow:ai:status',()=>aiService.status());
    secureHandle('studyflow:ai:configure',input=>aiService.configure(input));
    secureHandle('studyflow:ai:ask',input=>aiService.ask(input));
    secureHandle('studyflow:update:status',()=>updateService.status());
    secureHandle('studyflow:update:check',()=>updateService.check());
    secureHandle('studyflow:update:download',()=>updateService.download());
    secureHandle('studyflow:update:install',()=>updateService.install());
    secureHandle('studyflow:cloud:status',async()=>{
      await cloudInitPromise;
      return {...cloudService.status(),canRemember:!!secureSessionStore?.enabled,
        canRestore:!!secureSessionStore?.load()?.refreshToken,setupError:cloudSetupError,
        workspace:workspaces.status()};
    });
    secureHandle('studyflow:cloud:configure',async input=>{
      await cloudInitPromise;
      const result=cloudService.configure(input);
      if(result.ok&&result.changed)try{secureSessionStore?.save(null);}catch{}
      return result;
    });
    const selectAuthenticatedWorkspace=()=>{
      const status=cloudService.status();
      if(!status.user)throw new Error('登录成功但缺少用户身份，已阻止读取其他账号资料');
      workspaces.switchTo({envId:status.envId,userId:status.user.id});
      pendingCloudSync=null;
    };
    secureHandle('studyflow:cloud:signup',async input=>{
      await cloudInitPromise;const result=await cloudService.signUp(input);
      if(result.ok)selectAuthenticatedWorkspace();return result;
    });
    secureHandle('studyflow:cloud:send-code',async input=>{await cloudInitPromise;return cloudService.sendVerification(input);});
    secureHandle('studyflow:cloud:signin',async input=>{
      await cloudInitPromise;const result=await cloudService.signIn(input);
      if(result.ok)selectAuthenticatedWorkspace();return result;
    });
    secureHandle('studyflow:cloud:restore',async()=>{
      await cloudInitPromise;
      const stored=secureSessionStore?.load();
      if(!stored)return {ok:false,error:'本机没有安全保存的登录信息，请使用邮箱密码登录'};
      if(!cloudService.matchesConfiguration(stored))return {ok:false,error:'保存的登录状态属于其他云项目，请重新登录'};
      const result=await cloudService.resume(stored.refreshToken,stored.email);
      if(result.ok)selectAuthenticatedWorkspace();return result;
    });
    secureHandle('studyflow:cloud:signout',async()=>{
      await cloudInitPromise;const result=await cloudService.signOut();
      pendingCloudSync=null;workspaces.switchTo(null);return result;
    });
    secureHandle('studyflow:cloud:password-code',async()=>{await cloudInitPromise;return cloudService.requestPasswordChangeCode();});
    secureHandle('studyflow:cloud:password-change',async input=>{await cloudInitPromise;return cloudService.changePassword(input);});
    secureHandle('studyflow:cloud:recovery-code',async input=>{await cloudInitPromise;return cloudService.requestRecoveryCode(input);});
    secureHandle('studyflow:cloud:password-reset',async input=>{
      await cloudInitPromise;const result=await cloudService.resetPassword(input);
      if(result.ok&&result.signedIn)selectAuthenticatedWorkspace();return result;
    });
    secureHandle('studyflow:cloud:delete-code',async()=>{await cloudInitPromise;return cloudService.requestDeletionCode();});
    secureHandle('studyflow:cloud:delete-account',async input=>{
      await cloudInitPromise;
      const result=await cloudService.deleteAccount(input);
      if(result.ok){
        pendingCloudSync=null;
        try{
          if(input?.eraseLocal)workspaces.purgeActiveAccount();
          else {workspaces.forgetSyncBase();workspaces.switchTo(null);}
        }catch(error){result.warning=`云端账号已注销，但本机数据未能完全清理：${error.message}`;}
      }
      return result;
    });
    secureHandle('studyflow:focus:notify',type=>{
      if(type==='break-done')return {ok:notify('StudyFlow · 休息结束','休息时间到了，可以开始下一轮学习。')};
      if(type==='pomodoro-done')return {ok:notify('StudyFlow · 番茄钟完成','25 分钟学习已记录，建议现在休息 5 分钟。')};
      return {ok:false,error:'不允许的通知类型'};
    });
    secureHandle('studyflow:cloud:pull',async()=>{
      await cloudInitPromise;const result=await cloudService.pull();
      if(result.ok&&result.found)pendingCloudSync={snapshot:result.snapshot,updatedAt:result.updatedAt};
      return result;
    });
    secureHandle('studyflow:cloud:ack-pull',timestamp=>{
      const result=cloudService.acknowledgePull(timestamp);
      if(result.ok&&pendingCloudSync?.updatedAt===timestamp){
        try{workspaces.writeSyncBase(pendingCloudSync);}catch(error){return {ok:false,error:error.message};}
        pendingCloudSync=null;
      }
      return result;
    });
    secureHandle('studyflow:cloud:push',async snapshot=>{
      await cloudInitPromise;const result=await cloudService.push(snapshot);
      if(result.ok)try{workspaces.writeSyncBase({updatedAt:result.updatedAt,snapshot:snapshot?.snapshot||snapshot});}
      catch(error){return {ok:false,error:`云端已上传，但同步记录未保存：${error.message}`};}
      return result;
    });
    secureHandle('studyflow:cloud:sync',async input=>{
      await cloudInitPromise;
      if(workspaces.status().kind!=='account')return {ok:false,error:'访客区不能云同步'};
      let base;
      try{base=workspaces.readSyncBase();}catch(error){return {ok:false,error:`同步基线读取失败：${error.message}`};}
      const result=await cloudService.sync({snapshot:input?.snapshot,base,resolutions:input?.resolutions});
      if(result.ok)pendingCloudSync={updatedAt:result.updatedAt,snapshot:result.snapshot};
      return result;
    });
    secureHandle('studyflow:cloud:sync-ack',input=>{
      if(!pendingCloudSync||input?.updatedAt!==pendingCloudSync.updatedAt)
        return {ok:false,error:'自动同步结果已过期，请重新同步'};
      try{
        workspaces.writeSyncBase(pendingCloudSync);
        const result=cloudService.acknowledgePull(pendingCloudSync.updatedAt);
        pendingCloudSync=null;
        return result.ok?{ok:true}: {ok:true}; // A successful upload is already observed.
      }catch(error){return {ok:false,error:error.message};}
    });
    secureHandle('studyflow:cloud:history',async()=>{await cloudInitPromise;return cloudService.listHistory();});
    secureHandle('studyflow:cloud:history-read',async id=>{await cloudInitPromise;return cloudService.readHistory(id);});
    secureHandle('studyflow:workspace:status',()=>workspaces.status());
    secureHandle('studyflow:workspace:checkpoint',reason=>{
      try{return workspaces.checkpoint(reason);}catch(error){return {ok:false,error:error.message};}
    });
    secureHandle('studyflow:workspace:list-backups',()=>({ok:true,items:workspaces.listCheckpoints()}));
    secureHandle('studyflow:workspace:read-backup',name=>{
      try{return {ok:true,content:workspaces.readCheckpoint(name)};}
      catch(error){return {ok:false,error:error.message};}
    });
    secureHandle('studyflow:workspace:guest-backup',()=>{
      try{
        const snapshot=workspaces.guestData();
        if(!snapshot)return {ok:false,error:'访客区没有可复制的记录'};
        const {cloudConfig:_old,page:_page,focusDraft:_focus,...data}=snapshot;
        return {ok:true,content:JSON.stringify({format:'studyflow-backup-v1',state:{...data,page:'home',focusDraft:null}})};
      }catch(error){return {ok:false,error:error.message};}
    });
    secureHandle('studyflow:backup:export',async content=>{
      if(typeof content!=='string'||content.length>8_000_000)return {ok:false,error:'备份超出大小限制'};
      const result=await dialog.showSaveDialog(mainWindow,{title:'导出 StudyFlow 学习数据',defaultPath:`StudyFlow_Backup_${localDateKey(new Date())}.json`,filters:[{name:'JSON 备份',extensions:['json']} ]});
      if(result.canceled||!result.filePath)return {ok:false,canceled:true};
      try{fs.writeFileSync(result.filePath,content,{encoding:'utf8',flag:'w'});return {ok:true};}
      catch{return {ok:false,error:'备份写入失败，请选择其他位置'};}
    });
    secureHandle('studyflow:backup:import',async()=>{
      const result=await dialog.showOpenDialog(mainWindow,{title:'选择 StudyFlow 备份文件',properties:['openFile'],filters:[{name:'JSON 备份',extensions:['json']} ]});
      if(result.canceled||!result.filePaths?.[0])return {ok:false,canceled:true};
      try{
        const file=result.filePaths[0];
        if(fs.statSync(file).size>8_000_000)return {ok:false,error:'备份超过 8 MB'};
        return {ok:true,content:fs.readFileSync(file,'utf8')};
      }catch{return {ok:false,error:'无法读取备份文件'};}
    });

    createTray();
    createWindow();
    checkReminder();
    reminderInterval = setInterval(checkReminder, 15_000);
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
      else showMainWindow();
    });
  });

  app.on('window-all-closed', () => { if (!tray) app.quit(); });
  app.on('before-quit', () => {
    isQuitting = true;
    clearInterval(reminderInterval);
    clearInterval(updateInterval);
    try { workspaces?.close(); } catch (error) { console.warn('关闭数据库时出错：',error); }
    tray?.destroy();
  });
}
