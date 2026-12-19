'use strict';
const {createSupabaseService}=require('./supabase-service.cjs');
function validatePostgresConfiguration(input){
 try{
  const url=new URL(String(input?.url||'').trim());
  if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||!url.hostname)throw Error();
  if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['192.0.2.1','localhost','127.0.0.1','[::1]'].includes(url.hostname)))throw Error();
  let hash=144066263297769815596495629667062367629n;
  // Keep the existing personal-server workspace when switching its transport.
  const identity=url.origin==='http://192.0.2.1'?'https://192.0.2.1':url.origin;
  for(const c of identity)hash=BigInt.asUintN(128,(hash^BigInt(c.charCodeAt(0)))*309485009821345068724781371n);
  return {provider:'postgres',url:url.origin,envId:'postgres-'+hash.toString(16).padStart(32,'0'),anonKey:'studyflow-public'};
 }catch{return {error:'请填写学习服务器地址，例如 http://192.0.2.1；其他公网服务器需使用 HTTPS，不要填写数据库账号或密码'};}
}
function createPostgresService(options={}){
 const service=createSupabaseService({...options,provider:'postgres',configurationValidator:validatePostgresConfiguration});
 for(const name of ['signUp','resume','probeConnection','requestPasswordChangeCode','changePassword','requestDeletionCode','deleteAccount']){
  const run=service[name];service[name]=async(...args)=>{const result=await run(...args);for(const key of ['message','error'])if(typeof result[key]==='string')result[key]=result[key].replace(/Supabase/g,'学习服务器');return result;};
 }
 return service;
}
module.exports={validatePostgresConfiguration,createPostgresService};
