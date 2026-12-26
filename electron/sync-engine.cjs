'use strict';
const {mergeStudySnapshots,contentOf,reviewedChoices}=require('./sync-merge.cjs');
const {identityKey}=require('./workspaces.cjs');

// SQLite owns the pending revision and acknowledged baseline. Network failures
// never remove a pending revision. Only one roundtrip runs per process.
function createSyncEngine({store,cloud,online=()=>true,onChange=()=>{},now=Date.now,
  setTimer=setTimeout,clearTimer=clearTimeout,pollMs=30_000}={}){
  let timer=null,running=null,stopped=false,paused=false,generation=0;
  let view={state:'idle',error:'',conflicts:[],lastSuccess:null};
  const identity=()=>`${store.status().workspaceId}:${cloud.status().user?.id||''}`;
  const valid=()=>{const user=cloud.status();return store.status().kind==='account'&&!!user.user&&store.status().workspaceId===identityKey({envId:user.envId,userId:user.user.id});};
  function emit(patch){view={...view,...patch};onChange({status:{...view},workspaceId:store.status().workspaceId});}
  function schedule(delay=pollMs){
    if(stopped||paused)return;clearTimer(timer);timer=setTimer(()=>{timer=null;run();},delay);timer?.unref?.();
  }
  async function cycle(resolutions){
    if(stopped||paused||!valid()){emit({state:'idle',error:'',conflicts:[]});return {ok:false};}
    const id=identity(),epoch=generation;
    const stillCurrent=()=>!stopped&&!paused&&epoch===generation&&identity()===id;
    try{
      const initial=store.readSyncState();
      view.lastSuccess=initial.lastSuccess||null;
      if(!online()){emit({state:'offline',error:'',conflicts:[]});schedule(10_000);return {ok:false};}
      if(initial.conflicts?.length&&!resolutions){emit({state:'conflict',conflicts:initial.conflicts,error:initial.error||''});return {ok:false,conflict:true};}
      if(initial.nextRetry>now()&&!resolutions){emit({state:'pending'});schedule(initial.nextRetry-now());return {ok:false};}
      const snapshot=store.loadState();if(!snapshot){schedule();return {ok:false};}
      emit({state:'syncing',error:'',conflicts:[]});
      const base=store.readSyncBase();
      const result=await cloud.sync({snapshot:contentOf(snapshot),base:base?{...base,snapshot:contentOf(base.snapshot)}:null,resolutions:reviewedChoices(initial.conflicts,resolutions)});
      if(!stillCurrent())return {ok:false,stale:true};
      if(!result.ok){
        if(result.conflict){
          const conflicts=result.conflicts||[];
          store.patchSyncState({conflicts,error:result.error||'需要检查云端变化',blocked:true});
          emit({state:'conflict',conflicts,error:result.error});return result;
        }
        throw new Error(result.error||'云同步暂不可用');
      }
      const current=store.loadState();
      const latest=mergeStudySnapshots(snapshot,current,result.snapshot);
      if(latest.conflicts.length){
        // Save the remote baseline but keep the local edits untouched. A normal
        // next three-way merge must still use the pre-roundtrip baseline.
        store.patchSyncState({conflicts:latest.conflicts,error:'同步期间同一字段发生修改，请选择保留内容',blocked:true});
        emit({state:'conflict',conflicts:latest.conflicts,error:'同步期间同一字段发生修改'});return {ok:false,conflict:true};
      }
      if(latest.needsDownload)store.checkpoint('before-cloud-pull');
      const pending=latest.needsUpload;
      store.saveSyncResult(latest.snapshot,{updatedAt:result.updatedAt,snapshot:result.snapshot},pending,now());
      emit({state:pending?'pending':'synced',error:'',conflicts:[],lastSuccess:now()});
      onChange({workspaceId:store.status().workspaceId,before:current,snapshot:store.loadState(),status:{...view}});
      schedule(pending?1000:pollMs);return {ok:true,...view};
    }catch(error){
      if(!stillCurrent())return {ok:false,stale:true};
      const prior=store.readSyncState();const attempts=(prior.attempts||0)+1;
      const delay=Math.min(5*60_000,1000*2**Math.min(attempts,8));
      const message=String(error.message||'同步失败').slice(0,180);
      store.patchSyncState({attempts,nextRetry:now()+delay,error:message});
      emit({state:online()?'error':'offline',error:message});schedule(delay);return {ok:false,error:message};
    }
  }
  function run(resolutions){
    if(running)return running;
    const durable=valid()?store.readSyncState():null;
    if(durable?.blocked&&!resolutions){emit({state:'conflict',error:durable.error,conflicts:durable.conflicts||[]});return Promise.resolve({ok:false,conflict:true});}
    running=cycle(resolutions).finally(()=>{running=null;});return running;
  }
  return {
    status(){return {...view};},
    run,
    localChanged(){
      if(!valid())return;
      const sync=store.readSyncState();
      if(!sync.dirty||sync.blocked||running)return;
      emit({state:online()?'pending':'offline'});
      schedule(1500);
    },
    reconnect(){if(valid()){store.patchSyncState({nextRetry:0,attempts:0});schedule(100);}},
    async pause(){paused=true;generation++;clearTimer(timer);await running;},
    resume(){paused=false;generation++;view={state:'idle',error:'',conflicts:[],lastSuccess:null};schedule(500);},
    start(){stopped=false;paused=false;schedule(1000);},
    stop(){stopped=true;generation++;clearTimer(timer);},
  };
}
module.exports={createSyncEngine};
