import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {PGlite} from '@electric-sql/pglite';
import {publicShare,squareDay} from '../src/lib/square.mjs';
import {normalizeSquareCommand as mobileNormalize} from '../src/mobile/square-contract.mjs';
import {createCloudBaseService as mobileService} from '../src/mobile/cloudbase-service.mjs';
const require=createRequire(import.meta.url);
const {normalizeSquareCommand}=require('../electron/square-contract.cjs');
const {createCloudBaseService}=require('../electron/cloudbase-service.cjs');
let serial=1;const key=()=>`00000000-0000-4000-8000-${String(serial++).padStart(12,'0')}`;
const sample={profile:{nickname:'测试',avatar:'private-avatar'},tasks:[{title:'私人任务',description:'私人说明',due:'2026-10-15',done:true}],notes:[{content:'私人笔记'}],sessions:[{date:'2026-10-15',minutes:30}],cloudConfig:{secret:'private'},email:'private@example.org'};
const share=publicShare(sample,{kind:'progress',body:'认真复习',nickname:'公开昵称',requestId:key()},'2026-10-15');
assert.deepEqual(share.metrics,{});assert.equal(share.avatar,'');assert(!JSON.stringify(share).includes('private'));assert(!JSON.stringify(share).includes('私人'));
assert.deepEqual(publicShare(sample,{...share,shareMinutes:true,shareCompleted:true},'2026-10-15').metrics,{minutes:30,completed:1});
assert.equal(squareDay(new Date('2026-10-14T16:00:00Z')),'2026-10-15');
for(const fn of [normalizeSquareCommand,mobileNormalize]){
 assert.deepEqual(fn('blocked',{snapshot:sample}),{});
 assert.deepEqual(fn('block',{confirmed:true,userId:'peer_1',blocked:true,snapshot:sample}),{userId:'peer_1',blocked:true});
 assert.throws(()=>fn('block',{confirmed:true,userId:'peer_1',blocked:'false'}));
 assert.throws(()=>fn('block',{confirmed:true,userId:'',blocked:true}));
 assert.deepEqual(fn('publish',{...share,user_id:'spoof',email:'secret',snapshot:sample}),share);
 assert.throws(()=>fn('publish',{...share,metrics:{minutes:-1}}));assert.throws(()=>fn('publish',{...share,avatar:'https://tracking.example/avatar'}));
 assert.throws(()=>fn('like',{postId:'1',liked:'false'}));assert.throws(()=>fn('delete',{id:'0'}));assert.throws(()=>fn('admin',{}));
}
for(const factory of [createCloudBaseService,mobileService]){
 let sent=0,last;const anon=`eyJhbGciOiJub25lIn0.${Buffer.from(JSON.stringify({role:'anon',sub:'anon'})).toString('base64url')}.public`;
 const service=factory({fetchImpl:async(url,options)=>{const body=JSON.parse(options.body||'{}');if(url.endsWith('/auth/v1/signin'))return {ok:true,status:200,text:async()=>JSON.stringify({access_token:'fixture-access',refresh_token:'fixture-refresh',sub:body.username.startsWith('a')?'user_a':'user_b',expires_in:7200})};sent++;last=body;return {ok:true,status:200,text:async()=>JSON.stringify({ok:true,items:[]})};}});
 assert(service.configure({envId:'fixture-env',anonKey:anon}).ok);
 assert(!(await service.square({action:'feed',expectedUserId:'user_a'})).ok);assert.equal(sent,0);
 await service.signIn({email:'a@example.org',password:'fixture-password'});
 assert((await service.square({action:'publish',expectedUserId:'user_a',input:{...share,email:'secret',snapshot:sample}})).ok);
 assert.deepEqual(last,{p_action:'publish',p_input:share});
 await service.signIn({email:'b@example.org',password:'fixture-password'});
 assert(!(await service.square({action:'publish',expectedUserId:'user_a',input:share})).ok);assert.equal(sent,1,'old account cannot publish into new account');
}
const db=new PGlite();
try{
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
 CREATE TABLE auth.users(id varchar(64) PRIMARY KEY);
 INSERT INTO auth.users VALUES ('user_a'),('user_b'),('user_c'),('user_d');
 CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub'$$;
 CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role'$$;
 GRANT USAGE ON SCHEMA auth TO authenticated,anon;`);
 const schema=fs.readFileSync(new URL('../cloud/studyflow_square.sql',import.meta.url),'utf8');await db.exec(schema);await db.exec(schema);
 async function claims(uid,role='authenticated'){await db.query("SELECT set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:uid,role})]);}
 async function rpc(uid,action,input={},role='authenticated'){
  await claims(uid,role);await db.exec('SET ROLE authenticated');
  try{return (await db.query('SELECT public.studyflow_square($1,$2::jsonb) AS result',[action,JSON.stringify(input)])).rows[0].result;}finally{await db.exec('RESET ROLE');}
 }
 const pub=(body,kind='progress',requestId=key())=>({body,kind,requestId,nickname:'公开同学',avatar:'',metrics:{minutes:30}});
 // The function also rejects anon when invoked as owner, simulating CloudBase RPC routing.
 await claims('anon','anon');await assert.rejects(db.query("SELECT public.studyflow_square('feed','{}')"),/请先登录/);
 await claims(null);await assert.rejects(db.query("SELECT public.studyflow_square('feed','{}')"),/请先登录/);
 await assert.rejects(rpc('deleted_user','feed'),/请先登录/);
 await claims('user_a');await db.exec('SET ROLE authenticated');await assert.rejects(db.query('SELECT * FROM public.studyflow_square_posts'),/permission denied/);await db.exec('RESET ROLE');
 const firstInput=pub('<script>文本而不是 HTML</script>');const first=await rpc('user_a','publish',firstInput);assert(first.ok);
 assert.equal((await rpc('user_a','publish',firstInput)).id,first.id,'network retry is idempotent');
 await assert.rejects(rpc('user_a','publish',{...firstInput,body:'响应丢失后改成了另一条内容'}),/这次发布已成功/);
 await assert.rejects(rpc('user_a','publish',{...pub('bad'),metrics:{email:'private'}}),/分享数据字段/);
 const checkin=await rpc('user_a','publish',pub('今日打卡','checkin'));assert(checkin.ok);
 assert((await rpc('user_a','publish',pub('重复打卡','checkin'))).alreadyChecked);
 const own=await rpc('user_a','feed');assert.equal(own.totalDays,1);assert.equal(own.streak,1);assert(own.checked);assert.equal(own.items.length,2);
 await rpc('user_b','like',{postId:first.id,liked:true});assert.equal((await rpc('user_b','like',{postId:first.id,liked:true})).likes,1);assert.equal((await rpc('user_b','like',{postId:first.id,liked:false})).likes,0);
 await assert.rejects(rpc('user_b','delete',{target:'post',id:first.id}),/只能删除自己/);
 const commentInput={...pub('一起加油'),postId:first.id};const comment=await rpc('user_b','comment',commentInput);assert.equal((await rpc('user_b','comment',commentInput)).id,comment.id);
 await rpc('user_c','report',{target:'comment',id:comment.id,reason:'其他'});assert.equal((await rpc('user_c','comments',{postId:first.id})).items.length,0);assert.equal((await rpc('user_a','comments',{postId:first.id})).items.length,1);
 await rpc('user_a','block',{userId:'user_b',blocked:true});assert.equal((await rpc('user_b','feed')).items.length,0);assert.equal((await rpc('user_a','comments',{postId:first.id})).items.length,0);await assert.rejects(rpc('user_b','like',{postId:first.id,liked:true}),/不可访问/);
 await rpc('user_a','block',{userId:'user_b',blocked:false});assert.equal((await rpc('user_b','feed')).items.length,2);
 await rpc('user_c','report',{target:'post',id:first.id,reason:'其他'});assert(!(await rpc('user_c','feed')).items.some(p=>p.id===first.id));assert((await rpc('user_b','feed')).items.some(p=>p.id===first.id));
 await db.query("UPDATE public.studyflow_square_posts SET status='hidden' WHERE id=$1",[first.id]);assert(!(await rpc('user_b','feed')).items.some(p=>p.id===first.id));assert((await rpc('user_a','feed',{filter:'mine'})).items.some(p=>p.id===first.id));
 await rpc('user_a','delete',{target:'post',id:checkin.id});assert((await rpc('user_a','feed')).checked,'deleting a public card retains the daily ledger');assert((await rpc('user_a','publish',pub('不能补发','checkin'))).alreadyChecked);
 await assert.rejects(rpc('user_a','publish',pub('超出每分钟限制')),/发布较频繁/);
 for(let i=0;i<25;i++)await db.query("INSERT INTO public.studyflow_square_posts(user_id,request_id,kind,body,nickname) VALUES ('user_d',$1,'progress',$2,'分页同学')",[key(),`分页 ${i}`]);
 const page=await rpc('user_b','feed');assert.equal(page.items.length,20);assert(page.hasMore);
 const older=await rpc('user_b','feed',{before:page.next});assert(older.items.every(p=>!page.items.some(q=>q.id===p.id)));assert(older.items.length>0);
 // Account deletion cascades all community rows without touching other accounts.
 await db.query("DELETE FROM auth.users WHERE id='user_a'");assert.equal((await db.query("SELECT count(*)::int n FROM public.studyflow_square_posts WHERE user_id='user_a'")).rows[0].n,0);assert.equal((await db.query('SELECT count(*)::int n FROM public.studyflow_square_comments')).rows[0].n,0);
 console.log('PASS square: PostgreSQL migration twice, RPC role/UID guard, direct-table denial, ownership, idempotency, daily check-in, encouragement, comments, report isolation, mutual blocks, moderation, pagination, rate limits, account cascade; desktop/mobile public payload and identity guards');
}finally{await db.close();}
