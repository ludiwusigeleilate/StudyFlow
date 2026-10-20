import {validateGrowthSnapshot} from '../lib/growth-contract.mjs';
import {initialState} from '../lib/initial-state.mjs';
import {rebaseStudyState} from '../lib/rebase.mjs';
import {createBackup,parseBackup} from '../lib/backup.mjs';
import {contentOf,mergeStudySnapshots} from './sync-merge.mjs';
import {createCloudBaseService} from './cloudbase-service.mjs';
import {createAIService} from './ai-service.mjs';
const copy=x=>JSON.parse(JSON.stringify(x));
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// Learning records, sync baseline and retry state form one atomic SQLite record.
// Credentials use native Keychain/Keystore, never snapshots or widget summaries.
export async function createMobileBridge({storage,fetchImpl,configuration,recoveryAuthFactory,effects={},setTimer=setTimeout,clearTimer=clearTimeout,now=Date.now,online=()=>true}){
 let active=null,mutation=Promise.resolve(),syncRunning=null,timer=null,epoch=0,foreground=true,sessionWrite=Promise.resolve();
 const listeners=new Set(),widgetListeners=new Set(),lifecycleListeners=new Set();
 let sessionRecord=null,widgetReady=false,pendingWidgetInput=null;
 const trimBackups=items=>{let total=0;return items.slice(0,15).filter(item=>{total+=item.content.length;return total<=12000000;});};
 let view={state:'idle',error:'',conflicts:[],lastSuccess:null};
 const serialize=fn=>{const task=mutation.then(fn);mutation=task.catch(()=>{});return task;};
 const emit=(patch={},extra={})=>{view={...view,...patch};for(const fn of listeners)fn({workspaceId:active.workspaceId,status:copy(view),...extra});};
 const cloud=createCloudBaseService({fetchImpl,recoveryAuthFactory,onSessionChanged:value=>{sessionRecord=value;sessionWrite=sessionWrite.then(()=>storage.secureSet('session',value)).catch(()=>{emit({state:'error',error:'登录状态安全保存失败，请保持应用开启或重新登录'});});}});
 const configResult=cloud.configure(configuration,{publicProject:true});
 if(!configResult.ok)throw Error(configResult.error);
 const savedSession=await storage.secureGet('session');sessionRecord=savedSession;
 if(savedSession)cloud.restoreOffline(savedSession);
 const aiVault=await storage.secureGet('ai')||{};let savedAI=aiVault;
 let ai=createAIService({fetchImpl,canRemember:storage.canRemember!==false,loadStored:()=>savedAI,saveStored:value=>{savedAI=value;}});
 const workspaceFor=()=>cloud.status().user?`account:${cloud.status().envId}:${cloud.status().user.id}`:'guest';
 async function readWorkspace(id){const raw=await storage.get(`workspace:${id}`);if(raw){validateGrowthSnapshot(raw.state||{});if(!raw.state||!Array.isArray(raw.state.tasks))throw Error('本机学习数据库内容无效，已停止读取');return {...raw,workspaceId:id};}return {workspaceId:id,state:initialState(),base:null,sync:{dirty:false,attempts:0,nextRetry:0,conflicts:[]},backups:[]};}
 async function persist(record){validateGrowthSnapshot(record.state);await storage.set(`workspace:${record.workspaceId}`,record);active=record;}
 async function switchWorkspace(){epoch++;clearTimer(timer);await mutation;active=await readWorkspace(workspaceFor());view={state:'idle',error:'',conflicts:[],lastSuccess:active.sync.lastSuccess||null};await effects.widget?.(active.state,active.workspaceId);schedule(100);}
 function schedule(delay=120000){clearTimer(timer);if(foreground&&cloud.status().user){timer=setTimer(()=>{timer=null;sync().catch(()=>{});},delay);timer?.unref?.();}}
 async function checkpoint(reason){return serialize(async()=>{const item={name:`${now()}-${Math.random().toString(36).slice(2,8)}`,label:`${new Date(now()).toLocaleString()} · ${reason}`,content:createBackup(active.state)};await persist({...active,backups:trimBackups([item,...active.backups])});return {ok:true,name:item.name};});}
 async function saveData(snapshot,base,workspaceId){return serialize(async()=>{
  if(workspaceId!==active.workspaceId)return {ok:false,error:'账号已切换，已拒绝旧页面写入'};
  parseBackup(createBackup(snapshot));
  const next=base?rebaseStudyState(base,snapshot,active.state):copy(snapshot);
  // Device bindings and credentials are not accepted into the learning record.
  delete next.cloudConfig;
  const dirty=active.sync.dirty||!equal(contentOf(next),contentOf(active.state));
  await persist({...active,state:next,sync:{...active.sync,dirty}});
  await effects.widget?.(next,active.workspaceId);if(dirty)schedule(1500);
  return {ok:true,data:copy(active.state),workspaceId:active.workspaceId};
 });}
 async function sync(input={}){
  if(syncRunning)return syncRunning;
  syncRunning=(async()=>{
   await mutation;
   if(!foreground||!cloud.status().user)return {ok:false,error:'请先登录账号'};
   const id=active.workspaceId,generation=epoch;
   if(!online()){emit({state:'offline'});schedule(10000);return {ok:false};}
   if(active.sync.blocked&&!Object.keys(input.resolutions||{}).length){emit({state:'conflict',conflicts:active.sync.conflicts,error:active.sync.error});return {ok:false,conflict:true};}
   const snapshot=copy(active.state),base=copy(active.base);
   emit({state:'syncing',error:'',conflicts:[]});
   try{
    const result=await cloud.sync({snapshot:contentOf(snapshot),base,resolutions:input.resolutions||{}});
    if(generation!==epoch||active.workspaceId!==id)return {ok:false,stale:true};
    if(!result.ok){
     if(result.conflict){await serialize(async()=>{if(generation!==epoch)return;await persist({...active,sync:{...active.sync,blocked:true,conflicts:result.conflicts||[],error:result.error}});emit({state:'conflict',error:result.error,conflicts:result.conflicts||[]});});return result;}
     throw Error(result.error||'同步暂时不可用');
    }
    return await serialize(async()=>{
     if(generation!==epoch||active.workspaceId!==id)return {ok:false,stale:true};
     const before=copy(active.state),merged=mergeStudySnapshots(snapshot,before,result.snapshot);
     if(merged.conflicts.length){await persist({...active,sync:{...active.sync,blocked:true,conflicts:merged.conflicts,error:'同步期间同一字段被修改，请选择保留的内容'}});emit({state:'conflict',conflicts:merged.conflicts,error:active.sync.error});return {ok:false,conflict:true};}
     const dirty=!equal(contentOf(merged.snapshot),contentOf(result.snapshot));
     const backups=equal(contentOf(before),contentOf(merged.snapshot))?active.backups:trimBackups([{ name:`${now()}-cloud`,label:`${new Date(now()).toLocaleString()} · 同步前`,content:createBackup(before)},...active.backups]);
     await persist({...active,state:merged.snapshot,backups,base:{updatedAt:result.updatedAt,snapshot:contentOf(result.snapshot)},sync:{dirty,blocked:false,attempts:0,nextRetry:0,conflicts:[],lastSuccess:now()}});
     emit({state:dirty?'pending':'synced',error:'',conflicts:[],lastSuccess:now()},{before,snapshot:copy(active.state)});
     await effects.widget?.(active.state,id);schedule(dirty?1000:120000);return {ok:true};
    });
   }catch(error){
    if(generation!==epoch||active.workspaceId!==id)return {ok:false,stale:true};
    const message=String(error.message||'同步失败').slice(0,180);
    await serialize(async()=>{const attempts=(active.sync.attempts||0)+1;const delay=Math.min(300000,1000*2**Math.min(attempts,8));await persist({...active,sync:{...active.sync,attempts,nextRetry:now()+delay,error:message}});emit({state:online()?'error':'offline',error:message});schedule(delay);});return {ok:false,error:message};
   }
  })().finally(()=>{syncRunning=null;});return syncRunning;
 }
 async function auth(method,input){epoch++;clearTimer(timer);await mutation;
  // Finish the old account's network operation before credentials can change.
  await syncRunning;
  const result=await cloud[method](input);
  await sessionWrite;
  if(result.ok){await switchWorkspace();await effects.reminder?.({enabled:false});}
  else schedule();
  return result;
 }
 await switchWorkspace();
 const bridge={platform:'mobile',
  square:input=>cloud.square(input),
  loadData:async()=>({ok:true,data:copy(active.state),workspaceId:active.workspaceId}),saveData,
  cloudStatus:async()=>({...cloud.status(),canRemember:storage.canRemember!==false,workspace:{workspaceId:active.workspaceId,kind:cloud.status().user?'account':'guest'}}),
  configureCloud:async()=>({ok:false,error:'云项目已由 StudyFlow 统一配置'}),
  cloudSignIn:input=>auth('signIn',input),cloudSignUp:input=>auth('signUp',input),cloudSignOut:()=>auth('signOut'),cloudSendCode:input=>cloud.sendVerification(input),
  cloudRestore:async()=>{if(!sessionRecord)return {ok:false,error:'没有可恢复的登录状态'};return auth('resume',sessionRecord.refreshToken);},
  cloudPasswordCode:()=>cloud.requestPasswordChangeCode(),cloudPasswordChange:input=>cloud.changePassword(input),cloudRecoveryCode:input=>cloud.requestRecoveryCode(input),
  cloudPasswordReset:input=>auth('resetPassword',input),cloudDeleteCode:()=>cloud.requestDeletionCode(),
  cloudDeleteAccount:async input=>{const id=active.workspaceId;const result=await auth('deleteAccount',input);if(result.ok&&input?.clearLocal)await storage.remove(`workspace:${id}`);return result;},
  cloudSync:sync,cloudSyncStatus:async()=>copy(view),cloudHistory:()=>cloud.listHistory(),cloudHistoryRead:id=>cloud.readHistory(id),
  onSyncEvent:fn=>{listeners.add(fn);return ()=>listeners.delete(fn);},
  workspaceStatus:async()=>({ok:true,workspaceId:active.workspaceId,kind:cloud.status().user?'account':'guest'}),workspaceCheckpoint:checkpoint,
  workspaceListBackups:async()=>({ok:true,items:active.backups.map(({name,label})=>({name,label}))}),
  workspaceReadBackup:async name=>{const item=active.backups.find(b=>b.name===name);return item?{ok:true,content:item.content}:{ok:false,error:'备份不存在'};},
  workspaceGuestBackup:async()=>{const guest=await readWorkspace('guest');return {ok:true,content:createBackup(guest.state)};},
  aiStatus:async()=>ai.status(),configureAI:async input=>{const previous=copy(savedAI);const result=ai.configure(input);if(result.ok){try{await storage.secureSet('ai',savedAI);}catch{savedAI=previous;ai=createAIService({fetchImpl,canRemember:storage.canRemember!==false,loadStored:()=>savedAI,saveStored:value=>{savedAI=value;}});return {ok:false,error:'密钥安全保存失败，请重试'};}}return result;},askAI:input=>ai.ask(input),
  updateReminder:input=>effects.reminder?.(input)||Promise.resolve({ok:false,error:'通知不可用'}),previewReminder:()=>effects.previewReminder?.()||Promise.resolve({ok:false,error:'通知不可用'}),focusNotify:()=>Promise.resolve({ok:true}),
  exportBackup:content=>effects.exportBackup?.(content)||Promise.resolve({ok:false,error:'分享不可用'}),
  updateStatus:async()=>({configured:false,state:'unavailable',reason:'手机端通过安装包或应用商店更新'}),
  onWidgetAction:fn=>{widgetListeners.add(fn);return ()=>widgetListeners.delete(fn);},
  widgetOpen:()=>effects.widgetHelp?.()||Promise.resolve({ok:false,error:'请在手机桌面添加 StudyFlow 小组件'}),
  onLifecycle:fn=>{lifecycleListeners.add(fn);return ()=>lifecycleListeners.delete(fn);},
  async lifecycle(isActive){foreground=isActive;if(!isActive){clearTimer(timer);}for(const fn of lifecycleListeners)await fn(isActive);await mutation;if(isActive)schedule(500);},
  flushWidgetActions(){widgetReady=true;if(pendingWidgetInput){const input=pendingWidgetInput;pendingWidgetInput=null;bridge.widgetAction(input);}},
  widgetAction(input){if(!widgetReady){pendingWidgetInput=input;return;}if(input.workspaceId&&input.workspaceId!==active.workspaceId)return;for(const fn of widgetListeners)fn(input);},
  flush:()=>mutation,
  close(){epoch++;foreground=false;clearTimer(timer);listeners.clear();widgetListeners.clear();lifecycleListeners.clear();}
 };
 return bridge;
}
