import { Annotation, END, MemorySaver, START, StateGraph } from '@langchain/langgraph/web';
import assistantRouting from '../../shared/assistant-routing.json' with {type:'json'};

const MAX_QUERY_TOOLS=assistantRouting.queryLimit;
function correctOrFail(state,error){
 const reason=error?.message||'工具参数无效';
 if(state.feedback)return {error:reason,phase:'failed'};
 return {feedback:reason.slice(0,400),phase:'correcting',parsed:null};
}

const last=(fallback)=>Annotation({reducer:(_current,next)=>next,default:()=>fallback});
const State=Annotation.Root({
  runId:last(''),request:last(''),history:last([]),skill:last(''),route:last(''),phase:last(''),
  queryCount:last(0),pendingAction:last(null),proposal:last(null),baselineVersion:last(''),profileVersion:last(''),
  feedback:last(''),approved:last(false),result:last(null),error:last(''),parsed:last(null),
});

const threadConfig=threadId=>({configurable:{thread_id:String(threadId)},recursionLimit:50});

export function createStudyAgentGraph(dependencies,{checkpointer=new MemorySaver()}={}){
  const {loadContext,askModel,parseAnswer,runReadTool,buildProposal,
    readCurrentVersion,commit}=dependencies;
  if([loadContext,askModel,parseAnswer,runReadTool,buildProposal,readCurrentVersion,commit].some(fn=>typeof fn!=='function'))
    throw new TypeError('智能体图缺少必需的运行能力');
  const queryResults=new Map();
  const builder=new StateGraph(State)
    .addNode('read_context',async state=>{
      return {phase:'reading_context'};
    })
    .addNode('call_model',async state=>{
      try{
        const context=await loadContext(state.request,state);
        const response=await askModel({runId:state.runId,request:state.request,history:state.history,skill:state.skill,
          context,feedback:state.feedback,toolResults:queryResults.get(state.runId)||[],queryCount:state.queryCount});
        if(!response?.ok)throw Error(response?.error||'AI 暂时不可用');
        let parsed;
        try{parsed=parseAnswer(response.answer);}catch(error){return correctOrFail(state,error);}
        if(!parsed||typeof parsed!=='object'||!Array.isArray(parsed.actions))throw Error('助手没有返回可识别的答复，请重试');
        return {parsed,phase:'routing'};
      }catch(error){return {error:error?.message||'AI 暂时不可用',phase:'failed'};}
    })
    .addNode('execute_query',async state=>{
      const actions=state.parsed.actions.filter(action=>action?.type==='query');
      const previous=queryResults.get(state.runId)||[];
      if(state.queryCount>=MAX_QUERY_TOOLS)return {error:'本轮查询过多，请合并筛选条件后重试。',phase:'failed'};
      const key=item=>JSON.stringify([item.tool,Object.entries(item.args||{}).sort(([a],[b])=>a.localeCompare(b))]);
      const seen=new Set(previous.map(key));
      const unique=actions.filter(action=>{
        const id=key(action);
        if(seen.has(id))return false;
        seen.add(id);
        return true;
      });
      if(!unique.length)return {error:'助手重复请求了相同查询，请缩小范围后重试。',phase:'failed'};
      if(previous.length+unique.length>MAX_QUERY_TOOLS)return {error:'本轮查询过多，请合并筛选条件后重试。',phase:'failed'};
      try{
        const context=await loadContext(state.request,state);
        const additions=await Promise.all(unique.map(async action=>({tool:action.tool,args:action.args||{},...await runReadTool(action,context,state)})));
        queryResults.set(state.runId,[...previous,...additions]);
        return {queryCount:previous.length+additions.length,phase:'reading_results'};
      }catch(error){return {error:error?.message||'读取学习资料失败，请重试。',phase:'failed'};}
    })
    .addNode('validate_output',async state=>{
      const actions=state.parsed.actions;
      const draftRevision=state.parsed.draft?.mode==='revise';
      if(actions.length||draftRevision){
        if(state.baselineVersion&&state.baselineVersion!==await readCurrentVersion())
          return {error:'生成期间日程已经变化，请重新生成预览。',phase:'stale'};
        let proposal;
        try{proposal=await buildProposal(state.parsed,state);}
        catch(error){return correctOrFail(state,error);}
        return {proposal:proposal??state.parsed,pendingAction:actions[0]?.type||(draftRevision?'draft':'write'),
          baselineVersion:state.baselineVersion||await readCurrentVersion(),phase:'proposal_ready'};
      }
      return {result:state.parsed,phase:'finished'};
    })
    .addNode('await_confirmation',async state=>({phase:'awaiting_confirmation'}))
    .addNode('execute_write',async state=>{
      if(!state.approved)return {phase:'cancelled',result:{cancelled:true}};
      const current=await readCurrentVersion();
      if(state.baselineVersion&&current!==state.baselineVersion)
        return {error:'日程已经变化，请重新生成预览后确认。',phase:'stale'};
      try{return {result:await commit(state.proposal,state),phase:'finished'};}
      catch(error){return {error:error?.message||'保存失败，请检查学习资料后重试。',phase:'failed'};}
    })
    .addNode('finish',async state=>({phase:state.phase||'finished'}))
    .addEdge(START,'read_context')
    .addConditionalEdges('read_context',state=>state.parsed?.actions?.some(action=>action?.type==='query')?'execute_query':state.parsed?'validate_output':'call_model',
      {execute_query:'execute_query',validate_output:'validate_output',call_model:'call_model'})
    .addConditionalEdges('call_model',state=>state.error?'finish':state.phase==='correcting'?'call_model':state.parsed?.actions?.some(action=>action?.type==='query')?'execute_query':'validate_output',
      {finish:'finish',call_model:'call_model',execute_query:'execute_query',validate_output:'validate_output'})
    .addConditionalEdges('execute_query',state=>state.error?'finish':'call_model',{finish:'finish',call_model:'call_model'})
    .addConditionalEdges('validate_output',state=>state.phase==='correcting'?'call_model':state.proposal?'await_confirmation':'finish',{call_model:'call_model',await_confirmation:'await_confirmation',finish:'finish'})
    .addEdge('await_confirmation','execute_write')
    .addEdge('execute_write','finish')
    .addEdge('finish',END);

  const graph=builder.compile({checkpointer,interruptBefore:['execute_write']});
  return Object.assign(graph,{
    async approve(threadId){
      const config=threadConfig(threadId);
      await graph.updateState(config,{approved:true});
      return graph.invoke(null,config);
    },
    async reject(threadId){
      const config=threadConfig(threadId);
      await graph.updateState(config,{approved:false});
      const result=await graph.invoke(null,config);
      await checkpointer.deleteThread(String(threadId));
      queryResults.delete(String(threadId));
      return result;
    },
    async clear(threadId){
      await checkpointer.deleteThread(String(threadId));
      queryResults.delete(String(threadId));
    },
    async listPending(){return typeof checkpointer.listPending==='function'?checkpointer.listPending():[];},
    setQueryResults(runId,results){queryResults.set(String(runId),Array.isArray(results)?results:[]);},
    getQueryResults(runId){return [...(queryResults.get(String(runId))||[])];},
    configFor:threadConfig,
  });
}
