'use strict';
const {createSupabaseService}=require('./supabase-service.cjs');

const LOCAL_HTTP=['192.0.2.1','localhost','127.0.0.1','[::1]'];
const IDENTITY_SEED=144066263297769815596495629667062367629n;

// 与旧版一致的地址哈希，用于保持同一台学习服务器的工作区标识不变。
function identityHash(origin){
  let hash=IDENTITY_SEED;
  for(const c of origin)hash=BigInt.asUintN(128,(hash^BigInt(c.charCodeAt(0)))*309485009821345068724781371n);
  return 'postgres-'+hash.toString(16).padStart(32,'0');
}

function validatePostgresConfiguration(input){
  try{
    const url=new URL(String(input?.url||'').trim());
    if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||!url.hostname)throw Error();
    let envId='';
    if(url.protocol==='https:'){
      envId=identityHash(url.origin);
      if(input?.envId&&envId!==String(input.envId))throw Error();
    }else if(url.protocol==='http:'){
      const requested=typeof input?.envId==='string'?input.envId:'';
      if(LOCAL_HTTP.includes(url.hostname)){
        const identity=url.origin==='http://192.0.2.1'?'https://192.0.2.1':url.origin;
        envId=/^postgres-[a-f0-9]{32}$/.test(requested)?requested:identityHash(identity);
      }else{
        // 兼容旧版本保存的明文 HTTP 学习服务器：只有原记录中的 envId 正好等于同一主机
        // HTTPS 身份的哈希时才沿用，继续打开原账号工作区，但不接受任意新的明文地址。
        const legacyId=identityHash(`https://${url.host}`);
        if(!requested||requested!==legacyId)throw Error();
        envId=requested;
      }
    }else throw Error();
    if(input?.anonKey!==undefined&&input.anonKey!=='studyflow-public')throw Error();
    return {provider:'postgres',url:url.origin,envId,anonKey:'studyflow-public'};
  }catch{return {error:'请填写学习服务器地址，例如 https://...；旧版本保存的服务器地址会自动沿用'};}
}

function createPostgresService(options={}){
  const service=createSupabaseService({...options,provider:'postgres',configurationValidator:validatePostgresConfiguration});
  for(const name of ['signUp','resume','probeConnection','requestPasswordChangeCode','changePassword','requestDeletionCode','deleteAccount']){
    const run=service[name];service[name]=async(...args)=>{const result=await run(...args);for(const key of ['message','error'])if(typeof result[key]==='string')result[key]=result[key].replace(/Supabase/g,'学习服务器');return result;};
  }
  return service;
}

module.exports={validatePostgresConfiguration,createPostgresService,identityHash};
