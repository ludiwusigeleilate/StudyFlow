import {validateGrowthSnapshot} from '../lib/growth-contract.mjs';
import {initialState} from '../lib/initial-state.mjs';
import {rebaseStudyState} from '../lib/rebase.mjs';
import {createBackup,parseBackup} from '../lib/backup.mjs';
import {contentOf,mergeStudySnapshots,reviewedChoices} from './sync-merge.mjs';
import {createCloudService,validateCloudConfiguration} from './cloud-service.mjs';
import {createAIService} from './ai-service.mjs';
import {fetchOfficialCalendar} from '../../shared/exam-calendar.mjs';
const copy=x=>JSON.parse(JSON.stringify(x));
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// Learning records, sync baseline and retry state form one atomic SQLite record.
// Credentials use native Keychain/Keystore, never snapshots or widget summaries.
export async function createMobileBridge({storage,fetchImpl,configuration,fixedConfiguration=false,recoveryAuthFactory,effects={},setTimer=setTimeout,clearTimer=clearTimeout,now=Date.now,online=()=>true}){
 let active=null,mutation=Promise.resolve(),syncRunning=null,timer=null,epoch=0,foreground=true,sessionWrite=Promise.resolve();
 const listeners=new Set(),widgetListeners=new Set(),lifecycleListeners=new Set();
 let sessionRecord=null,widgetReady=false,pendingWidgetInput=null;
 const trimBackups=items=>{let total=0;return items.slice(0,15).filter(item=>{total+=item.content.length;return total<=12000000;});};
 let view={state:'idle',error:'',conflicts:[],lastSuccess:null};
 const serialize=fn=>{const task=mutation.then(fn);mutation=task.catch(()=>{});return task;};
 const emit=(patch={},extra={})=>{view={...view,...patch};for(const fn of listeners)fn({workspaceId:active.workspaceId,status:copy(view),...extra});};
 const cloud=createCloudService({fetchImpl,recoveryAuthFactory,onSessionChanged:value=>{sessionRecord=value;sessionWrite=sessionWrite.then(()=>storage.secureSet('session',value)).catch(()=>{emit({state:'error',error:'登录状态安全保存失败，请保持应用开启或重新登录'});});}});
 let localConnection=null,connectionSetupError='';
 try{if(!fixedConfiguration)localConnection=await storage.get('cloud-connection');}catch{connectionSetupError='本机云连接配置无法读取，请重新保存';}
 let configResult=cloud.configure(localConnection||configuration,{publicProject:!localConnection});
 if(!configResult.ok&&localConnection){connectionSetupError='本机云连接配置无效，请重新保存';configResult=cloud.configure(configuration,{publicProject:true});}
 if(!configResult.ok)throw Error(configResult.error);
 const savedSession=await storage.secureGet('session');sessionRecord=savedSession&&cloud.matchesConfiguration(savedSession)?savedSession:null;
 if(sessionRecord)cloud.restoreOffline(sessionRecord);
 const aiVault=await storage.secureGet('ai')||{};let savedAI=aiVault;
 let ai=createAIService({fetchImpl,canRemember:storage.canRemember!==false,loadStored:()=>savedAI,saveStored:value=>{savedAI=value;}});
 if(savedAI!==aiVault)try{await storage.secureSet('ai',savedAI);}catch{/* Vault cleanup must not block offline studying. */}
 const workspaceFor=()=>cloud.status().user?`account:${cloud.status().envId}:${cloud.status().user.id}`:'guest';
 async function readWorkspace(id){const raw=await storage.get(`workspace:${id}`);if(raw){validateGrowthSnapshot(raw.state||{});if(!raw.state||!Array.isArray(raw.state.tasks))throw Error('本机学习数据库内容无效，已停止读取');return {...raw,workspaceId:id};}return {workspaceId:id,state:initialState(),base:null,sync:{dirty:false,attempts:0,nextRetry:0,conflicts:[]},backups:[]};}
 async function persist(record){validateGrowthSnapshot(record.state);await storage.set(`workspace:${record.workspaceId}`,record);active=record;}
 async function switchWorkspace(){epoch++;clearTimer(timer);await mutation;active=await readWorkspace(workspaceFor());const s=active.sync;
  view={state:s.blocked?'conflict':s.dirty&&cloud.status().user?(online()?'pending':'offline'):'idle',
    error:s.blocked?s.error:'',conflicts:s.conflicts||[],lastSuccess:s.lastSuccess||null};
  await effects.widget?.(active.state,active.workspaceId);schedule(100);}
 function schedule(delay=120000){clearTimer(timer);if(foreground&&cloud.status().user){timer=setTimer(()=>{timer=null;sync().catch(()=>{});},delay);timer?.unref?.();}}
 async function checkpoint(reason){return serialize(async()=>{const item={name:`${now()}-${Math.random().toString(36).slice(2,8)}`,label:`${new Date(now()).toLocaleString()} · ${reason}`,content:createBackup(active.state)};await persist({...active,backups:trimBackups([item,...active.backups])});return {ok:true,name:item.name};});}
 const agentCheckpointKey=(workspaceId,threadId)=>{
  if(typeof workspaceId!=='string'||!workspaceId||!/^([a-zA-Z0-9_-]{1,100})$/.test(threadId)||['__proto__','constructor','prototype'].includes(threadId))throw Error('智能体检查点标识无效');
  return `agent-checkpoint:${encodeURIComponent(workspaceId)}:${encodeURIComponent(threadId)}`;
 };
 const agentCheckpointIndex=workspaceId=>`agent-checkpoint-index:${encodeURIComponent(workspaceId)}`;
 async function agentCheckpointGet(threadId,workspaceId){
  if(workspaceId!==active.workspaceId)return {ok:false,error:'账号工作区已切换，请重新加载智能体'};
  const generation=epoch;const record=await storage.get(agentCheckpointKey(workspaceId,threadId));
  if(generation!==epoch||workspaceId!==active.workspaceId)return {ok:false,error:'账号工作区已切换，请重新加载智能体'};
  return {ok:true,record};
 }
 async function agentCheckpointPut(threadId,workspaceId,record){
  try{return await serialize(async()=>{
   if(workspaceId!==active.workspaceId)return {ok:false,error:'账号工作区已切换，请重新加载智能体'};
   const key=agentCheckpointKey(workspaceId,threadId),json=JSON.stringify(record);
   if(!record||typeof record.updatedAt!=='string'||!Array.isArray(record.tuples)||json.length>1_000_000)throw Error('智能体检查点内容无效或超出限制');
   await storage.set(key,record);if(workspaceId!==active.workspaceId)return {ok:false,error:'账号工作区已切换，请重新加载智能体'};
   const indexKey=agentCheckpointIndex(workspaceId),index=await storage.get(indexKey)||[];
   if(!index.includes(threadId))await storage.set(indexKey,[...index,threadId]);
   return {ok:true};
  });}catch(error){return {ok:false,error:error.message};}
 }
 async function agentCheckpointList(workspaceId){
  if(workspaceId!==active.workspaceId)return {ok:false,error:'账号工作区已切换，请重新加载智能体'};
  const generation=epoch,ids=await storage.get(agentCheckpointIndex(workspaceId))||[];
  const items=[];for(const threadId of ids){const record=await storage.get(agentCheckpointKey(workspaceId,threadId));if(record)items.push({threadId,...record});}
  if(generation!==epoch||workspaceId!==active.workspaceId)return {ok:false,error:'账号工作区已切换，请重新加载智能体'};
  return {ok:true,items};
 }
 async function agentCheckpointDelete(threadId,workspaceId){
  try{return await serialize(async()=>{
   if(workspaceId!==active.workspaceId)return {ok:false,error:'账号工作区已切换，请重新加载智能体'};
   await storage.remove(agentCheckpointKey(workspaceId,threadId));
   const key=agentCheckpointIndex(workspaceId),index=await storage.get(key)||[];
   await storage.set(key,index.filter(id=>id!==threadId));return {ok:true};
  });}catch(error){return {ok:false,error:error.message};}
 }
 async function saveData(snapshot,base,workspaceId){return serialize(async()=>{
  if(workspaceId!==active.workspaceId)return {ok:false,error:'账号已切换，已拒绝旧页面写入'};
  parseBackup(createBackup(snapshot));
  const next=base?rebaseStudyState(base,snapshot,active.state):copy(snapshot);
  // Device bindings and credentials are not accepted into the learning record.
  delete next.cloudConfig;
  const dirty=active.sync.dirty||!equal(contentOf(next),contentOf(active.state));
  await persist({...active,state:next,sync:{...active.sync,dirty}});
  if(dirty&&cloud.status().user&&!active.sync.blocked&&view.state!=='syncing'){
   emit({state:online()?'pending':'offline'});
   schedule(1500);
  }
  await effects.widget?.(next,active.workspaceId);
  return {ok:true,data:copy(active.state),workspaceId:active.workspaceId};
 });}
 async function sync(input={}){
  if(syncRunning)return syncRunning;
  syncRunning=(async()=>{
   await mutation;
   if(!foreground||!cloud.status().user)return {ok:false,error:'请先登录账号'};
   const id=active.workspaceId,generation=epoch;
   if(!online()){emit({state:'offline'});schedule(10000);return {ok:false};}
   if(active.sync.blocked&&!input.resolutions){emit({state:'conflict',conflicts:active.sync.conflicts,error:active.sync.error});return {ok:false,conflict:true};}
   const snapshot=copy(active.state),base=copy(active.base);
   emit({state:'syncing',error:'',conflicts:[]});
   try{
    const result=await cloud.sync({snapshot:contentOf(snapshot),base,resolutions:reviewedChoices(active.sync.conflicts,input.resolutions)});
    if(generation!==epoch||active.workspaceId!==id)return {ok:false,stale:true};
    if(!result.ok){
     if(result.conflict){await serialize(async()=>{if(generation!==epoch)return;await persist({...active,sync:{...active.sync,blocked:true,conflicts:result.conflicts||[],error:result.error}});emit({state:'conflict',error:result.error,conflicts:result.conflicts||[]});});return result;}
     throw Error(result.error||'同步暂时不可用');
    }
    return await serialize(async()=>{
     if(generation!==epoch||active.workspaceId!==id)return {ok:false,stale:true};
     const before=copy(active.state),merged=mergeStudySnapshots(snapshot,before,result.snapshot);
     if(merged.conflicts.length){await persist({...active,sync:{...active.sync,blocked:true,conflicts:merged.conflicts,error:'同步期间同一字段被修改，请选择保留的内容'}});emit({state:'conflict',conflicts:merged.conflicts,error:active.sync.error});return {ok:false,conflict:true};}
     const dirty=merged.needsUpload;
     const backups=merged.needsDownload?trimBackups([{ name:`${now()}-cloud`,label:`${new Date(now()).toLocaleString()} · 同步前`,content:createBackup(before)},...active.backups]):active.backups;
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
  // Local signout invalidates the old epoch without waiting for the network.
  // Other account changes still finish the preceding operation first.
  if(method!=='signOut')await syncRunning;
  const result=await cloud[method](input);
  await sessionWrite;
  if(result.ok&&!result.confirmationRequired){await switchWorkspace();await effects.reminder?.({enabled:false});}
  else schedule();
  return result;
 }
 await switchWorkspace();
 const bridge={platform:'mobile',
  square:input=>cloud.square(input),
  loadData:async()=>({ok:true,data:copy(active.state),workspaceId:active.workspaceId}),saveData,
  cloudStatus:async()=>({...cloud.status(),setupError:connectionSetupError,canRemember:storage.canRemember!==false,canRestore:!!sessionRecord&&cloud.matchesConfiguration(sessionRecord),workspace:{workspaceId:active.workspaceId,kind:cloud.status().user?'account':'guest'}}),
  configureCloud:async input=>{
   if(fixedConfiguration)return {ok:false,error:'学习服务器已内置，无需填写或切换云端连接'};
   if(input?.provider!=='supabase'&&input?.provider!=='postgres'&&input?.provider!=='publisher')return {ok:false,error:'默认云项目已由 StudyFlow 统一配置'};
   const target=input.provider==='publisher'?configuration:validateCloudConfiguration(input);
   if(!target||target.error)return {ok:false,error:target?.error||'默认云连接不可用'};
   epoch++;clearTimer(timer);await mutation;await syncRunning;
   try{
    let previous=null;try{previous=await storage.get('cloud-connection');}catch{/* An explicit save may repair malformed preferences. */}
    if(input.provider==='publisher')await storage.remove('cloud-connection');else await storage.set('cloud-connection',target);
    const result=cloud.configure(target,{publicProject:input.provider==='publisher'});
    if(!result.ok){if(previous)await storage.set('cloud-connection',previous);else await storage.remove('cloud-connection');schedule();return result;}
    await sessionWrite;connectionSetupError='';if(result.changed)await switchWorkspace();else schedule();return result;
   }catch{schedule();return {ok:false,error:'云连接配置未能保存到本机，请稍后重试'};}
  },
  cloudProbe:()=>cloud.probeConnection(),
  cloudSignIn:input=>auth('signIn',input),cloudSignUp:input=>auth('signUp',input),cloudSignOut:()=>auth('signOut'),cloudSendCode:input=>cloud.sendVerification(input),
  cloudRestore:async()=>{if(!sessionRecord||!cloud.matchesConfiguration(sessionRecord))return {ok:false,error:'没有属于当前云项目的可恢复登录状态，请重新登录'};return auth('resume',sessionRecord.refreshToken);},
  cloudPasswordCode:()=>cloud.requestPasswordChangeCode(),cloudPasswordChange:input=>cloud.changePassword(input),cloudRecoveryCode:input=>cloud.requestRecoveryCode(input),
  cloudOpenRecovery:input=>{const result=cloud.acceptRecoveryLink(input);if(result.ok)bridge.widgetAction({type:'recovery'});return result;},
  cloudPasswordReset:input=>auth('resetPassword',input),cloudDeleteCode:()=>cloud.requestDeletionCode(),
  cloudDeleteAccount:async input=>{const id=active.workspaceId;const result=await auth('deleteAccount',input);if(result.ok&&input?.clearLocal)await storage.remove(`workspace:${id}`);return result;},
  cloudSync:sync,cloudSyncStatus:async()=>copy(view),cloudHistory:()=>cloud.listHistory(),cloudHistoryRead:id=>cloud.readHistory(id),
  onSyncEvent:fn=>{listeners.add(fn);return ()=>listeners.delete(fn);},
  workspaceStatus:async()=>({ok:true,workspaceId:active.workspaceId,kind:cloud.status().user?'account':'guest'}),workspaceCheckpoint:checkpoint,
  agentCheckpointGet,agentCheckpointPut,agentCheckpointList,agentCheckpointDelete,
  workspaceListBackups:async()=>({ok:true,items:active.backups.map(({name,label})=>({name,label}))}),
  workspaceReadBackup:async name=>{const item=active.backups.find(b=>b.name===name);return item?{ok:true,content:item.content}:{ok:false,error:'备份不存在'};},
  workspaceGuestBackup:async()=>{const guest=await readWorkspace('guest');return {ok:true,content:createBackup(guest.state)};},
  aiStatus:async()=>ai.status(),configureAI:async input=>{const previous=copy(savedAI);const result=ai.configure(input);if(result.ok){try{await storage.secureSet('ai',savedAI);}catch{savedAI=previous;ai=createAIService({fetchImpl,canRemember:storage.canRemember!==false,loadStored:()=>savedAI,saveStored:value=>{savedAI=value;}});return {ok:false,error:'密钥安全保存失败，请重试'};}}return result;},askAI:input=>ai.ask(input),cancelAI:requestId=>ai.cancel(requestId),
  updateReminder:input=>effects.reminder?.(input)||Promise.resolve({ok:false,error:'通知不可用'}),previewReminder:()=>effects.previewReminder?.()||Promise.resolve({ok:false,error:'通知不可用'}),focusNotify:type=>effects.focusNotify?.(type)||Promise.resolve({ok:false,error:'通知不可用'}),
  exportBackup:content=>effects.exportBackup?.(content)||Promise.resolve({ok:false,error:'分享不可用'}),
  updateStatus:async()=>({configured:false,state:'unavailable',reason:'手机端通过安装包或应用商店更新'}),
  onWidgetAction:fn=>{widgetListeners.add(fn);return ()=>widgetListeners.delete(fn);},
  examCalendar:()=>fetchOfficialCalendar(fetchImpl),
  widgetOpen:()=>effects.widgetHelp?.()||Promise.resolve({ok:false,error:'请在手机桌面添加 StudyFlow 小组件'}),
  widgetStatus:()=>effects.widgetStatus?.()||Promise.resolve(null),
  widgetHome:()=>effects.widgetHome?.()||Promise.resolve({ok:false}),
  onLifecycle:fn=>{lifecycleListeners.add(fn);return ()=>lifecycleListeners.delete(fn);},
  async lifecycle(isActive){foreground=isActive;if(!isActive){clearTimer(timer);}for(const fn of lifecycleListeners)await fn(isActive);await mutation;if(isActive)schedule(500);},
  flushWidgetActions(){widgetReady=true;if(pendingWidgetInput){const input=pendingWidgetInput;pendingWidgetInput=null;bridge.widgetAction(input);}},
  widgetAction(input){if(!widgetReady){pendingWidgetInput=input;return;}if(input.workspaceId&&input.workspaceId!==active.workspaceId)return;for(const fn of widgetListeners)fn(input);},
  flush:()=>mutation,
  close(){epoch++;foreground=false;clearTimer(timer);listeners.clear();widgetListeners.clear();lifecycleListeners.clear();}
 };
 return bridge;
}
