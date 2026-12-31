'use strict';

// Three-way merge of study *content*. Device-local UI state, in-progress timers
// and cloud credentials must never be moved between devices.
const COLLECTIONS=['tasks','notes','sessions','checkins'];
const SETTINGS=['profile.nickname','profile.examYear','examDate','mode',
  'settings.reminderEnabled','settings.reminderTime'];
const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
// 自建 PostgreSQL 用 JSONB 保存快照，取回的对象键顺序会被打乱。学习内容比较
// 必须忽略对象键顺序（数组顺序仍然有意义），否则相同内容会被误判为修改。
const canonical=value=>{
  if(Array.isArray(value))return value.map(canonical);
  if(value&&typeof value==='object'){
    const sorted={};
    for(const key of Object.keys(value).sort())sorted[key]=canonical(value[key]);
    return sorted;
  }
  return value;
};
const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const get=(o,path)=>path.split('.').reduce((v,k)=>v?.[k],o);
function set(o,path,v){
  const parts=path.split('.');let current=o;
  for(const part of parts.slice(0,-1))current=current[part]??=( {} );
  if(v!==undefined)current[parts.at(-1)]=clone(v);
}
const keyOf=(item,collection)=>String(collection==='checkins'?item:item.id);
function records(snapshot,collection){
  const result=new Map();
  for(const item of (snapshot?.[collection]||[])){
    const key=keyOf(item,collection);
    if(!key||key==='undefined'||result.has(key))throw new Error(`学习记录 ${collection} 中存在重复或无效的 ID`);
    result.set(key,item);
  }
  return result;
}
function pickThreeWay(base,local,remote,key,conflicts,resolutions,label=key){
  if(equal(local,remote))return clone(local);
  if(equal(local,base))return clone(remote);
  if(equal(remote,base))return clone(local);
  if(resolutions?.[key]==='local')return clone(local);
  if(resolutions?.[key]==='remote')return clone(remote);
  conflicts.push({key,label,local:clone(local),remote:clone(remote)});
  return clone(local); // Not committed while conflicts exist.
}
function mergeRecord(base,local,remote,collection,id,conflicts,resolutions){
  const key=`${collection}:${id}`;
  const prefix={tasks:'学习任务',notes:'学习笔记',sessions:'专注记录',checkins:'打卡日期'}[collection];
  const label=`${prefix} · ${local?.title||remote?.title||id}`;
  if(equal(local,remote)||equal(local,base)||equal(remote,base)||
     local===undefined||remote===undefined)return pickThreeWay(base,local,remote,key,conflicts,resolutions,label);
  if(collection==='checkins')return pickThreeWay(base,local,remote,key,conflicts,resolutions,label);
  const merged={};
  for(const property of new Set([...Object.keys(base||{}),...Object.keys(local),...Object.keys(remote)])){
    const result=pickThreeWay(base?.[property],local[property],remote[property],`${key}:${property}`,
      conflicts,resolutions,`${label} · ${property}`);
    if(result!==undefined)merged[property]=result;
  }
  return merged;
}
function contentOf(snapshot){
  const content={};
  for(const collection of COLLECTIONS)content[collection]=clone(snapshot?.[collection]||[]);
  for(const property of SETTINGS)set(content,property,get(snapshot,property));
  return content;
}
function mergeStudySnapshots(base,local,remote,{resolutions={}}={}){
  if(!local||typeof local!=='object')throw new Error('缺少本地学习记录');
  const conflicts=[];
  const merged=clone(local);
  for(const collection of COLLECTIONS){
    const b=records(base,collection),l=records(local,collection),r=records(remote,collection);
    const all=new Set([...b.keys(),...l.keys(),...r.keys()]);
    merged[collection]=[];
    for(const id of all){
      const chosen=mergeRecord(b.get(id),l.get(id),r.get(id),collection,id,conflicts,resolutions);
      if(chosen!==undefined)merged[collection].push(chosen);
    }
    if(collection==='checkins')merged[collection].sort();
  }
  for(const path of SETTINGS){
    const key=`field:${path}`;
    const b=get(base,path),l=get(local,path),r=get(remote,path);
    // On a first connection, account preferences follow the existing cloud
    // account; local navigation/theme remain device-specific.
    if(!base&&remote){set(merged,path,clone(r===undefined?l:r));continue;}
    set(merged,path,pickThreeWay(b,l,r,key,conflicts,resolutions));
  }
  return {snapshot:merged,conflicts,needsUpload:!equal(contentOf(merged),contentOf(remote)),
    needsDownload:!equal(contentOf(merged),contentOf(local))};
}

module.exports={mergeStudySnapshots,contentOf};
