import assert from 'node:assert/strict';
import {requestHomeWidget,widgetSummary} from '../src/mobile/widget.mjs';
const today='2026-11-14';
const old=Array.from({length:90},(_,i)=>({id:i+1,due:'2026-10-01',title:'过期待办'}));
const sample={tasks:[...old,{id:91,title:'英语',due:today,description:'private'},{id:92,due:today,done:true},{id:93,due:today,status:'paused'},{id:94,due:today,status:'skipped'},{id:95,due:'2026-11-13',title:'分段任务',scheduleBlocks:[{date:'2026-11-13'},{date:today},{date:'2026-11-16'}]},{id:96,due:'2026-11-15',title:'明天'}],settings:{}};
const summary=widgetSummary(sample,'guest',today);
assert.deepEqual(summary.pendingTasks.slice(0,2).map(t=>t.id),[91,95]);
assert.equal(summary.pendingTasks.length,60);
assert.equal(summary.pendingCount,92);
assert.equal(summary.examEnabled,false);
assert(!JSON.stringify(summary).includes('private'));
assert.equal(widgetSummary({...sample,tasks:sample.tasks.slice(90)},'guest','2026-11-15').pendingTasks[0].id,96);
const accepted=await requestHomeWidget({pinWidget:async()=>({supported:true,requested:true,installedCount:0})});
assert.equal(accepted.requested,true);
assert.equal(accepted.installedCount,0);
assert.match(accepted.message,/系统.*确认/);
for(const pinWidget of [
 async()=>({supported:false,requested:false}),
 async()=>{throw Error('launcher rejected');},
 async()=>({supported:true,requested:false}),
 async()=>({available:false,supported:true,requested:false})
]){
 const result=await requestHomeWidget({pinWidget});
 assert.equal(result.ok,false);
 assert.match(result.fallback,/长按/);
}
console.log('PASS widget request: accepted, unsupported, rejected and native exception all give guidance');
const {createMobileBridge}=await import('../src/mobile/bridge.mjs');
const bridge=await createMobileBridge({configuration:{provider:'supabase',url:'https://abcdefghijklmnopqrst.supabase.co',anonKey:'sb_publishable_widget_fixture_key_123456'},storage:{get:async()=>null,set:async()=>{},remove:async()=>{},secureGet:async()=>null,secureSet:async()=>{}},fetchImpl:async()=>{throw Error('offline');},effects:{focusNotify:async type=>({ok:true,type})},setTimer:()=>0,clearTimer:()=>{}});
assert.equal((await bridge.focusNotify('break-done')).type,'break-done','mobile focus reminder must reach its native effect');
const opened=[];
bridge.onWidgetAction(input=>opened.push(input.type));
const {workspaceId}=await bridge.workspaceStatus();
bridge.widgetAction({type:'open',workspaceId});
bridge.flushWidgetActions();
bridge.widgetAction({type:'open',workspaceId:'foreign'});
assert.deepEqual(opened,['open']);
bridge.close();
