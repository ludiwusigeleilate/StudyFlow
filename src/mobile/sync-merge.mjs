// Mobile adapter derived from the desktop service; contracts are regression tested.

// Three-way merge of study *content*. Device-local UI state, in-progress timers
// and cloud credentials must never be moved between devices.
const COLLECTIONS=['tasks','notes','sessions','checkins'];
const SETTINGS=['profile.nickname','profile.examYear','profile.avatar','examDate','subjects','mode',
  'settings.reminderEnabled','settings.reminderTime','settings.dailyBudget'];
const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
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
function mergeRecord(base,local,remote,collection,id,conflicts,resolutions,derivedActual=new Set()){
  const key=`${collection}:${id}`;
  const prefix={tasks:'学习任务',notes:'学习笔记',sessions:'专注记录',checkins:'打卡日期'}[collection];
  const label=`${prefix} · ${local?.title||remote?.title||id}`;
  if(equal(local,remote)||equal(local,base)||equal(remote,base)||
     local===undefined||remote===undefined)return pickThreeWay(base,local,remote,key,conflicts,resolutions,label);
  if(collection==='checkins')return pickThreeWay(base,local,remote,key,conflicts,resolutions,label);
  const merged={};
  for(const property of new Set([...Object.keys(base||{}),...Object.keys(local),...Object.keys(remote)])){
    if(collection==='tasks'&&property==='actual'&&derivedActual.has(id)){merged.actual=local.actual;continue;}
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
  const derivedActual=new Set([...(base?.sessions||[]),...(local?.sessions||[]),...(remote?.sessions||[])].filter(s=>s.taskId!=null).map(s=>String(s.taskId)));
  for(const collection of COLLECTIONS){
    const b=records(base,collection),l=records(local,collection),r=records(remote,collection);
    const all=new Set([...b.keys(),...l.keys(),...r.keys()]);
    merged[collection]=[];
    for(const id of all){
      const chosen=mergeRecord(b.get(id),l.get(id),r.get(id),collection,id,conflicts,resolutions,derivedActual);
      if(chosen!==undefined)merged[collection].push(chosen);
    }
    if(collection==='checkins')merged[collection].sort();
  }
  const actualFor=(snapshot,id)=>(snapshot?.sessions||[]).filter(s=>String(s.taskId)===id).reduce((sum,s)=>sum+Math.max(0,Number(s.minutes)||0),0);
  for(const task of merged.tasks){
    const id=String(task.id);if(!derivedActual.has(id))continue;
    const basetask=base?.tasks?.find(t=>String(t.id)===id);
    const legacy=basetask?Math.max(0,(Number(basetask.actual)||0)-actualFor(base,id)):
      Math.max(0,...[local,remote].map(s=>Math.max(0,(Number(s?.tasks?.find(t=>String(t.id)===id)?.actual)||0)-actualFor(s,id))));
    task.actual=legacy+actualFor(merged,id);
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

export {mergeStudySnapshots,contentOf};
