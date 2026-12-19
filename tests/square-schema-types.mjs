import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const schema=fs.readFileSync(new URL('../cloud/studyflow_square.sql',import.meta.url),'utf8');
for(const [type,ids] of [['bigint',['9223372036854775806','9223372036854775805']],['uuid',['10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002']],['varchar(64)',['user_a','user_b']]]){
 const db=new PGlite();
 try{
  await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE TABLE auth.users(id ${type} PRIMARY KEY);
   CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub'$$;
   CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role'$$;`);
  for(const id of ids)await db.query('INSERT INTO auth.users(id) VALUES ($1)',[id]);
  await db.exec(schema);await db.exec(schema);
  const verification=await db.exec(fs.readFileSync(new URL('../cloud/studyflow_square_verify.sql',import.meta.url),'utf8'));
  assert.equal(verification.at(-1).rows.length,6);assert(verification.at(-1).rows.every(row=>row.type_and_cascade_ok));
  const cols=(await db.query("SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND column_name IN ('user_id','blocked_id') AND table_name LIKE 'studyflow_square_%'")).rows;
  assert.equal(cols.length,6);assert(cols.every(c=>c.data_type===(type==='varchar(64)'?'character varying':type)));
  async function rpc(uid,action,input={}){
   await db.query("SELECT set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:uid,role:'authenticated'})]);
   await db.exec('SET ROLE authenticated');
   try{return (await db.query('SELECT public.studyflow_square($1,$2::jsonb) AS result',[action,JSON.stringify(input)])).rows[0].result;}finally{await db.exec('RESET ROLE');}
  }
  const post=await rpc(ids[0],'publish',{requestId:'20000000-0000-4000-8000-000000000001',kind:'progress',body:'学习进度',nickname:'同学',avatar:'',metrics:{}});
  const feed=await rpc(ids[1],'feed');assert.equal(feed.items[0].userId,ids[0],'UIDs remain lossless JSON strings, including 64-bit bigint');
  await rpc(ids[1],'like',{postId:post.id,liked:true});
  await rpc(ids[1],'comment',{postId:post.id,requestId:'20000000-0000-4000-8000-000000000002',body:'加油',nickname:'同学',avatar:''});
  assert.equal((await rpc(ids[0],'comments',{postId:post.id})).items[0].userId,ids[1]);
  await rpc(ids[0],'block',{userId:ids[1],blocked:true});assert.equal((await rpc(ids[0],'blocked')).items[0].userId,ids[1]);
  await rpc(ids[0],'block',{userId:ids[1],blocked:false});
  await db.query('DELETE FROM auth.users WHERE id=$1',[ids[0]]);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM public.studyflow_square_posts')).rows[0].n,0);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM public.studyflow_square_comments')).rows[0].n,0);
  await db.exec('SET ROLE anon');await assert.rejects(db.query('SELECT * FROM public.studyflow_square_posts'),/permission denied/);await db.exec('RESET ROLE');
  console.log(`PASS square ${type}: repeated migration, native foreign keys, lossless UID, publish/feed/comment/block and account cascade`);
 }finally{await db.close();}
}
