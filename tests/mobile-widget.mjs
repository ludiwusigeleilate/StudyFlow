import assert from 'node:assert/strict';
import {requestHomeWidget} from '../src/mobile/widget.mjs';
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
