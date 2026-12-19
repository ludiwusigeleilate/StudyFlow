'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const config={provider:'supabase',url:'https://abcdefghijklmnopqrst.supabase.co',anonKey:'sb_publishable_recovery_fixture_key_123456789'};
const project=new URL(config.url).hostname.split('.')[0],hash='a'.repeat(64);
const link=`studyflow://auth/recovery?project=${project}&token_hash=${hash}`;
const email='reset@example.org',id='12345678-1234-1234-1234-123456789012';
const session={access_token:'fixture.access.token',refresh_token:'fixture-refresh',user:{id,email}};
const response=(data,status=200)=>({ok:status>=200&&status<300,status,text:async()=>JSON.stringify(data)});
async function contract(create,label){
 const calls=[],saved=[];let failUpdate=false,expired=false,gate=null;
 const service=create({onSessionChanged:r=>saved.push(r),fetchImpl:async(url,options)=>{
  calls.push({url,options});
  if(url.endsWith('/recover')){assert.deepEqual(JSON.parse(options.body),{email});return response({});}
  if(url.endsWith('/verify')){
   assert.deepEqual(JSON.parse(options.body),{type:'recovery',token_hash:hash});
   if(gate)return gate.promise;
   return expired?response({error_code:'otp_expired'},403):response(session);
  }
  if(url.endsWith('/user')){
   assert.equal(options.method,'PUT');assert.equal(options.headers.Authorization,'Bearer '+session.access_token);
   assert.deepEqual(JSON.parse(options.body),{password:'new-password-123'});
   return failUpdate?response({code:'weak_password'},422):response(session.user);
  }
  if(url.endsWith('/signup'))return response(session);
  if(url.endsWith('/logout'))return response({});
  throw Error('Unexpected fixture request');
 }});
 service.configure(config);
 assert((await service.signUp({email,password:'old-password-123'})).ok);
 assert.equal(service.status().user.id,id,'no-confirmation signup immediately logs in');
 await service.signOut();saved.length=0;calls.length=0;
 assert((await service.requestRecoveryCode({email})).ok);assert.equal(service.status().user,null);
 assert.equal((await service.requestRecoveryCode({email:'bad'})).ok,false);
 for(const bad of [link.replace('studyflow:','https:'),link.replace(project,'wrong'),link+'&token_hash='+hash,link.replace('/recovery','/other'),link.replace(hash,'short'),link+'#access_token=secret'])assert.equal(service.acceptRecoveryLink({url:bad}).ok,false,bad);
 assert.equal(service.status().recoveryPending,false);
 assert(service.acceptRecoveryLink({url:link}).ok);assert(service.status().recoveryPending);
 assert.equal(calls.length,1,'opening email link does not call the server or sign in');
 assert(!JSON.stringify(service.status()).includes(hash),'status does not disclose recovery token');
 assert.equal((await service.resetPassword({newPassword:'short'})).ok,false);
 failUpdate=true;assert.equal((await service.resetPassword({newPassword:'new-password-123'})).ok,false);
 assert.equal(service.status().user,null);assert.equal(saved.length,0,'failed password update must not persist temporary recovery session');
 failUpdate=false;assert((await service.resetPassword({newPassword:'new-password-123'})).signedIn);
 assert.equal(calls.filter(c=>c.url.endsWith('/verify')).length,1,'retry uses the same temporary session after one-time link is consumed');
 assert.equal(service.status().user.id,id);assert.equal(service.status().recoveryPending,false);
 assert.equal((await service.resetPassword({newPassword:'new-password-123'})).ok,false,'recovery state consumed after success');
 service.acceptRecoveryLink({url:link});assert(service.acceptRecoveryLink({cancel:true}).ok);assert.equal(service.status().recoveryPending,false);
 await service.signOut();service.acceptRecoveryLink({url:link});expired=true;
 assert.equal((await service.resetPassword({newPassword:'new-password-123'})).ok,false);assert.equal(service.status().user,null);expired=false;
 let resolve;gate={promise:new Promise(r=>{resolve=r;})};service.acceptRecoveryLink({url:link});
 const pending=service.resetPassword({newPassword:'new-password-123'});await service.signOut();resolve(response(session));
 assert.equal((await pending).ok,false);assert.equal(service.status().user,null);assert.equal(service.status().recoveryPending,false);
 console.log(`PASS ${label}: instant signup, recovery mail/link, project binding, reset retry and stale isolation`);
}
(async()=>{await contract(require('../electron/supabase-service.cjs').createSupabaseService,'desktop');await contract((await import(pathToFileURL(path.resolve(__dirname,'../src/mobile/supabase-service.mjs')))).createSupabaseService,'mobile');})().catch(e=>{console.error(e);process.exitCode=1;});
