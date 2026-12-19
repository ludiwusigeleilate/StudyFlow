import { MemorySaver } from '@langchain/langgraph/web';

const PERSISTED_STATE=new Set(['runId','phase','pendingAction','proposal','baselineVersion','profileVersion','approved','result','error']);
const INTERNAL_CHANNEL=/^(?:__|branch:to:|start:|node$|checkpoint_id$)/;
const SECRET_KEY=/(?:api.?key|refresh.?token|image.?bytes|credential|learning.?snapshot|mock.?exam)/i;
const MAX_AGE=7*24*60*60*1000;
const copy=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));

export function validateAgentCheckpointPayload(value,path='checkpoint'){
  if(!value||typeof value!=='object')return;
  for(const [key,child] of Object.entries(value)){
    if(SECRET_KEY.test(key))throw new Error(`检查点包含敏感数据（${path}.${key}），已拒绝保存`);
    validateAgentCheckpointPayload(child,`${path}.${key}`);
  }
}

function compactTuple(tuple){
  const result=copy(tuple);
  const values=result.checkpoint?.channel_values||{};
  result.checkpoint.channel_values=Object.fromEntries(Object.entries(values).filter(([key])=>PERSISTED_STATE.has(key)||INTERNAL_CHANNEL.test(key)));
  result.pendingWrites=(result.pendingWrites||[]).filter(([,channel])=>PERSISTED_STATE.has(channel)||INTERNAL_CHANNEL.test(channel));
  const metadata=result.metadata||{};
  result.metadata=Object.fromEntries(['source','step','parents'].filter(key=>metadata[key]!==undefined).map(key=>[key,metadata[key]]));
  validateAgentCheckpointPayload(result);
  return result;
}

export function createAgentCheckpointSaver({storage,workspaceId,now=()=>Date.now()}={}){
  if(!storage||!['get','put','list','delete'].every(name=>typeof storage[name]==='function'))throw new TypeError('缺少本机智能体检查点存储');
  if(typeof workspaceId!=='string'||!workspaceId.trim())throw new TypeError('缺少智能体工作区标识');
  class WorkspaceMemorySaver extends MemorySaver{
    #loaded=new Set();
    #writes=Promise.resolve();
    #loading=new Map();
    async #hydrate(threadId){
      if(this.#loaded.has(threadId))return;
      if(this.#loading.has(threadId))return this.#loading.get(threadId);
      const pending=(async()=>{
        const record=await storage.get(threadId);
        if(record&&now()-Date.parse(record.updatedAt)<=MAX_AGE){
          for(const tuple of [...record.tuples].sort((a,b)=>a.checkpoint.ts.localeCompare(b.checkpoint.ts))){
            const parent=tuple.parentConfig?.configurable||{};
            const config={configurable:{thread_id:threadId,checkpoint_ns:tuple.config?.configurable?.checkpoint_ns||'',...(parent.checkpoint_id?{checkpoint_id:parent.checkpoint_id}:{})}};
            const stored=await super.put(config,tuple.checkpoint,tuple.metadata||{});
            for(const [taskId,channel,value] of tuple.pendingWrites||[])await super.putWrites({...stored,configurable:{...stored.configurable,checkpoint_id:tuple.config?.configurable?.checkpoint_id||tuple.checkpoint.id}},[[channel,value]],taskId);
          }
        }else if(record)await storage.delete(threadId);
        this.#loaded.add(threadId);
      })();
      this.#loading.set(threadId,pending);
      try{await pending;}finally{this.#loading.delete(threadId);}
    }
    async #savePending(threadId){
      const latest=await super.getTuple({configurable:{thread_id:threadId}});
      if(latest?.checkpoint?.channel_values?.phase!=='awaiting_confirmation')return;
      const tuples=[];
      for await(const tuple of super.list({configurable:{thread_id:threadId}}))tuples.push(compactTuple(tuple));
      if(tuples.length)await storage.put(threadId,{updatedAt:new Date(now()).toISOString(),tuples});
    }
    async getTuple(config){const id=config.configurable?.thread_id;if(id)await this.#hydrate(String(id));return super.getTuple(config);}
    async *list(config,options){const id=config.configurable?.thread_id;if(id)await this.#hydrate(String(id));yield* super.list(config,options);}
    async put(config,checkpoint,metadata,newVersions){
      const id=String(config.configurable?.thread_id||'');await this.#hydrate(id);
      const result=await super.put(config,checkpoint,metadata,newVersions);
      this.#writes=this.#writes.then(()=>this.#savePending(id));await this.#writes;
      return result;
    }
    async putWrites(config,writes,taskId,taskPath){
      const id=String(config.configurable?.thread_id||'');await this.#hydrate(id);
      await super.putWrites(config,writes,taskId,taskPath);
      this.#writes=this.#writes.then(()=>this.#savePending(id));await this.#writes;
    }
    async deleteThread(threadId){
      await this.#hydrate(threadId);await super.deleteThread(threadId);await storage.delete(threadId);this.#loaded.delete(threadId);
    }
    async listPending(){
      const records=await storage.list();const result=[];
      for(const record of records||[]){
        if(now()-Date.parse(record.updatedAt)>MAX_AGE){await storage.delete(record.threadId);continue;}
        const latest=[...(record.tuples||[])].sort((a,b)=>b.checkpoint.ts.localeCompare(a.checkpoint.ts))[0];
        const values=latest?.checkpoint?.channel_values||{};
        if(values.phase==='awaiting_confirmation'&&values.proposal)result.push({threadId:record.threadId,proposal:values.proposal,baselineVersion:values.baselineVersion,profileVersion:values.profileVersion||'',updatedAt:record.updatedAt});
      }
      return result;
    }
    validatePayload(value){validateAgentCheckpointPayload(value);}
  }
  return new WorkspaceMemorySaver();
}
