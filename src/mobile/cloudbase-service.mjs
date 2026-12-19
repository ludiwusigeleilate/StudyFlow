import {normalizeSquareCommand} from './square-contract.mjs';
// Mobile adapter derived from the desktop service; contracts are regression tested.
import {mergeStudySnapshots,contentOf} from './sync-merge.mjs';

// Tencent CloudBase PostgreSQL adapter. Only its public `anon` Publishable Key
// may be distributed with StudyFlow. Every data call uses an authenticated
// user's token and the PostgreSQL table must have RLS enabled.
function validateCloudBaseConfiguration(input) {
  const envId=String(input?.envId||'').trim();
  if(!/^[a-z0-9][a-z0-9-]{2,62}$/i.test(envId)||envId.endsWith('-')) {
    return {error:'请输入腾讯云 CloudBase 的环境 ID（Env ID）'};
  }
  const anonKey=String(input?.anonKey||'').trim();
  if(anonKey.length<30||anonKey.length>5000||/\s/.test(anonKey)||anonKey.split('.').length!==3){
    return {error:'请填写 CloudBase PG 的客户端 Publishable Key（JWT 格式），不能填写 API Key / SecretKey'};
  }
  try {
    const claims=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(anonKey.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))));
    if(claims.role!=='anon'||claims.sub!=='anon'||claims.is_system_admin===true ||
       (claims.aud && claims.aud!==envId && (!Array.isArray(claims.aud)||!claims.aud.includes(envId)))) {
      return {error:'仅允许属于本环境、role=anon 的 Publishable Key，禁止使用管理员 API Key'};
    }
  } catch {return {error:'CloudBase Publishable Key 格式不正确'};}
  return {provider:'cloudbase',envId,anonKey,url:`https://${envId}.api.tcloudbasegateway.com`};
}

