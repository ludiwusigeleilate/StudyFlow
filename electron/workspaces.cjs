'use strict';

// A Windows profile can contain several StudyFlow cloud accounts. Never share
// one SQLite database between them: the original studyflow.sqlite remains the
// guest / legacy workspace and is never moved or deleted automatically.
const fs=require('node:fs');
const path=require('node:path');
const {createHash,randomBytes}=require('node:crypto');
const {openStudyDatabase}=require('./database.cjs');
const {mergeStudySnapshots}=require('./sync-merge.cjs');

const BACKUP_FORMAT='studyflow-backup-v1';
const ALLOWED_REASON=new Set(['before-cloud-pull','before-import','before-guest-copy','manual']);
const NAME=/^StudyFlow_[0-9TZ-]{16,25}_[a-f0-9]{6}\.json$/;

// Writers and the renderer limit JSON by UTF-16 code units. Chinese text
// takes up to three UTF-8 bytes per unit, so check both bounds on disk.
const MAX_JSON_LENGTH=8_000_000;
function readBoundedJSONText(file,fsImpl=fs){
  if(fsImpl.statSync(file).size>MAX_JSON_LENGTH*3)throw new Error('文件超过容量限制');
  const content=fsImpl.readFileSync(file,'utf8');
  if(content.length>MAX_JSON_LENGTH)throw new Error('文件超过容量限制');
  return content;
}
function checkpointLabel(name){
  const iso=name.slice(10,29).replace(/T(\d+)-(\d+)-(\d+)$/,'T$1:$2:$3Z');
  const date=new Date(iso);
  return Number.isNaN(date.getTime())?name:date.toLocaleString('zh-CN',{hour12:false});
}

function identityKey(identity){
  if(!identity)return 'guest';
  const envId=String(identity.envId||'');
  const userId=String(identity.userId||'');
  if(!/^[a-z0-9][a-z0-9-]{2,62}$/i.test(envId)||
     !/^[a-zA-Z0-9_-]{3,64}$/.test(userId))throw new Error('用户身份信息不安全，无法切换工作区');
  return createHash('sha256').update(`${envId}:${userId}`).digest('hex').slice(0,32);
}

