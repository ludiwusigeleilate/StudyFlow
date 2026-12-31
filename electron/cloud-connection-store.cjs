'use strict';
const fs=require('node:fs');
const {validateCloudConfiguration}=require('./cloud-service.cjs');
// Only validated client-public connection fields belong in this file.
function createCloudConnectionStore(file,fsImpl=fs){
 return {
  load(){
   let raw;try{raw=fsImpl.readFileSync(file,'utf8');}catch(error){if(error.code==='ENOENT')return null;throw error;}
   const checked=validateCloudConfiguration(JSON.parse(raw));if(checked.error)throw Error(checked.error);return checked;
  },
  save(input){
   if(input==null){try{fsImpl.unlinkSync(file);}catch(error){if(error.code!=='ENOENT')throw error;}return;}
   const checked=validateCloudConfiguration(input);if(checked.error)throw Error(checked.error);
   const temporary=file+'.tmp';fsImpl.writeFileSync(temporary,JSON.stringify(checked,null,2),{mode:0o600});fsImpl.renameSync(temporary,file);
  }
 };
}
module.exports={createCloudConnectionStore};
