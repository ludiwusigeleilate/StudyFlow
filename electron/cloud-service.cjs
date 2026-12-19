'use strict';
const {createCloudBaseService,validateCloudBaseConfiguration}=require('./cloudbase-service.cjs');
const {createSupabaseService,validateSupabaseConfiguration}=require('./supabase-service.cjs');
const {createPostgresService,validatePostgresConfiguration}=require('./postgres-service.cjs');

function validateCloudConfiguration(input){
 if(input?.provider==='postgres')return validatePostgresConfiguration(input);
 if(input?.provider==='supabase')return validateSupabaseConfiguration(input);
 if(input?.provider==='cloudbase')return validateCloudBaseConfiguration(input);
 return {error:'请选择自建 PostgreSQL、CloudBase 或 Supabase 云端连接'};
}
function createCloudService(options={}){
 let active=null,configuration=null;
 function instantiate(provider){
  let instance;
  const factory=provider==='postgres'?createPostgresService:provider==='supabase'?createSupabaseService:createCloudBaseService;
  instance=factory({...options,onSessionChanged:record=>{if(instance===active)options.onSessionChanged?.(record);}});
  return instance;
 }
 active=instantiate('cloudbase');
 const service={
  configure(input,settings={}){
   const checked=validateCloudConfiguration(input);if(checked.error)return {ok:false,error:checked.error};
   if(active.matchesConfiguration(checked))return {ok:true,configured:true,managed:active.status().managed,changed:false};
   if(checked.provider==='cloudbase'&&active.status().provider==='cloudbase'&&active.status().managed&&!settings.publicProject)
    return {ok:false,error:'此版本的 CloudBase 项目由软件发布者统一配置；可选择 Supabase 调试连接'};
   const next=instantiate(checked.provider),result=next.configure(checked,settings);
   if(!result.ok)return result;
   const previous=active,wasConfigured=!!configuration;active=next;configuration=checked;
   // Invalidate the former adapter before old refresh/sync responses can apply.
   void previous.signOut().catch(()=>{});if(wasConfigured)options.onSessionChanged?.(null);
   return {...result,changed:true};
  },
  status(){return {...active.status(),connection:configuration?{provider:configuration.provider,envId:configuration.envId,url:configuration.url}:null};},
  probeConnection(){return active.probeConnection?active.probeConnection():Promise.resolve({ok:false,error:'请选择 Supabase 调试连接后检查连接'});}
 };
 for(const method of ['matchesConfiguration','signIn','signUp','sendVerification','restoreOffline','resume','signOut','requestPasswordChangeCode','changePassword','requestRecoveryCode','acceptRecoveryLink','resetPassword','requestDeletionCode','deleteAccount','pull','acknowledgePull','push','sync','listHistory','readHistory','square'])
  service[method]=(...args)=>typeof active[method]==='function'?active[method](...args):{ok:false,error:'当前云连接不支持此重置链接'};
 return service;
}
module.exports={createCloudService,validateCloudConfiguration};
