'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createAIKeyVault}=require('../electron/ai-key-vault.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studyflow-vault-'));
try{
  const secretFile=path.join(dir,'keys.enc');
  const fakeDPAPI={isEncryptionAvailable:()=>true,
    encryptString:s=>Buffer.from(s.split('').reverse().join(''),'utf8'),
    decryptString:buffer=>buffer.toString('utf8').split('').reverse().join('')};
  const vault=createAIKeyVault({filePath:secretFile,safeStorage:fakeDPAPI,platform:'win32'});
  assert.equal(vault.enabled,true);
  vault.save({deepseek:{apiKey:'example-secret-key'}});
  assert(!fs.readFileSync(secretFile).toString('utf8').includes('example-secret-key'),'file does not contain plaintext key');
  assert.equal(vault.load().deepseek.apiKey,'example-secret-key');
  const otherOS=createAIKeyVault({filePath:secretFile,safeStorage:fakeDPAPI,platform:'linux'});
  assert.equal(otherOS.enabled,false);
  assert.throws(()=>otherOS.save({}),/无法加密保存/,'no fallback to plaintext on unsupported platform');
  console.log('PASS AI VAULT: Windows-only opt-in encrypted persistence, no plaintext fallback');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
