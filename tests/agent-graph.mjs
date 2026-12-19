import assert from 'node:assert/strict';
import { createStudyAgentGraph } from '../src/lib/agent-graph.mjs';

function harness(overrides = {}) {
  const calls = { model: 0, reads: [], commits: 0, contexts: 0 };
  let version = 'v1';
  const graph = createStudyAgentGraph({
    loadContext: async () => { calls.contexts++; return { tasks: ['fresh'] }; },
    askModel: async ({ toolResults = [] }) => {
      calls.model++;
      return { ok: true, answer: JSON.stringify({ reply: '答复', actions: toolResults.length ? [] : [] }) };
    },
    parseAnswer: value => JSON.parse(value),
    runReadTool: async (action, context) => { calls.reads.push(action.tool); return { ok: true, value: context.tasks[0] }; },
    buildProposal: async parsed => ({ ...parsed, preview: true }),
    readCurrentVersion: async () => version,
    commit: async () => { calls.commits++; return { message: '已写入' }; },
    ...overrides,
  });
  return { graph, calls, setVersion: value => { version = value; } };
}

const run = (graph, thread_id, input = {}) => graph.invoke(input, graph.configFor(thread_id));

{
  const { graph } = harness({
    askModel: async ({runId}) => ({ok:true,answer:JSON.stringify({reply:runId,actions:[]})})
  });
  const ids = ['cancelled-turn','next-turn'];
  const replies = await Promise.all(ids.map(runId=>run(graph,runId,{runId,request:runId})));
  assert.deepEqual(replies.map(item=>item.result.reply),ids,'concurrent model calls must receive the originating run ID');
}

{
  const { graph, calls } = harness();
  const result = await run(graph, 'model-route', { request: '把明天的任务挪到周末' });
  assert.equal(result.result.reply, '答复');
  assert.equal(calls.model, 1, 'every natural-language request goes through the model');
}

{
  let turn = 0;
  const { graph, calls } = harness({ askModel: async ({ toolResults }) => {
    calls.model++;
    turn++;
    return { ok: true, answer: turn === 1
      ? JSON.stringify({ reply: '', actions: [{ type: 'query', tool: 'get_tasks', args: {} }] })
      : JSON.stringify({ reply: `查到 ${toolResults.length} 项`, actions: [] }) };
  } });
  const result = await run(graph, 'query-loop', { request: '看我的任务' });
  assert.equal(result.result.reply, '查到 1 项');
  assert.deepEqual(calls.reads, ['get_tasks']);
  assert.equal(calls.contexts, 3, 'each model turn and read tool gets fresh context');
}

{
  const { graph, calls } = harness({ askModel: async () => {
    calls.model++;
    return { ok: true, answer: JSON.stringify({ reply: '', actions: [{ type: 'query', tool: 'get_tasks', args: { index: calls.model } }] }) };
  } });
  const result = await run(graph, 'query-limit', { request: '查询' });
  assert.match(result.error, /查询过多/);
  assert.equal(calls.reads.length, 12);
}

{
  const { graph, calls } = harness({ askModel: async () => ({ ok: true, answer: JSON.stringify({ reply: '改期', actions: [{ type: 'move_tasks', ids: [1], date: '2026-12-01' }] }) }) });
  const paused = await run(graph, 'approval-pause', { request: '改任务', baselineVersion: 'v1' });
  assert.equal(paused.phase, 'awaiting_confirmation');
  assert.equal((await graph.getState({ configurable: { thread_id: 'approval-pause' } })).next[0], 'execute_write');
  assert.equal(calls.commits, 0, 'writes are not committed before confirmation');
}

{
  const { graph, calls } = harness({ askModel: async () => ({ ok: true, answer: JSON.stringify({ reply: '改期', actions: [{ type: 'move_tasks', ids: [1], date: '2026-12-01' }] }) }) });
  await run(graph, 'approval-yes', { request: '改任务', baselineVersion: 'v1' });
  const result = await graph.approve('approval-yes');
  assert.equal(calls.commits, 1);
  assert.equal(result.result.message, '已写入');
}

