'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createSecureSessionStore}=require('../electron/secure-session.cjs');
const {readPublicCloudConfig}=require('../electron/public-cloud-config.cjs');
const {createCloudConnectionStore}=require('../electron/cloud-connection-store.cjs');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'studyflow-auth-test-'));
try{
  const file=path.join(directory,'cloud-session.enc');
  const safeStorage={isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=> 'dpapi',
    encryptString:text=>Buffer.from(Buffer.from(text).toString('base64')),
    decryptString:buffer=>Buffer.from(buffer.toString(),'base64').toString()};
  const anonKey=`a.${Buffer.from(JSON.stringify({role:'anon',sub:'anon',aud:'studyflow-123'})).toString('base64url')}.b`;
  const session={provider:'cloudbase',envId:'studyflow-123',url:'https://studyflow-123.api.tcloudbasegateway.com',anonKey,refreshToken:'refresh-secret-123',email:'test@163.com'};
  const store=createSecureSessionStore(file,safeStorage);
  assert.equal(store.enabled,true);
  assert.equal(store.save(session),true);
  assert(!fs.readFileSync(file,'utf8').includes('refresh-secret-123'),'refresh token not present in raw file under OS encryption');
  assert.deepEqual(store.load(),session);
  store.save(null);
  assert.equal(fs.existsSync(file),false,'sign-out removes stored login');
  const unsafe=createSecureSessionStore(file,{...safeStorage,getSelectedStorageBackend:()=> 'basic_text'});
  assert.equal(unsafe.enabled,false,'do not persist when storage backend is plaintext');
  assert.equal(unsafe.save(session),false);

  // 旧版自建 PostgreSQL 学习服务器的登录状态需要连同 userId 一起保存，才能直接打开原账号工作区。
  const postgresSession={provider:'postgres',envId:'postgres-4273ae2b41919405b1c49be8273a482f',url:'http://112.126.94.188',
    anonKey:'studyflow-public',refreshToken:'refresh-secret-postgres',userId:'c859209e-9ac0-4ebb-b1df-46f3c39af79f',email:'user@example.com'};
  assert.equal(store.save(postgresSession),true);
  assert.deepEqual(store.load(),postgresSession,'legacy PostgreSQL session keeps provider and userId');
  store.save(null);

  const legacyConfig=path.join(directory,'cloud-connection.json');
  const legacyPostgres={provider:'postgres',url:'http://112.126.94.188',envId:postgresSession.envId,anonKey:'studyflow-public'};
  fs.writeFileSync(legacyConfig,JSON.stringify(legacyPostgres));
  assert.deepEqual(createCloudConnectionStore(legacyConfig).load(),legacyPostgres,'legacy self-hosted server keeps its existing workspace identity');
  fs.writeFileSync(legacyConfig,JSON.stringify({provider:'postgres',url:'http://203.0.113.5',envId:'postgres-'+'0'.repeat(32),anonKey:'studyflow-public'}));
  assert.throws(()=>createCloudConnectionStore(legacyConfig).load(),/服务器地址/,'unrelated plaintext server is rejected');

  const configFile=path.join(directory,'studyflow-cloud.json');
  fs.writeFileSync(configFile,JSON.stringify({provider:'cloudbase',envId:session.envId,anonKey:session.anonKey}));
  assert.equal(readPublicCloudConfig(configFile).configured,true);
  fs.writeFileSync(configFile,JSON.stringify({provider:'supabase',url:'https://old.supabase.co',anonKey:'sb_publishable_old'}));
  assert.equal(readPublicCloudConfig(configFile).configured,false,'old provider is no longer accepted');
  fs.writeFileSync(configFile,JSON.stringify({provider:'cloudbase',envId:session.envId,anonKey:'sb_secret_incorrect'}));
  assert.equal(readPublicCloudConfig(configFile).configured,false,'publisher cannot accidentally embed a secret key');
  console.log('PASS CLOUD SESSION: Windows encryption, session removal, validated publisher configuration');
}finally{fs.rmSync(directory,{recursive:true,force:true});}
