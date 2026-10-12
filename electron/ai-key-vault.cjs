'use strict';
const fs=require('node:fs');

/** Windows DPAPI-backed, per-OS-user optional AI credential vault.
 * Never store a plaintext fallback if OS encryption is not available. */
function createAIKeyVault({filePath,safeStorage,platform=process.platform,fsImpl=fs}){
  const enabled=platform==='win32' && !!safeStorage?.isEncryptionAvailable?.();
  function load(){
    if(!enabled)return {};
    try{
      const encoded=fsImpl.readFileSync(filePath);
      const decrypted=safeStorage.decryptString(encoded);
      const obj=JSON.parse(decrypted);
      return obj&&typeof obj==='object'&&!Array.isArray(obj)?obj:{};
    }catch{return {};}
  }
  function save(content){
    if(!enabled)throw new Error('当前系统无法加密保存 API Key，请关闭“记住密钥”后重试');
    const data=safeStorage.encryptString(JSON.stringify(content));
    const temporary=`${filePath}.tmp`;
    fsImpl.writeFileSync(temporary,data,{mode:0o600});
    fsImpl.renameSync(temporary,filePath);
  }
  return {enabled,load,save};
}
module.exports={createAIKeyVault};