function createWorkspaceStore({baseDir,dbFactory=openStudyDatabase,fsImpl=fs}={}){
  if(!baseDir||!path.isAbsolute(baseDir))throw new Error('需要明确的用户数据目录');
  const guestFile=path.join(baseDir,'studyflow.sqlite');
  let scope='guest';
  let activeFile=guestFile;
  let database=dbFactory(activeFile);

  function fileFor(key){return key==='guest'?guestFile:path.join(baseDir,'profiles',key,'studyflow.sqlite');}
  function status(){return {kind:scope==='guest'?'guest':'account',workspaceId:scope};}
  function switchTo(identity){
    const nextScope=identityKey(identity);
    if(nextScope===scope)return {ok:true,...status(),changed:false};
    const nextFile=fileFor(nextScope);
    fsImpl.mkdirSync(path.dirname(nextFile),{recursive:true});
    // Open the destination before releasing the active database. On a failed
    // open, the caller retains its original local records unchanged.
    const next=dbFactory(nextFile);
    const old=database;
    database=next;scope=nextScope;activeFile=nextFile;
    try{old.close();}catch{}
    return {ok:true,...status(),changed:true};
  }
  function loadState(){return database.loadState();}
  function saveState(state,base){
    let target=state;
    const current=base!==undefined?database.loadState():null;
    if(current){
      let merged=mergeStudySnapshots(base,state,current);
      if(merged.conflicts.length){const choices=Object.fromEntries(merged.conflicts.map(c=>[c.key,'local']));merged=mergeStudySnapshots(base,state,current,{resolutions:choices});}
      target=merged.snapshot;
    }
    const result=database.saveState(target);return {...result,data:database.loadState(),workspaceId:scope};
  }
  function readSyncState(){return database.readSyncState();}
  function patchSyncState(patch){return database.patchSyncState(patch);}
  function getAgentCheckpoint(threadId){return database.getAgentCheckpoint(threadId);}
  function putAgentCheckpoint(threadId,record){return database.putAgentCheckpoint(threadId,record);}
  function listAgentCheckpoints(){return database.listAgentCheckpoints();}
  function deleteAgentCheckpoint(threadId){return database.deleteAgentCheckpoint(threadId);}
  function saveSyncResult(snapshot,base,pending,at){return database.saveSyncResult(snapshot,base,pending,at);}
  function backupDirectory(){return path.join(baseDir,'local-backups',scope);}
  function checkpoint(reason){
    if(!ALLOWED_REASON.has(reason))throw new Error('不允许的备份类型');
    const snapshot=database.loadState();
    if(!snapshot)return {ok:true,skipped:true};
    const {cloudConfig:_oldCloud,page:_page,focusDraft:_focus,...persisted}=snapshot;
    const content=JSON.stringify({format:BACKUP_FORMAT,createdAt:new Date().toISOString(),reason,
      state:{...persisted,page:'home',focusDraft:null}});
    if(content.length>MAX_JSON_LENGTH)throw new Error('本地数据超过备份容量，请先手动导出');
    const location=backupDirectory();
    fsImpl.mkdirSync(location,{recursive:true});
    const name=`StudyFlow_${new Date().toISOString().replace(/[:.]/g,'-')}_${randomBytes(3).toString('hex')}.json`;
    fsImpl.writeFileSync(path.join(location,name),content,{encoding:'utf8',flag:'wx',mode:0o600});
    return {ok:true,name};
  }
  function listCheckpoints(){
    try{return fsImpl.readdirSync(backupDirectory()).filter(name=>NAME.test(name))
      .sort().reverse().slice(0,60).map(name=>({name,label:checkpointLabel(name)}));}
    catch(error){if(error?.code==='ENOENT')return [];throw error;}
  }
  function readCheckpoint(name){
    if(typeof name!=='string'||!NAME.test(name))throw new Error('备份名称无效');
    const file=path.join(backupDirectory(),name);
    return readBoundedJSONText(file,fsImpl);
  }
  function guestData(){
    if(scope==='guest')return null;
    const guest=dbFactory(guestFile);
    try{return guest.loadState();}finally{guest.close();}
  }
  function syncBasePath(){return path.join(baseDir,'profiles',scope,'cloud-sync-base.json');}
  function readSyncBase(){
    if(scope==='guest')return null;
    const persisted=database.readSyncState?.().base;if(persisted)return persisted;
    try{
      const file=syncBasePath();
      const data=JSON.parse(readBoundedJSONText(file,fsImpl));
      if(!data||typeof data.updatedAt!=='string'||!data.snapshot)return null;
      return data;
    }catch(error){if(error?.code==='ENOENT')return null;throw error;}
  }
  function writeSyncBase(data){
    if(scope==='guest')throw new Error('访客区不支持云同步');
    if(!data||typeof data.updatedAt!=='string'||!data.snapshot)throw new Error('同步基线无效');
    const content=JSON.stringify(data);
    if(content.length>MAX_JSON_LENGTH)throw new Error('同步基线超出容量');
    const target=syncBasePath(),temp=`${target}.tmp`;
    fsImpl.mkdirSync(path.dirname(target),{recursive:true});
    fsImpl.writeFileSync(temp,content,{encoding:'utf8',mode:0o600});
    fsImpl.renameSync(temp,target);
    return {ok:true};
  }
  function forgetSyncBase(){
    database.patchSyncState?.({base:null,dirty:true,blocked:false,conflicts:[],lastSuccess:null});
    if(scope!=='guest')try{fsImpl.unlinkSync(syncBasePath());}catch(error){if(error?.code!=='ENOENT')throw error;}
  }
  function purgeActiveAccount(){
    if(scope==='guest')throw new Error('访客工作区不可由注销操作删除');
    const key=scope;
    const accountDir=path.join(baseDir,'profiles',key);
    const backupDir=path.join(baseDir,'local-backups',key);
    switchTo(null); // Close the user's SQLite handle before removing files.
    fsImpl.rmSync(accountDir,{recursive:true,force:true});
    fsImpl.rmSync(backupDir,{recursive:true,force:true});
    return {ok:true};
  }
  function close(){database.close();}
  return {status,switchTo,loadState,saveState,checkpoint,listCheckpoints,readCheckpoint,guestData,
    getAgentCheckpoint,putAgentCheckpoint,listAgentCheckpoints,deleteAgentCheckpoint,
    readSyncState,patchSyncState,saveSyncResult,readSyncBase,writeSyncBase,forgetSyncBase,purgeActiveAccount,close};
}

module.exports={createWorkspaceStore,identityKey,readBoundedJSONText,MAX_JSON_LENGTH};
