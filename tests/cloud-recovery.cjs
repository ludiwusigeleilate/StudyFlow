'use strict';
const assert=require('node:assert/strict');
const {createCloudBaseService}=require('../electron/cloudbase-service.cjs');
const envId='studyflow-test-123';
const jwt=`a.${Buffer.from(JSON.stringify({role:'anon',sub:'anon',aud:envId})).toString('base64url')}.s`;
let applied=0;
const service=createCloudBaseService({
  fetchImpl:async()=>{throw new Error('should not use ordinary verification for password recovery');},
  recoveryAuthFactory:config=>{
    assert.equal(config.envId,envId);
    return {resetPasswordForEmail:async email=>{
      assert.equal(email,'student@163.com');
      return {data:{updateUser:async ({nonce,password})=>{
        assert.equal(nonce,'123456');assert.equal(password,'new-password-strong');applied++;
        return {data:{user:{id:'123456789'},session:{access_token:'a',refresh_token:'r',expires_in:3600}}};
      }}};
    }};
  },
});
async function run(){
  service.configure({envId,anonKey:jwt});
  assert.equal((await service.resetPassword({email:'student@163.com'})).ok,false);
  assert.equal((await service.requestRecoveryCode({email:'bad-email'})).ok,false);
  assert.equal((await service.requestRecoveryCode({email:'student@163.com'})).ok,true);
  assert.equal((await service.resetPassword({email:'wrong@163.com',verificationCode:'123456',newPassword:'new-password-strong'})).ok,false);
  assert.equal((await service.resetPassword({email:'student@163.com',verificationCode:'123456',newPassword:'new-password-strong'})).ok,true);
  assert.equal(service.status().user.id,'123456789');
  assert.equal(applied,1);
  assert.equal((await service.resetPassword({email:'student@163.com',verificationCode:'123456',newPassword:'new-password-strong'})).ok,false,'reset nonce is one-use');
  console.log('PASS CLOUD RECOVERY: SDK challenge, email binding, nonce and automatic sign-in');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
