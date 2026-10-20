export function nativeStorage(plugin){
 const parse=value=>value==null?null:JSON.parse(value);
 return {
  canRemember:true,
  get:async key=>parse((await plugin.get({key})).value),
  set:async(key,value)=>{await plugin.set({key,value:JSON.stringify(value)});},
  remove:async key=>{await plugin.remove({key});},
  secureGet:async key=>parse((await plugin.secureGet({key})).value),
  secureSet:async(key,value)=>{await plugin.secureSet(value==null?{key}:{key,value:JSON.stringify(value)});},
 };
}
// Development-only IndexedDB backend. Preview credentials stay in memory.
export async function previewStorage(){
 const db=await new Promise((resolve,reject)=>{const request=indexedDB.open('studyflow-mobile-preview',1);request.onupgradeneeded=()=>request.result.createObjectStore('records');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
 const op=(mode,fn)=>new Promise((resolve,reject)=>{const tx=db.transaction('records',mode);const request=fn(tx.objectStore('records'));let result;request.onsuccess=()=>{result=request.result;};tx.oncomplete=()=>resolve(result??null);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Storage transaction aborted'));});
 const vault=new Map();return {canRemember:false,get:key=>op('readonly',s=>s.get(key)),set:(key,value)=>op('readwrite',s=>s.put(value,key)),remove:key=>op('readwrite',s=>s.delete(key)),secureGet:async key=>vault.get(key)||null,secureSet:async(key,value)=>{if(value==null)vault.delete(key);else vault.set(key,value);}};
}
