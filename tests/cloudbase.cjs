'use strict';
const assert=require('node:assert/strict');
const {createCloudBaseService,validateCloudBaseConfiguration}=require('../electron/cloudbase-service.cjs');
const {readPublicCloudConfig}=require('../electron/public-cloud-config.cjs');

const envId='studyflow-test-123';
const jwt=(role,sub='anon',aud=envId)=>`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({role,sub,aud})).toString('base64url')}.signature`;
const config={provider:'cloudbase',envId,anonKey:jwt('anon')};
assert.equal(validateCloudBaseConfiguration(config).error,undefined);
assert(validateCloudBaseConfiguration({...config,envId:'bad.tld/'}).error,'must reject arbitrary host / SSRF');
assert(validateCloudBaseConfiguration({...config,anonKey:jwt('service_role','admin')}).error,'must reject administrator API key');
assert(validateCloudBaseConfiguration({...config,anonKey:jwt('anon','anon','another-environment')}).error,'must reject wrong environment key');
assert(validateCloudBaseConfiguration({...config,anonKey:'sb_publishable_old'}).error,'must reject wrong provider key');

const calls=[];
const snapshot={tasks:[],notes:[],sessions:[],checkins:[]};
const stamp='2026-10-12T02:00:00+00:00';
const userId='112233445566778899';
const respond=(json,status=200)=>({ok:status>=200&&status<300,status,text:async()=>JSON.stringify(json)});
let remote=[{updated_at:stamp,payload:snapshot}];
const fetchImpl=async(url,opts)=>{
  calls.push({url,opts});
  if(url.endsWith('/auth/v1/verification'))return respond({verification_id:'verify-123',expires_in:600,is_user:false});
  if(url.endsWith('/auth/v1/verification/verify'))return respond({verification_token:'verified-token'});
  if(url.endsWith('/auth/v1/signup')||url.endsWith('/auth/v1/signin')||url.endsWith('/auth/v1/token'))
    return respond({access_token:'token-secret',refresh_token:'refresh-token-secret-123',sub:userId,expires_in:3600});
  if(url.endsWith('/auth/v1/user/signout'))return respond({});
  if(url.endsWith('/auth/v1/user/reauthenticate'))return respond({});
  if(url.endsWith('/auth/v1/user/password'))return respond({});
  if(url.includes('/auth/v1/user/me?verify_code=')){
    assert.equal(opts.method,'DELETE');
    remote=[]; // PG ON DELETE CASCADE handles both tables in one transaction.
    return respond({});
  }
  if(url.includes('/v1/rdb/rest/studyflow_snapshot_history')){
    assert.notEqual(opts.method,'DELETE','must not erase history before code verification');
    if(url.includes('select=id,created_at'))return respond([{id:1,created_at:stamp}]);
    if(url.includes('select=payload,created_at'))return respond([{payload:snapshot,created_at:stamp}]);
    throw new Error(`unexpected history URL ${url}`);
  }
  if(url.includes('/v1/rdb/rest/studyflow_snapshots')){
    assert.notEqual(opts.method,'DELETE','must not erase data before code verification');
    if(opts.method==='POST'){
      const body=JSON.parse(opts.body);
      assert.equal(body.user_id,userId);
      if(remote.length)return respond({message:'duplicate key'},409);
      remote=[{payload:body.payload,updated_at:body.updated_at}];
      return respond(remote,201);
    }
    if(opts.method==='PATCH'){
      const body=JSON.parse(opts.body);
      const match=/updated_at=eq\.([^&]+)/.exec(url);
      assert(match,'CAS update must filter on server revision');
      if(!remote.length||decodeURIComponent(match[1])!==remote[0].updated_at)return respond([]);
      remote=[{payload:body.payload,updated_at:body.updated_at}];
      return respond(remote);
    }
    return respond(remote);
  }
  throw new Error(`unexpected URL ${url}`);
};

