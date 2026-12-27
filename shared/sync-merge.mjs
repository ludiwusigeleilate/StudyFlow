// Three-way merge of study *content*. Device-local UI state, in-progress timers
// and cloud credentials must never be moved between devices.
const COLLECTIONS=['tasks','notes','sessions','checkins','habits','habitLogs','events'];
const EXTRA_COLLECTIONS=['goals','exams'];
const SETTINGS=['profile.nickname','profile.examYear','profile.avatar','examDate','subjects','mode',
  'settings.reminderEnabled','settings.reminderTime','settings.examToolsEnabled','settings.planningBufferPercent','settings.studyTimetable','settings.learningProfile','settings.planHistory','settings.taskReminders','settings.agentToolRuns'];
const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
function equal(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  if(Array.isArray(a))return a.length===b.length&&a.every((item,index)=>equal(item,b[index]));
  const keys=Object.keys(a).filter(key=>a[key]!==undefined);
  return keys.length===Object.keys(b).filter(key=>b[key]!==undefined).length&&keys.every(key=>Object.hasOwn(b,key)&&equal(a[key],b[key]));
}
const get=(o,path)=>path.split('.').reduce((v,k)=>v?.[k],o);
function mergePlanHistory(...histories){
 const records=new Map();
 for(const items of histories)for(const record of Array.isArray(items)?items:[])if(record&&typeof record.id==='string'&&typeof record.date==='string'&&!records.has(record.id))records.set(record.id,clone(record));
 return [...records.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id)).slice(-30);
}
function mergeAgentToolRuns(...histories){const records=new Map();for(const items of histories)for(const item of Array.isArray(items)?items:[])if(item?.requestId)records.set(item.requestId,clone(item));return [...records.values()].sort((a,b)=>String(a.at).localeCompare(String(b.at))).slice(-2000);}
function set(o,path,v){
  const parts=path.split('.');let current=o;
  for(const part of parts.slice(0,-1))current=current[part]??=( {} );
  const key=parts.at(-1);
  if(v===undefined)delete current[key];
  else current[key]=clone(v);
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
// A choice applies only to the pair the user saw. Recheck on every upload retry.
function reviewedChoices(conflicts,choices){
  const result={};
  for(const {key,local,remote} of conflicts||[]){
    const choice=choices?.[key];
    if(choice==='local'||choice==='remote')result[key]={choice,local,remote};
  }
  return result;
}
function sessionTotals(snapshot){
  const totals=new Map();
  for(const s of snapshot?.sessions||[]){
    if(s.taskId==null)continue;
    const id=String(s.taskId),sum=totals.get(id)||{actual:0,credit:0,entries:new Map()};
    sum.entries.set(String(s.id),[s.minutes,s.taskProgressMinutes]);
    sum.actual+=Math.max(0,Number(s.minutes)||0);
    if(Number.isInteger(s.taskProgressMinutes))sum.credit+=Math.max(0,s.taskProgressMinutes);
    totals.set(id,sum);
  }
  return totals;
}
function sameSessions(a,b){
  if(a.entries.size!==b.entries.size)return false;
  for(const [id,[minutes,credit]] of a.entries){
    const other=b.entries.get(id);
    if(!other||other[0]!==minutes||other[1]!==credit)return false;
  }
  return true;
}
// Only derive remaining time if each device's edits are explained by its timer.
// The baseline already includes its sessions. Keep manual estimates as the anchor.
function focusChanges(base,local,remote){
  const inputs=[base,local,remote];
  const totals=inputs.map(sessionTotals);
  const changes=new Map();
  if(!totals.some(t=>t.size))return changes;
  const tasks=inputs.map(s=>records(s,'tasks'));
  const remaining=t=>Number.isInteger(t.remainingMinutes)&&t.remainingMinutes>=0?t.remainingMinutes:Math.max(0,t.minutes-(t.actual||0));
  for(const id of new Set(totals.flatMap(t=>[...t.keys()]))){
    const [b,l,r]=tasks.map(m=>m.get(id));
    if(!l||!r)continue;
    const sums=totals.map(t=>t.get(id)||{actual:0,credit:0,entries:new Map()});
    // Single-sided changes already include exact progress, including legacy adjustments.
    if(sameSessions(sums[1],sums[2])||sameSessions(sums[0],sums[1])||sameSessions(sums[0],sums[2]))continue;
    const legacy=i=>Math.max(0,(tasks[i].get(id)?.actual||0)-sums[i].actual);
    const change={legacy:b?legacy(0):Math.max(legacy(1),legacy(2))};
    const first=b?0:1;
    const origin=b||l;
    const anchor=remaining(origin)+sums[first].credit;
    const fromTimer=(t,i)=>!t||(t.minutes===origin.minutes&&remaining(t)===Math.max(0,anchor-sums[i].credit));
    if(sums.some(sum=>sum.credit!==sums[0].credit)&&fromTimer(l,1)&&fromTimer(r,2)){
      change.anchor=anchor;
      change.before=remaining(origin);
    }
    changes.set(id,change);
  }
  return changes;
}
function applyFocusChanges(snapshot,changes){
  if(!changes.size)return;
  const totals=sessionTotals(snapshot);
  snapshot.tasks=snapshot.tasks.map(task=>{
    const id=String(task.id),change=changes.get(id);
    if(!change)return task;
    const sum=totals.get(id)||{actual:0,credit:0};
    const next={...task,actual:change.legacy+sum.actual};
    if(change.anchor===undefined)return next;
    next.remainingMinutes=Math.max(0,change.anchor-sum.credit);
    if(change.before>0&&!next.remainingMinutes&&!next.done&&!['done','paused','skipped'].includes(next.status)){
      Object.assign(next,{done:true,status:'done',autoCompletedByFocus:true});
    }else if(next.remainingMinutes>0&&next.autoCompletedByFocus){
      next.done=false;
      next.status='pending';
      delete next.autoCompletedByFocus;
    }
    return next;
  });
}
function pickThreeWay(base,local,remote,key,conflicts,resolutions,label=key){
  if(equal(local,remote))return clone(local);
  if(equal(local,base))return clone(remote);
  if(equal(remote,base))return clone(local);
  const selected=resolutions?.[key];
  const choice=typeof selected==='string'?selected:selected&&equal(selected.local,local)&&equal(selected.remote,remote)?selected.choice:null;
  if(choice==='local')return clone(local);
  if(choice==='remote')return clone(remote);
  conflicts.push({key,label,local:clone(local),remote:clone(remote)});
  return clone(local); // Not committed while conflicts exist.
}
function mergeRecord(base,local,remote,collection,id,conflicts,resolutions,changes){
  const key=`${collection}:${id}`;
  const prefix={tasks:'学习任务',notes:'学习笔记',sessions:'专注记录',checkins:'打卡日期',habits:'每日习惯',habitLogs:'习惯打卡',goals:'学习目标',exams:'模考记录',events:'日历事件'}[collection];
  const label=`${prefix} · ${local?.title||remote?.title||id}`;
  if(equal(local,remote)||equal(local,base)||equal(remote,base)||
     local===undefined||remote===undefined)return pickThreeWay(base,local,remote,key,conflicts,resolutions,label);
  if(collection==='checkins')return pickThreeWay(base,local,remote,key,conflicts,resolutions,label);
  const merged={};
  for(const property of new Set([...Object.keys(base||{}),...Object.keys(local),...Object.keys(remote)])){
    if(collection==='tasks'&&changes.has(id)){
      if(property==='actual'||(property==='remainingMinutes'&&changes.get(id).anchor!==undefined))continue;
    }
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
  for(const collection of EXTRA_COLLECTIONS)if(snapshot?.[collection]!==undefined)content[collection]=clone(snapshot[collection]);
  if(EXTRA_COLLECTIONS.some(c=>snapshot?.[c]!==undefined)||snapshot?.events!==undefined||snapshot?.habits?.length||snapshot?.habitLogs?.length||snapshot?.settings?.studyTimetable!==undefined||snapshot?.settings?.planHistory!==undefined||(snapshot?.notes||[]).some(n=>n.attachments!==undefined)||(snapshot?.tasks||[]).some(t=>t.goalId||t.examId||t.planningOrigin))content.contentVersion=2;
  return content;
}
// Legacy clients omit fields they cannot store. Absence in a v1 snapshot is not
// an instruction to delete v2 data; v2 deletions use empty arrays/version marker.
function preserveLegacy(base,remote){
  if(!remote)return remote;
  const result=clone(remote);
  if(result.settings?.planningBufferPercent===undefined&&base?.settings?.planningBufferPercent!==undefined){result.settings??={};result.settings.planningBufferPercent=base.settings.planningBufferPercent;}
  for(const c of ['habits','habitLogs','events'])if(result[c]===undefined&&base?.[c]!==undefined)result[c]=clone(base[c]);
  if(remote.contentVersion>=2)return result;
  for(const c of EXTRA_COLLECTIONS)if(result[c]===undefined&&base?.[c]!==undefined)result[c]=clone(base[c]);
  if(result.settings?.studyTimetable===undefined&&base?.settings?.studyTimetable!==undefined){result.settings??={};result.settings.studyTimetable=clone(base.settings.studyTimetable);}
  if(result.settings?.learningProfile===undefined&&base?.settings?.learningProfile!==undefined){result.settings??={};result.settings.learningProfile=clone(base.settings.learningProfile);}
  for(const [c,fields] of [['notes',['attachments']],['tasks',['goalId','chapterId','examId','lossId','reviewWeek','reviewAction','planningOrigin']]]){
    const previous=new Map((base?.[c]||[]).map(t=>[String(t.id),t]));
    for(const item of result[c]||[])for(const field of fields)if(item[field]===undefined&&previous.get(String(item.id))?.[field]!==undefined)item[field]=clone(previous.get(String(item.id))[field]);
  }
  return result;
}
function mergeStudySnapshots(base,local,remote,{resolutions={}}={}){
  if(!local||typeof local!=='object')throw new Error('缺少本地学习记录');
  if(remote?.contentVersion>2)throw new Error('云端学习数据来自较新版本，请先更新 StudyFlow');
  const conflicts=[];
  const merged=clone(local);
  const originalRemote=remote;
  remote=preserveLegacy(base,remote);
  const changes=focusChanges(base,local,remote);
  for(const collection of [...COLLECTIONS,...EXTRA_COLLECTIONS]){
    if(EXTRA_COLLECTIONS.includes(collection)&&![base,local,remote].some(s=>s?.[collection]!==undefined))continue;
    const b=records(base,collection),l=records(local,collection),r=records(remote,collection);
    const all=new Set([...b.keys(),...l.keys(),...r.keys()]);
    merged[collection]=[];
    for(const id of all){
      const chosen=mergeRecord(b.get(id),l.get(id),r.get(id),collection,id,conflicts,resolutions,changes);
      if(chosen!==undefined)merged[collection].push(chosen);
    }
    if(collection==='checkins')merged[collection].sort();
  }
  applyFocusChanges(merged,changes);
  for(const path of SETTINGS){
    const key=`field:${path}`;
    const b=get(base,path),l=get(local,path),r=get(remote,path);
    if(path==='settings.agentToolRuns'){if([b,l,r].some(Array.isArray))set(merged,path,mergeAgentToolRuns(b,l,r));continue;}
    if(path==='settings.planHistory'){if([b,l,r].some(Array.isArray))set(merged,path,mergePlanHistory(b,l,r));continue;}
    // On a first connection, account preferences follow the existing cloud
    // account; local navigation/theme remain device-specific.
    if(!base&&remote){set(merged,path,clone(r===undefined?l:r));continue;}
    set(merged,path,pickThreeWay(b,l,r,key,conflicts,resolutions));
  }
  return {snapshot:merged,conflicts,needsUpload:!equal(contentOf(merged),contentOf(originalRemote)),
    needsDownload:!equal(contentOf(merged),contentOf(local))};
}

export {focusChanges,applyFocusChanges,reviewedChoices,mergeStudySnapshots,contentOf,mergePlanHistory,mergeAgentToolRuns};
