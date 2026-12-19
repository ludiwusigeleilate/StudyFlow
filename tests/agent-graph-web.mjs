import assert from 'node:assert/strict';
import { Annotation, END, MemorySaver, START, StateGraph } from '@langchain/langgraph/web';

const State = Annotation.Root({
  approved: Annotation({ reducer: (_current, next) => next, default: () => false }),
  proposal: Annotation({ reducer: (_current, next) => next, default: () => '' }),
  result: Annotation({ reducer: (_current, next) => next, default: () => '' }),
});
const graph = new StateGraph(State)
  .addNode('prepare', async () => ({ proposal: 'safe-change' }))
  .addNode('commit', async (state) => ({ result: state.approved ? state.proposal : 'rejected' }))
  .addEdge(START, 'prepare')
  .addEdge('prepare', 'commit')
  .addEdge('commit', END)
  .compile({ checkpointer: new MemorySaver(), interruptBefore: ['commit'] });
const config = { configurable: { thread_id: 'web-entry-probe' } };
const paused = await graph.invoke({ approved: false }, config);
assert.equal(paused.proposal, 'safe-change');
assert.equal((await graph.getState(config)).next[0], 'commit', 'the first invocation should pause before the write node');
await graph.updateState(config, { approved: true });
const resumed = await graph.invoke(null, config);
assert.equal(resumed.result, 'safe-change', 'the same thread should continue after approval');
console.log('LangGraph web entry and checkpointed approval breakpoint work.');