async function run(){
  const records=[];
  const service=createCloudBaseService({fetchImpl,onSessionChanged:record=>records.push(record)});
  assert.equal((await service.pull()).ok,false,'reject unauthenticated pull');
  assert.equal(service.configure(config).ok,true);
  assert.equal(service.status().provider,'cloudbase');
  assert.equal((await service.signUp({email:'student@163.com',password:'password123',verificationCode:'123456'})).ok,false,'require request-code step');
  assert.equal((await service.sendVerification({email:'student@163.com'})).ok,true);
  assert.equal((await service.signUp({email:'someoneelse@163.com',password:'password123',verificationCode:'123456'})).ok,false,'verification email bound to registration');
  assert.equal((await service.signUp({email:'student@163.com',password:'password123',verificationCode:'123456'})).ok,true);
  assert.equal(service.status().user.id,userId,'numeric CloudBase UID (not uuid)');
  assert.equal(service.status().user.email,'student@163.com');
  assert.equal(calls.find(c=>c.url.endsWith('/auth/v1/signup')).opts.headers.Authorization,undefined,'signup should not send publishable JWT');
  assert.equal(calls.find(c=>c.url.endsWith('/auth/v1/verification')).opts.headers.Authorization,undefined,'verification should not send publishable JWT');
  assert.equal(records.at(-1).provider,'cloudbase');
  assert.equal((await service.changePassword({oldPassword:'password123',newPassword:'new-password123',verificationCode:'123456'})).ok,false,'changing password requires fresh email code');
  assert.equal((await service.requestPasswordChangeCode()).ok,true);
  assert.equal((await service.changePassword({oldPassword:'password123',newPassword:'new-password123',verificationCode:'123456'})).ok,true);
  assert.equal(calls.find(c=>c.url.endsWith('/auth/v1/user/password')).opts.method,'PATCH');
  const first=await service.push(snapshot);
  assert.equal(first.conflict,true,'first push cannot silently overwrite data on server');
  const pull=await service.pull();
  assert.equal(pull.found,true);
  assert.equal(service.acknowledgePull('wrong').ok,false,'cannot claim an unseen revision');
  assert.equal(service.acknowledgePull(pull.updatedAt).ok,true);
  assert.equal((await service.push(snapshot)).ok,true);
  const dataCall=calls.filter(c=>c.url.includes('/v1/rdb/rest/studyflow_snapshots')).at(-1);
  assert.equal(dataCall.opts.headers.Authorization,'Bearer token-secret');
  assert(dataCall.url.includes('updated_at=eq.'),'atomic compare-and-swap update prevents race');
  assert.equal(dataCall.opts.method,'PATCH');
  assert.equal(dataCall.opts.headers.Prefer,'return=representation');
  const concurrent=createCloudBaseService({fetchImpl});
  assert.equal(concurrent.configure(config).ok,true);
  assert.equal((await concurrent.signIn({email:'student@163.com',password:'password123'})).ok,true);
  assert.equal(calls.filter(c=>c.url.endsWith('/auth/v1/signin')).at(-1).opts.headers.Authorization,undefined,'signin should not send publishable JWT');
  const oldRevision=await concurrent.pull();
  assert.equal(concurrent.acknowledgePull(oldRevision.updatedAt).ok,true);
  assert.equal((await service.push(snapshot)).ok,true);
  assert.equal((await concurrent.push(snapshot)).conflict,true,'stale client cannot overwrite concurrent upload');
  const beforeMerge=await concurrent.pull();
  assert.equal(concurrent.acknowledgePull(beforeMerge.updatedAt).ok,true);
  const remoteNote={id:10,title:'错题 A'};
  assert.equal((await service.push({...snapshot,notes:[remoteNote]})).ok,true);
  const merged=await concurrent.sync({snapshot:{...snapshot,tasks:[{id:5,title:'微积分'}]},
    base:{updatedAt:beforeMerge.updatedAt,snapshot:beforeMerge.snapshot}});
  assert.equal(merged.ok,true,'disjoint changes from two clients must merge');
  assert.equal(merged.snapshot.tasks.length,1);
  assert.equal(merged.snapshot.notes.length,1);
  const baseForConflict=await concurrent.pull();
  assert.equal(concurrent.acknowledgePull(baseForConflict.updatedAt).ok,true);
  const resetBase=await service.pull();
  assert.equal(service.acknowledgePull(resetBase.updatedAt).ok,true);
  assert.equal((await service.push({...baseForConflict.snapshot,tasks:[{id:5,title:'离散数学'}]})).ok,true);
  const conflicting=await concurrent.sync({snapshot:{...baseForConflict.snapshot,tasks:[{id:5,title:'线性代数'}]},
    base:{updatedAt:baseForConflict.updatedAt,snapshot:baseForConflict.snapshot}});
  assert.equal(conflicting.conflict,true);
  assert.equal(conflicting.conflicts[0].key,'tasks:5:title');
  assert.equal((await service.signOut()).ok,true);
  assert.equal(records.at(-1),null,'clear encrypted session on logout');
  assert.equal((await service.push(snapshot)).ok,false);
  assert.equal((await service.resume('refresh-token-secret-123','student@163.com')).ok,true);
  assert.equal(service.status().user.email,'student@163.com','remember account email after restart');
  assert.equal((await service.listHistory()).items[0].id,1);
  assert.equal((await service.readHistory(1)).ok,true);
  assert.equal((await service.readHistory('../etc')).ok,false);
  assert.equal((await service.requestDeletionCode()).ok,true);
  assert.equal((await service.deleteAccount({verificationCode:'not-code'})).ok,false);
  assert.equal((await service.deleteAccount({verificationCode:'123456'})).ok,true);
  assert.equal(service.status().user,null,'deleted account is signed out locally');
  assert.equal(remote.length,0,'cloud snapshot removed on deletion');
  const locked=createCloudBaseService({fetchImpl});
  assert.equal(locked.configure(config,{publicProject:true}).ok,true);
  assert.equal(locked.configure({...config,envId:'another-cloudbase-env'}).ok,false,
    'published CloudBase project cannot be switched by renderer');
  const sampleRead=readPublicCloudConfig('unused.json',{readFileSync:()=>JSON.stringify(config)});
  assert.equal(sampleRead.configured,true,'publisher config accepts CloudBase public credentials');
  console.log('PASS CLOUDBASE: PG auth, email verification, session, RLS scope, conflict and locked config');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