function createCloudBaseService({fetchImpl=globalThis.fetch,onSessionChanged=()=>{},recoveryAuthFactory}={}){
  let configuration=null;
  let managed=false;
  let session=null;
  let verification=null;
  let passwordVerificationExpiresAt=0;
  let deletionVerificationExpiresAt=0;
  let recovery=null;
  let refreshing=null;
  let sessionEpoch=0;
  let lastObservedRemoteAt=null;
  let lastFetchedRemoteAt=null;
  function applySession(result,email='',{refreshed=false}={}){
    const userId=String(result?.sub||result?.user?.id||'');
    if(!result?.access_token||!result?.refresh_token||!/^[a-zA-Z0-9_-]{3,64}$/.test(userId))throw new Error('CloudBase 登录会话不完整');
    if(!refreshed)sessionEpoch++;
    if(session?.userId!==userId){lastObservedRemoteAt=null;lastFetchedRemoteAt=null;}
    const seconds=Number(result.expires_in);
    session={access_token:result.access_token,refresh_token:result.refresh_token,userId,
      email:email||session?.email||'',expiresAt:Date.now()+(seconds>0?seconds:7200)*1000};
    try{onSessionChanged({provider:'cloudbase',envId:configuration.envId,url:configuration.url,
      anonKey:configuration.anonKey,refreshToken:session.refresh_token,email:session.email,userId:session.userId});}catch{}
  }
  function status(){return {provider:'cloudbase',envId:configuration?.envId||'',configured:!!configuration,managed,
    user:session?{id:session.userId,email:session.email}:null,offlineSession:!!session&&!session.access_token,
    requiresLogin:session?.requiresLogin===true,lastRemoteUpdate:lastObservedRemoteAt};}
  function loginError(){return Object.assign(new Error('云端登录状态已失效，请重新登录；本机学习记录仍保留'),{requiresLogin:true});}
  function failure(error){return {ok:false,error:error.message,...(error.requiresLogin?{requiresLogin:true}:{}),...(error.setupRequired?{setupRequired:true}:{})};}
  function checkSession(epoch){if(epoch!==sessionEpoch)throw Error('账号已切换，请重新打开后再试');}
  function matchesConfiguration(input){return !!configuration&&(input.provider==='cloudbase')&&
    configuration.envId===input.envId&&configuration.anonKey===input.anonKey;}
  function configure(input,{publicProject=false}={}){
    if(managed&&!publicProject)return {ok:false,error:'此版本的云项目由软件发布者统一配置'};
    const checked=validateCloudBaseConfiguration(input);
    if(checked.error)return {ok:false,error:checked.error};
    if(configuration?.envId===checked.envId&&configuration.anonKey===checked.anonKey)return {ok:true,configured:true,managed,changed:false};
    sessionEpoch++;configuration=checked;managed=!!publicProject;session=null;verification=null;recovery=null;
    lastObservedRemoteAt=null;lastFetchedRemoteAt=null;
    return {ok:true,configured:true,managed,changed:true};
  }
  async function request(path,{method='GET',body,authenticated=false,prefer,retry=true,expectedUserId,epoch=sessionEpoch,accessToken}={}){
    if(!configuration)throw new Error('请先配置腾讯云 CloudBase PG 环境');
    if(authenticated){
      checkSession(epoch);
      if(expectedUserId&&session?.userId!==expectedUserId)throw Error('账号已切换，请重新打开学习广场');
      await ensureAccess();
      checkSession(epoch);
      if(expectedUserId&&session?.userId!==expectedUserId)throw Error('账号已切换，请重新打开学习广场');
    }
    const sentToken=authenticated?session.access_token:accessToken;
    const stage=path==='/auth/v1/signin'?'登录':path==='/auth/v1/token'?'恢复登录':
      path.startsWith('/auth/v1/verification')||path==='/auth/v1/signup'?'注册验证':
      path.includes('/rpc/studyflow_square')?'学习广场':path.startsWith('/auth/v1/')?'账号操作':'云端同步';
    let response,raw,signal;
    try{
      signal=AbortSignal.timeout(25000);
      response=await fetchImpl(`${configuration.url}${path}`,{method,headers:{
        'Content-Type':'application/json',
        ...(sentToken?{Authorization:`Bearer ${sentToken}`}:(path.startsWith('/auth/v1/')?{}:{Authorization:`Bearer ${configuration.anonKey}`})),
        ...(prefer?{Prefer:prefer}:{})},
        ...(body===undefined?{}:{body:JSON.stringify(body)}),signal});
      raw=await response.text();
    }catch(error){
      if(signal?.reason?.name==='TimeoutError'||error?.name==='TimeoutError'||error?.code==='SocketTimeoutException')
        throw new Error(`CloudBase 连接超时（${stage}），请检查网络及环境状态`);
      throw new Error(`无法连接腾讯云 CloudBase（${stage}），请检查网络、环境 ID 和系统代理`);
    }
    if(authenticated)checkSession(epoch);
    let data=null;
    try{data=raw?JSON.parse(raw):null;}catch{data=null;}
    if(response.status===401&&authenticated&&retry){
      // Another request may already have replaced the token used by this response.
      if(session.access_token===sentToken)await refreshOnce();
      return request(path,{method,body,authenticated,prefer,retry:false,expectedUserId,epoch});
    }
    if(!response.ok){
      const description=String(data?.error_description||data?.message||'').slice(0,160);
      if(path==='/auth/v1/token'&&(response.status===401||/invalid[_ ]grant|invalid[_ ]refresh[_ ]token|refresh[_ ]token.*(?:invalid|expired|revoked|refreshed)/i.test(raw)))throw loginError();
      if(response.status===401){
        if(authenticated){
          if(session.access_token!==sentToken)throw new Error('云端会话已更新，请重试');
          session.access_token=null;session.requiresLogin=true;throw loginError();
        }
        throw new Error('账号或密码不正确，请确认已注册且开启账号密码登录');
      }
      if(path==='/v1/rdb/rest/rpc/studyflow_square'&&(response.status===404||/^(PGRST202|42P01|42883)$/.test(String(data?.code||''))))
        throw Object.assign(new Error('学习广场尚未开通，请等待发布者完成云端升级'),{setupRequired:true});
      if(response.status===403)throw new Error('没有权限访问云端数据，请检查 PostgreSQL 的 GRANT 和 RLS 设置');
      if(response.status===404)throw new Error('找不到 CloudBase 接口或数据表，请确认 PG 模式及建表步骤');
      if(response.status===429){
        if(data?.code==='RESOURCE_EXHAUSTED'||data?.error==='resource_exhausted')
          throw new Error(`CloudBase 环境资源或请求限流（${stage}），请发布者检查环境配额及认证用量后重试`);
        throw new Error('请求过于频繁，请稍候再试');
      }
      if(/captcha_required/i.test(raw))throw new Error('CloudBase 要求额外图片验证；请稍后重试或在云端控制台确认安全策略');
      throw new Error(`CloudBase 请求失败（HTTP ${response.status}）${description?`：${description}`:''}`);
    }
    return data;
  }
  async function refreshSession(token,email,epoch){
    if(!token)throw new Error('没有可恢复的登录状态');
    const expectedId=session?.userId;
    let result;
    try{result=await request('/auth/v1/token',{method:'POST',body:{grant_type:'refresh_token',refresh_token:token}});}
    catch(error){
      checkSession(epoch);
      if(error.requiresLogin&&session){session.access_token=null;session.requiresLogin=true;}
      throw error;
    }
    checkSession(epoch);
    if(expectedId&&String(result?.sub||result?.user?.id||'')!==expectedId)throw new Error('刷新会话的账号身份不一致，请重新登录');
    applySession(result,email||session?.email||'',{refreshed:true});
    return status();
  }
  function refreshOnce(token=session?.refresh_token,email=''){
    if(session?.requiresLogin)return Promise.reject(loginError());
    if(refreshing?.epoch===sessionEpoch&&refreshing.token===token)return refreshing.promise;
    const pending={epoch:sessionEpoch,token};
    pending.promise=refreshSession(token,email,pending.epoch).finally(()=>{if(refreshing===pending)refreshing=null;});
    refreshing=pending;return pending.promise;
  }
  async function ensureAccess(){
    if(!session?.refresh_token)throw new Error('请先登录 CloudBase 账号');
    if(session.requiresLogin)throw loginError();
    if(session.access_token&&session.expiresAt>Date.now()+60000)return;
    await refreshOnce();
  }
  async function sendVerification({email}={}){
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email||''))||String(email).length>250)return {ok:false,error:'请输入有效邮箱'};
    try{
      const result=await request('/auth/v1/verification',{method:'POST',body:{email,target:'ANY'}});
      if(!result?.verification_id)throw new Error('云端未返回验证码编号，请检查邮件身份源设置');
      verification={email,id:result.verification_id,expiresAt:Date.now()+Math.min(Number(result.expires_in)||600,600)*1000,
        exists:result.is_user===true};
      return {ok:true,message:'验证码已发送，10 分钟内有效。请查看邮箱或垃圾邮件。',exists:verification.exists};
    }catch(error){return failure(error);}
  }
  async function signUp({email,password,verificationCode}={}){
    if(!verification||verification.email!==email||verification.expiresAt<Date.now())return {ok:false,error:'请先发送新的邮箱验证码'};
    if(!/^[0-9]{6}$/.test(String(verificationCode||'')))return {ok:false,error:'请输入邮件里的 6 位验证码'};
    if(String(password||'').length<6||String(password).length>200)return {ok:false,error:'密码至少 6 位，最多 200 位'};
    if(verification.exists)return {ok:false,error:'该邮箱已注册，请切换为登录'};
    try{
      const verified=await request('/auth/v1/verification/verify',{method:'POST',body:{verification_id:verification.id,verification_code:verificationCode}});
      if(!verified?.verification_token)throw new Error('邮箱验证码校验未成功');
      const result=await request('/auth/v1/signup',{method:'POST',body:{email,password,verification_token:verified.verification_token}});
      applySession(result,email);
      verification=null;
      return {ok:true,user:status().user,message:'注册成功，已登录 CloudBase'};
    }catch(error){return failure(error);}
  }
  async function signIn({email,password}={}){
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email||''))||String(email).length>250||String(password||'').length<6)return {ok:false,error:'请输入邮箱和至少 6 位密码'};
    try{
      const result=await request('/auth/v1/signin',{method:'POST',body:{username:email,password}});
      applySession(result,email);return {ok:true,user:status().user};
    }catch(error){return failure(error);}
  }
  function restoreOffline(record){
    if(!matchesConfiguration(record)||!/^[-a-zA-Z0-9_]{3,64}$/.test(String(record.userId||'')))return false;
    sessionEpoch++;session={access_token:null,refresh_token:record.refreshToken,userId:record.userId,email:record.email||'',expiresAt:0};
    return true;
  }
  async function resume(refreshToken,email=''){
    if(!configuration)return {ok:false,error:'请先配置 CloudBase PG 环境'};
    try{
      if(session)await ensureAccess();else await refreshOnce(refreshToken,email);
      return {ok:true,user:status().user};
    }catch(error){return failure(error);}
  }
  async function signOut(){
    const accessToken=session?.access_token;
    sessionEpoch++;session=null;verification=null;recovery=null;passwordVerificationExpiresAt=0;deletionVerificationExpiresAt=0;
    lastObservedRemoteAt=null;lastFetchedRemoteAt=null;
    try{onSessionChanged(null);}catch{}
    // Remote revocation is best effort; an unreachable server must not hold
    // local signout or prevent the caller from reopening the guest cache.
    if(accessToken)void request('/auth/v1/user/signout',{method:'POST',accessToken,body:{}}).catch(()=>{});
    return {ok:true};
  }
  async function requestPasswordChangeCode(){
    if(!session)return {ok:false,error:'请先登录云端账号'};
    try{
      await request('/auth/v1/user/reauthenticate',{method:'POST',authenticated:true,body:{verify_opt:'email_code'}});
      passwordVerificationExpiresAt=Date.now()+5*60*1000;
      return {ok:true,message:'如果邮箱身份源已正确配置，验证码已发送到账号邮箱，约 5 分钟有效。'};
    }catch(error){return failure(error);}
  }
  async function changePassword({oldPassword,newPassword,verificationCode}={}){
    if(!session)return {ok:false,error:'请先登录云端账号'};
    if(Date.now()>passwordVerificationExpiresAt)return {ok:false,error:'请先申请新的密码修改验证码'};
    if(!/^\d{6}$/.test(String(verificationCode||'')))return {ok:false,error:'请输入 6 位邮件验证码'};
    if(typeof oldPassword!=='string'||oldPassword.length<6||typeof newPassword!=='string'||newPassword.length<8||newPassword.length>200)return {ok:false,error:'请输入原密码，新密码需至少 8 位'};
    if(oldPassword===newPassword)return {ok:false,error:'新密码不能与旧密码相同'};
    try{
      await request('/auth/v1/user/password',{method:'PATCH',authenticated:true,
        body:{old_password:oldPassword,new_password:newPassword,confirm_password:newPassword,verify_code:verificationCode}});
      passwordVerificationExpiresAt=0;
      return {ok:true,message:'密码修改请求已提交，请在下次登录时使用新密码。'};
    }catch(error){return failure(error);}
  }
  async function requestRecoveryCode({email}={}){
    if(!configuration)return {ok:false,error:'CloudBase 尚未配置'};
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email||''))||String(email).length>250)
      return {ok:false,error:'请输入有效邮箱'};
    try{
      // Use the official SDK here: the password-recovery challenge is a
      // stateful, scoped callback, not the ordinary signup verification API.
      if(!recoveryAuthFactory)throw new Error('密码找回服务暂不可用');
      const factory=recoveryAuthFactory;
      const auth=factory(configuration);
      const result=await auth.resetPasswordForEmail(email);
      if(result?.error)throw new Error(result.error.message||'无法发送重置验证码');
      if(typeof result?.data?.updateUser!=='function')throw new Error('云服务没有返回密码重置流程');
      recovery={email,updateUser:result.data.updateUser,expiresAt:Date.now()+10*60*1000};
      return {ok:true,message:'重置验证码已请求发送，请查看该邮箱及垃圾邮件（约 10 分钟内填写）。'};
    }catch(error){return {ok:false,error:String(error.message||error).slice(0,180)};}
  }
  async function resetPassword({email,verificationCode,newPassword}={}){
    if(!recovery||recovery.email!==email||recovery.expiresAt<Date.now())return {ok:false,error:'请先重新申请密码找回验证码'};
    if(!/^\d{6}$/.test(String(verificationCode||'')))return {ok:false,error:'请输入邮件里的 6 位验证码'};
    if(typeof newPassword!=='string'||newPassword.length<8||newPassword.length>200)return {ok:false,error:'新密码需至少 8 位'};
    try{
      const result=await recovery.updateUser({nonce:verificationCode,password:newPassword});
      if(result?.error)throw new Error(result.error.message||'验证码不正确或已过期');
      const returned=result?.data?.session;
      if(returned){
        applySession({access_token:returned.access_token||returned.accessToken,
          refresh_token:returned.refresh_token||returned.refreshToken,
          expires_in:returned.expires_in||returned.expiresIn,
          sub:result?.data?.user?.id||returned.user?.id},email);
      }
      recovery=null;
      return {ok:true,signedIn:!!returned,message:returned?'密码已重置并登录':'密码已重置，请使用新密码登录'};
    }catch(error){return {ok:false,error:String(error.message||error).slice(0,180)};}
  }
  async function requestDeletionCode(){
    if(!session)return {ok:false,error:'请先登录'};
    try{
      await request('/auth/v1/user/reauthenticate',{method:'POST',authenticated:true,body:{verify_opt:'email_code'}});
      deletionVerificationExpiresAt=Date.now()+5*60*1000;
      return {ok:true,message:'账户注销验证码已请求发送至登录邮箱。请确认已导出所有需要保存的数据。'};
    }catch(error){return failure(error);}
  }
  async function deleteAccount({verificationCode}={}){
    if(!session)return {ok:false,error:'请先登录'};
    if(deletionVerificationExpiresAt<Date.now())return {ok:false,error:'注销验证码已过期，请重新申请'};
    if(!/^\d{6}$/.test(String(verificationCode||'')))return {ok:false,error:'请输入 6 位注销验证码'};
    try{
      // Both study tables have ON DELETE CASCADE references to auth.users.
      // An invalid code must not delete study records, even temporarily.
      await request(`/auth/v1/user/me?verify_code=${encodeURIComponent(verificationCode)}`,{method:'DELETE',authenticated:true});
      sessionEpoch++;session=null;recovery=null;deletionVerificationExpiresAt=0;lastObservedRemoteAt=null;lastFetchedRemoteAt=null;
      try{onSessionChanged(null);}catch{}
      return {ok:true,message:'云端账号及学习数据已删除'};
    }catch(error){return {ok:false,error:`注销未完成：${error.message}。请确认已执行支持安全级联删除的新版 CloudBase SQL。`};}
  }
  async function pull(){
    try{
      if(!session)throw new Error('请先登录 CloudBase 云账号');
      const rows=await request(`/v1/rdb/rest/studyflow_snapshots?select=payload,updated_at&user_id=eq.${encodeURIComponent(session.userId)}`,{authenticated:true});
      if(!Array.isArray(rows))throw new Error('云端返回的数据格式不正确');
      lastFetchedRemoteAt=rows[0]?.updated_at||null;
      return {ok:true,found:rows.length>0,snapshot:rows[0]?.payload||null,updatedAt:lastFetchedRemoteAt};
    }catch(error){return failure(error);}
  }
  function acknowledgePull(timestamp){
    if(!session||!timestamp||timestamp!==lastFetchedRemoteAt)return {ok:false,error:'同步确认信息不匹配'};
    lastObservedRemoteAt=timestamp;return {ok:true};
  }
  async function push(input){
    try{
      const snapshot=input?.snapshot||input;
      const force=input?.force===true;
      if(!snapshot||!Array.isArray(snapshot.tasks)||!Array.isArray(snapshot.notes)||!Array.isArray(snapshot.sessions)||!Array.isArray(snapshot.checkins))throw new Error('云备份内容不完整');
      if(JSON.stringify(snapshot).length>8000000)throw new Error('云备份内容超过 8 MB');
      if(!session)throw new Error('请先登录 CloudBase 云账号');
      const userId=session.userId;
      const rows=await request(`/v1/rdb/rest/studyflow_snapshots?select=updated_at&user_id=eq.${encodeURIComponent(userId)}`,{authenticated:true});
      if(!Array.isArray(rows))throw new Error('无法检查云端同步状态');
      const remote=rows[0]?.updated_at||null;
      if(!force&&remote&&lastObservedRemoteAt!==remote)return {ok:false,conflict:true,remoteUpdatedAt:remote,error:'云端已有其他设备的数据。请先导出备份并拉取，或明确确认覆盖。'};
      // A read-then-unconditional-upsert can overwrite a concurrent client.
      // UPDATE WHERE updated_at=<observed revision> is one atomic PG statement.
      const previousEpoch=remote?Date.parse(remote):0;
      const nextEpoch=Math.max(Date.now(),Number.isFinite(previousEpoch)?previousEpoch+1:0);
      const timestamp=new Date(nextEpoch).toISOString();
      const common='/v1/rdb/rest/studyflow_snapshots';
      const written=remote
        ?await request(`${common}?user_id=eq.${encodeURIComponent(userId)}&updated_at=eq.${encodeURIComponent(remote)}`,{
          method:'PATCH',authenticated:true,prefer:'return=representation',body:{payload:snapshot,updated_at:timestamp}})
        :await request(common,{method:'POST',authenticated:true,prefer:'return=representation',
          body:{user_id:userId,payload:snapshot,updated_at:timestamp}});
      if(!Array.isArray(written)||written.length!==1)return {ok:false,conflict:true,error:'云端数据在上传时被另一台设备修改，请重新拉取核对后再试'};
      lastObservedRemoteAt=written[0].updated_at||timestamp;
      return {ok:true,updatedAt:lastObservedRemoteAt};
    }catch(error){return /HTTP 409/.test(error.message)
      ?{ok:false,conflict:true,error:'云端已有新的并发数据，请重新拉取核对后再试'}
      :failure(error);}
  }
  async function sync({snapshot,base=null,resolutions={}}={}){
    if(!session)return {ok:false,error:'请先登录云端账号'};
    if(!snapshot||!Array.isArray(snapshot.tasks))return {ok:false,error:'本地学习数据不完整'};
    try{
      for(let attempt=0;attempt<3;attempt++){
        const remote=await pull();
        if(!remote.ok)return remote;
        if(base?.updatedAt&&!remote.found)return {ok:false,conflict:true,error:'云端原有快照已被删除，已暂停自动同步以保护数据'};
        const merged=mergeStudySnapshots(base?.snapshot||null,snapshot,remote.snapshot||null,{resolutions});
        if(merged.conflicts.length)return {ok:false,conflict:true,conflicts:merged.conflicts,
          error:`发现 ${merged.conflicts.length} 项两台设备同时修改的记录，需要选择保留哪个版本`};
        if(!merged.needsUpload && remote.found)
          return {ok:true,snapshot:merged.snapshot,updatedAt:remote.updatedAt,changed:merged.needsDownload};
        if(remote.found)acknowledgePull(remote.updatedAt);
        const uploaded=await push(merged.snapshot);
        if(uploaded.ok)return {ok:true,snapshot:merged.snapshot,updatedAt:uploaded.updatedAt,
          changed:merged.needsDownload};
        if(!uploaded.conflict||attempt===2)return uploaded;
      }
    }catch(error){return failure(error);}
    return {ok:false,error:'自动同步失败，请稍后重试'};
  }
  async function listHistory(){
    if(!session)return {ok:false,error:'请先登录'};
    try{
      const id=encodeURIComponent(session.userId);
      const rows=await request(`/v1/rdb/rest/studyflow_snapshot_history?select=id,created_at&user_id=eq.${id}&order=created_at.desc&limit=30`,{authenticated:true});
      return {ok:true,items:Array.isArray(rows)?rows:[]};
    }catch(error){return failure(error);}
  }
  async function readHistory(id){
    if(!session)return {ok:false,error:'请先登录'};
    if(!Number.isSafeInteger(id)||id<=0)return {ok:false,error:'历史版本编号无效'};
    try{
      const rows=await request(`/v1/rdb/rest/studyflow_snapshot_history?select=payload,created_at&id=eq.${id}&user_id=eq.${encodeURIComponent(session.userId)}`,{authenticated:true});
      if(!Array.isArray(rows)||rows.length!==1)return {ok:false,error:'该历史版本不存在或无权限'};
      return {ok:true,snapshot:rows[0].payload,createdAt:rows[0].created_at};
    }catch(error){return failure(error);}
  }
  async function square({action,input={},expectedUserId}={}){
    if(!session||!expectedUserId||session.userId!==expectedUserId)return {ok:false,error:'请登录当前账号后重新打开学习广场'};
    const identity=session.userId;
    try{
      const payload=normalizeSquareCommand(action,input);
      const result=await request('/v1/rdb/rest/rpc/studyflow_square',{method:'POST',authenticated:true,expectedUserId:identity,body:{p_action:action,p_input:payload}});
      if(session?.userId!==identity)return {ok:false,stale:true,error:'账号已切换，已丢弃旧广场响应'};
      if(!result||typeof result!=='object'||result.ok!==true)return {ok:false,error:'广场接口返回无效，请稍后刷新'};
      return result;
    }catch(error){return failure(error);}
  }
  return {configure,matchesConfiguration,status,signIn,signUp,sendVerification,restoreOffline,resume,signOut,
    requestPasswordChangeCode,changePassword,requestRecoveryCode,resetPassword,requestDeletionCode,deleteAccount,
    pull,acknowledgePull,push,sync,listHistory,readHistory,square};
}

export {validateCloudBaseConfiguration,createCloudBaseService};
