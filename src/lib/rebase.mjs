import {mergePlanHistory,mergeAgentToolRuns,focusChanges,applyFocusChanges} from '../../shared/sync-merge.mjs';
// Preserve edits made after a background save/sync started. Untouched fields
// follow the newly persisted state; newer local edits remain the user's intent.
export function rebaseStudyState(base, local, remote) {
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const pick=(b,l,r)=>same(b,l)?r:l;
  const result={...remote,...local};
  for(const collection of ['tasks','notes','sessions','checkins','habits','habitLogs','goals','exams','events']){
    if(['goals','exams','events','habits','habitLogs'].includes(collection)&&![base,local,remote].some(s=>s?.[collection]!==undefined))continue;
    const key=x=>String(collection==='checkins'?x:x.id);
    const map=s=>new Map((s?.[collection]||[]).map(x=>[key(x),x]));
    const b=map(base),l=map(local),r=map(remote);result[collection]=[];
    for(const id of new Set([...l.keys(),...r.keys(),...b.keys()])){
      const before=b.get(id),current=l.get(id),saved=r.get(id);
      let next;
      if(collection==='checkins'||!before||!current||!saved)next=pick(before,current,saved);
      else{next={};for(const field of new Set([...Object.keys(before),...Object.keys(current),...Object.keys(saved)])){
        const value=pick(before[field],current[field],saved[field]);if(value!==undefined)next[field]=value;
      }}
      if(next!==undefined)result[collection].push(next);
    }
  }
  applyFocusChanges(result,focusChanges(base,local,remote));
  for(const field of ['examDate','subjects','mode'])result[field]=pick(base?.[field],local?.[field],remote?.[field]);
  for(const field of ['settings','profile']){
    result[field]={...remote?.[field],...local?.[field]};
    for(const name of Object.keys(result[field]))result[field][name]=pick(base?.[field]?.[name],local?.[field]?.[name],remote?.[field]?.[name]);
  }
  if([base,local,remote].some(state=>Array.isArray(state?.settings?.planHistory)))result.settings.planHistory=mergePlanHistory(base?.settings?.planHistory,local?.settings?.planHistory,remote?.settings?.planHistory);
  if([base,local,remote].some(state=>Array.isArray(state?.settings?.agentToolRuns)))result.settings.agentToolRuns=mergeAgentToolRuns(base?.settings?.agentToolRuns,local?.settings?.agentToolRuns,remote?.settings?.agentToolRuns);
  return JSON.parse(JSON.stringify(result));
}