{
  const { graph, calls } = harness({ askModel: async () => ({ ok: true, answer: JSON.stringify({ reply: '改期', actions: [{ type: 'move_tasks', ids: [1], date: '2026-12-01' }] }) }) });
  await run(graph, 'approval-no', { request: '改任务', baselineVersion: 'v1' });
  await graph.updateState({ configurable: { thread_id: 'approval-no' } }, { approved: false });
  const result = await graph.invoke(null, { configurable: { thread_id: 'approval-no' } });
  assert.equal(calls.commits, 0);
  assert.equal(result.phase, 'cancelled');
}

{
  const { graph, calls, setVersion } = harness({ askModel: async () => ({ ok: true, answer: JSON.stringify({ reply: '改期', actions: [{ type: 'move_tasks', ids: [1], date: '2026-12-01' }] }) }) });
  await run(graph, 'approval-stale', { request: '改任务', baselineVersion: 'v1' });
  setVersion('v2');
  await graph.updateState({ configurable: { thread_id: 'approval-stale' } }, { approved: true });
  const result = await graph.invoke(null, { configurable: { thread_id: 'approval-stale' } });
  assert.match(result.error, /日程已经变化/);
  assert.equal(calls.commits, 0);
}

console.log('PASS AGENT GRAPH: model-first routing, read loop bound, confirmation and stale-write protection');

{
  const { graph, calls } = harness({ askModel: async () => {
    calls.model++;
    return {ok:true,answer:JSON.stringify({reply:'',actions:[{type:'query',tool:'list_tasks',args:{date:'2026-11-11',subject:'数学'}},{type:'query',tool:'list_tasks',args:{subject:'数学',date:'2026-11-11'}}]})};
  } });
  const result=await run(graph,'repeat-query',{runId:'repeat-query',request:'这天的数学任务'});
  assert.match(result.error,/重复/);
  assert.equal(calls.model,2,'a rejected query must stop before another billable model call');
  assert.equal(calls.reads.length,1,'equivalent queries in one response execute once');
}
{
  let turns=0;
  const { graph, calls }=harness({
    askModel:async({feedback})=>{
      turns++;
      if(turns===2)assert.match(feedback,/已占用/);
      return {ok:true,answer:JSON.stringify({reply:'预览',actions:[{type:'move_tasks',ids:[1],date:turns===1?'2026-11-11':'2026-11-12'}]})};
    },
    buildProposal:async parsed=>{if(parsed.actions[0].date==='2026-11-11')throw Error('该日已占用');return parsed;}
  });
  const result=await run(graph,'correct-once',{request:'找可用的一天',runId:'correct-once'});
  assert.equal(result.phase,'awaiting_confirmation');
  assert.equal(result.proposal.actions[0].date,'2026-11-12');
  assert.equal(turns,2);assert.equal(calls.commits,0);
}

{
  const {graph,calls}=harness({
    askModel:async()=>{calls.model++;return {ok:true,answer:JSON.stringify({reply:'',actions:[{type:'tool',tool:'unknown'}]})};},
    buildProposal:async()=>{throw Error('未注册的工具');}
  });
  const result=await run(graph,'bad-tool',{runId:'bad-tool',request:'帮我排一下'});
  assert.equal(calls.model,2);assert.equal(result.phase,'failed');assert.equal(calls.commits,0);
}

{
  const {graph,calls}=harness({askModel:async({feedback})=>{
    calls.model++;
    return {ok:true,answer:feedback?JSON.stringify({reply:'已修正',actions:[]}):'malformed'};
  }});
  const result=await run(graph,'recover',{runId:'recover',request:'复盘'});
  assert.equal(result.result?.reply,'已修正');
  assert.equal(calls.model,2);
}

{
 const {graph,calls}=harness({
   askModel:async()=>{calls.model++;return {ok:true,answer:JSON.stringify({reply:'预览',actions:[{type:'move_tasks',ids:[1]}]})};},
   readCurrentVersion:async()=>'v2'
 });
 const result=await run(graph,'during-run',{runId:'during-run',request:'改期',baselineVersion:'v1'});
 assert.equal(result.phase,'stale');
 assert.equal(calls.model,1);
}
