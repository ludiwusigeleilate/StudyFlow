import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {PGlite} from '@electric-sql/pglite';
import {normalizeSquareCommand as mobileNormalize} from '../src/mobile/square-contract.mjs';
const {normalizeSquareCommand}=createRequire(import.meta.url)('../electron/square-contract.cjs');
const schemaPath=new URL('../cloud/studyflow_supabase.sql',import.meta.url);
assert(fs.existsSync(schemaPath),'standalone Supabase UUID schema must exist');
const schema=fs.readFileSync(schemaPath,'utf8').replace(/\r\n/g,'\n');
assert(!/CREATE\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|TABLE)\s+auth\./i.test(schema),'never replace Supabase auth objects');
const square=fs.readFileSync(new URL('../cloud/studyflow_square.sql',import.meta.url),'utf8').replace(/\r\n/g,'\n');
assert(schema.includes(square.slice(square.indexOf('DO $schema$'),square.indexOf("NOTIFY pgrst"))),'copied square SQL must retain the existing RPC contract');
const ids=['10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002'];
let serial=1;const key=()=>`20000000-0000-4000-8000-${String(serial++).padStart(12,'0')}`;
const db=new PGlite();
try{
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;
 CREATE TABLE auth.users(id uuid PRIMARY KEY);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid$$;
 CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role'$$;
 GRANT USAGE ON SCHEMA auth TO anon,authenticated;`);
 for(const id of ids)await db.query('INSERT INTO auth.users VALUES ($1)',[id]);
 const authBefore=(await db.query("SELECT oid,prosrc,prorettype FROM pg_proc WHERE pronamespace='auth'::regnamespace ORDER BY oid")).rows;
 await db.exec(schema);await db.exec(schema);
 assert.deepEqual((await db.query("SELECT oid,prosrc,prorettype FROM pg_proc WHERE pronamespace='auth'::regnamespace ORDER BY oid")).rows,authBefore);
 console.log('PASS Supabase: standalone migration runs twice; native auth UUID functions untouched');
 async function asUser(uid,work,role='authenticated'){
  await db.query("SELECT set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:uid,role})]);
  await db.exec(`SET ROLE ${role}`);
  try{return await work();}finally{await db.exec('RESET ROLE');}
 }
 const count=async(table,uid)=>Number((await db.query(`SELECT count(*) AS n FROM public.${table} WHERE user_id=$1`,[uid])).rows[0].n);
 async function insert(uid,payload={revision:0}){return asUser(uid,async()=>(await db.query('INSERT INTO public.studyflow_snapshots(user_id,payload) VALUES ($1,$2) RETURNING updated_at::text',[uid,payload])).rows[0].updated_at);}
 async function cas(uid,revision,payload){return asUser(uid,async()=>(await db.query("UPDATE public.studyflow_snapshots SET payload=$1,updated_at='2000-01-01' WHERE user_id=$2 AND updated_at=$3::timestamptz RETURNING updated_at::text",[payload,uid,revision])).rows);}
 let revision=await insert(ids[0]);await insert(ids[1],{private:'second account'});
 for(const id of ids)await asUser(id,async()=>{
  assert.equal((await db.query('SELECT user_id::text FROM public.studyflow_snapshots')).rows[0].user_id,id);
  assert.equal((await db.query('SELECT user_id::text FROM public.studyflow_snapshot_history')).rows[0].user_id,id);
 });
 await asUser(ids[1],async()=>{
  assert.equal((await db.query('UPDATE public.studyflow_snapshots SET payload=$1 WHERE user_id=$2 RETURNING user_id',[{},ids[0]])).rows.length,0);
  assert.equal((await db.query('DELETE FROM public.studyflow_snapshots WHERE user_id=$1 RETURNING user_id',[ids[0]])).rows.length,0);
  await assert.rejects(db.query('INSERT INTO public.studyflow_snapshots(user_id,payload) VALUES ($1,$2)',[ids[0],{}]),/row-level security/);
  await assert.rejects(db.query('UPDATE public.studyflow_snapshots SET user_id=$1 WHERE user_id=$2',[ids[0],ids[1]]),/row-level security/);
  await assert.rejects(db.query('INSERT INTO public.studyflow_snapshot_history(user_id,payload) VALUES ($1,$2)',[ids[1],{}]),/permission denied/);
 });
 for(const table of ['studyflow_snapshots','studyflow_snapshot_history','studyflow_square_posts','studyflow_square_comments','studyflow_square_likes','studyflow_square_blocks','studyflow_square_reports']){
  await asUser(null,()=>assert.rejects(db.query(`SELECT * FROM public.${table}`),/permission denied/),'anon');
 }
 await asUser(null,()=>assert.rejects(db.query("SELECT public.studyflow_square('feed','{}')"),/permission denied/),'anon');
 await asUser(ids[0],()=>assert.rejects(db.query('SELECT * FROM public.studyflow_square_posts'),/permission denied/));
 console.log('PASS Supabase: two-account snapshot/history RLS, owner spoof rejection, anonymous and square direct access denied');
 const old=revision;revision=(await cas(ids[0],revision,{revision:1}))[0].updated_at;
 assert.notEqual(revision,old,'server timestamps advance even if client supplies an old timestamp');
 assert.equal((await cas(ids[0],old,{revision:'stale'})).length,0);
 assert.equal(await count('studyflow_snapshot_history',ids[0]),2,'stale CAS creates no history');
 await asUser(ids[0],async()=>{
  await db.exec('BEGIN');
  try{await db.query('UPDATE public.studyflow_snapshots SET payload=$1 WHERE user_id=$2',[{revision:'rolled back'},ids[0]]);}
  finally{await db.exec('ROLLBACK');}
 });
 assert.equal(await count('studyflow_snapshot_history',ids[0]),2,'history rolls back atomically with snapshot');
 assert.equal((await db.query('SELECT payload FROM public.studyflow_snapshots WHERE user_id=$1',[ids[0]])).rows[0].payload.revision,1);
 for(let i=2;i<=35;i++)revision=(await cas(ids[0],revision,{revision:i}))[0].updated_at;
 assert.equal(await count('studyflow_snapshot_history',ids[0]),30);
 assert.equal(await count('studyflow_snapshot_history',ids[1]),1);
 const history=(await db.query('SELECT payload FROM public.studyflow_snapshot_history WHERE user_id=$1 ORDER BY id',[ids[0]])).rows;
 assert.deepEqual(history.map(row=>row.payload.revision),Array.from({length:30},(_,i)=>i+6));
 console.log('PASS Supabase: atomic timestamp CAS rejects stale writes; rollback atomicity and latest 30 histories per account');
 async function rpc(uid,action,input={},normalize=normalizeSquareCommand){
  const clean=normalize(action,input);
  // Simulate a modified client after normalization: SQL must still use auth.uid().
  const payload=action==='publish'?{...clean,user_id:ids[1],userId:ids[1]}:clean;
  return asUser(uid,async()=>(await db.query('SELECT public.studyflow_square($1,$2) AS result',[action,payload])).rows[0].result);
 }
 for(const normalize of [normalizeSquareCommand,mobileNormalize]){
  const input={requestId:key(),kind:'progress',body:'测试学习进度',nickname:'调试同学',avatar:'',metrics:{minutes:25},user_id:ids[1],snapshot:{private:true}};
  const post=await rpc(ids[0],'publish',input,normalize);assert(post.ok);
  assert.equal((await rpc(ids[0],'publish',input,normalize)).id,post.id);
  const feed=await rpc(ids[1],'feed',{},normalize);assert.equal(feed.items.find(item=>item.id===post.id).userId,ids[0]);
  assert(!JSON.stringify(feed).includes('private'));
  await rpc(ids[1],'like',{postId:post.id,liked:true},normalize);
  // Avoid the existing per-account comment throttle between desktop/mobile contract checks.
  await db.query("UPDATE public.studyflow_square_comments SET created_at=now()-interval '10 seconds'");
  await rpc(ids[1],'comment',{requestId:key(),postId:post.id,body:'测试加油',nickname:'调试乙',avatar:''},normalize);
  assert.equal((await rpc(ids[0],'comments',{postId:post.id},normalize)).items[0].userId,ids[1]);
  assert.throws(()=>normalize('block',{userId:ids[1],blocked:true}),/不支持/,'current clients no longer expose block commands');
  const legacyInput=(_action,input)=>input;
  await rpc(ids[0],'block',{userId:ids[1],blocked:true},legacyInput);
  assert.equal((await rpc(ids[1],'feed',{},normalize)).items.length,0);
  assert.equal((await rpc(ids[0],'blocked',{},legacyInput)).items[0].userId,ids[1]);
  await rpc(ids[0],'block',{userId:ids[1],blocked:false},legacyInput);
 }
 await db.query("SELECT set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:ids[0],role:'anon'})]);
 await assert.rejects(db.query("SELECT public.studyflow_square('feed','{}')"),/请先登录/);
 console.log('PASS Supabase: desktop/mobile normalized publish, retry, feed, like, comment, mutual block and server identity guard');
 const verify=fs.readFileSync(new URL('../cloud/studyflow_supabase_verify.sql',import.meta.url),'utf8');
 assert(!/\b(?:INSERT|UPDATE|DELETE|ALTER|CREATE|DROP|TRUNCATE|GRANT|REVOKE)\s+(?:INTO\s+|FROM\s+|TABLE\s+|FUNCTION\s+|ROLE\s+|ALL\s+|SELECT\s+)?public\./i.test(verify),'verification must be read-only');
 const checks=await db.exec(verify);
 assert.equal(checks[0].rows.length,7);assert(checks[0].rows.every(row=>row.rls_enabled&&!row.anon_direct_access));
 assert.equal(checks[1].rows.length,8);assert(checks[1].rows.every(row=>row.uuid_and_cascade_ok));
 assert.equal(checks[2].rows.length,3);assert(checks[2].rows.every(row=>row.fixed_search_path&&!row.anon_execute&&!row.public_execute));
 assert.equal(checks[3].rows.length,2);assert(checks[3].rows.every(row=>row.trigger_enabled));
 assert.equal(checks[4].rows.length,5);assert(checks[4].rows.every(row=>row.roles.includes('authenticated')));
 await db.query('DELETE FROM auth.users WHERE id=$1',[ids[0]]);
 for(const table of ['studyflow_snapshots','studyflow_snapshot_history','studyflow_square_posts','studyflow_square_comments','studyflow_square_likes','studyflow_square_blocks','studyflow_square_reports'])assert.equal(await count(table,ids[0]),0);
 assert.equal(await count('studyflow_snapshots',ids[1]),1);
 console.log('PASS Supabase: read-only installation verification; UUID owner foreign keys cascade without touching second account');
}finally{await db.close();}
