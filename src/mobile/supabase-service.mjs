// Mobile Supabase adapter; both platforms share the same contract tests.
import {normalizeSquareCommand} from './square-contract.mjs';
import {mergeStudySnapshots} from './sync-merge.mjs';

function validateSupabaseConfiguration(input){
  const url=String(input?.url||'').trim();
  const match=/^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(url);
  if(!match)return {error:'Supabase 项目地址必须为 https://<20 位项目编号>.supabase.co'};
  const ref=match[1],anonKey=String(input?.anonKey||'').trim();
  if(anonKey.length>5000||/\s/.test(anonKey))return {error:'请填写 Supabase 客户端 publishable 或 anon 公钥'};
  if(!/^sb_publishable_[a-zA-Z0-9_-]{16,}$/.test(anonKey)){
    try{
      if(anonKey.split('.').length!==3)throw Error();
      const claims=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(anonKey.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))));
      if(claims.role!=='anon'||claims.is_system_admin===true||('ref' in claims&&claims.ref!==ref))throw Error();
    }catch{return {error:'Supabase 只允许客户端 publishable / role=anon 公钥，禁止 secret、service_role 或管理员密钥'};}
  }
  return {provider:'supabase',envId:`supabase-${ref}`,url:`https://${ref}.supabase.co`,anonKey};
}

function createSupabaseService({fetchImpl=globalThis.fetch,onSessionChanged=()=>{},configurationValidator=validateSupabaseConfiguration,provider='supabase'}={}){
  let configuration=null,managed=false,session=null,refreshing=null,sessionEpoch=0;
  let lastObservedRemoteAt=null,lastFetchedRemoteAt=null,recovery=null;
  const validUser=id=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(String(id||''));
  const validEmail=email=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email||''))&&String(email).length<=250;
  const failure=error=>({ok:false,error:provider==='postgres'?error.message.replace(/Supabase/g,'学习服务器').replace(/请开启 VPN[^；;]*/g,'请检查服务器地址、网络和服务状态'):error.message,...(error.requiresLogin?{requiresLogin:true}:{}),...(error.setupRequired?{setupRequired:true}:{})});
  const loginError=()=>Object.assign(Error('Supabase 登录状态已失效，请重新登录；本机学习记录仍保留'),{requiresLogin:true});
  function checkSession(epoch){if(epoch!==sessionEpoch)throw Error('Supabase 账号已切换，请重新打开后再试');}
  function status(){return {provider,envId:configuration?.envId||'',configured:!!configuration,managed,
    user:session?{id:session.userId,email:session.email}:null,offlineSession:!!session&&!session.access_token,
    requiresLogin:session?.requiresLogin===true,lastRemoteUpdate:lastObservedRemoteAt,
    recoveryPending:!!recovery,capabilities:{emailConfirmation:'none',passwordRecovery:'email-link',passwordManagement:false,accountDeletion:false}};}
  function matchesConfiguration(input){return !!configuration&&input?.provider===provider&&configuration.envId===input.envId&&
    configuration.url===input.url&&configuration.anonKey===input.anonKey;}
  function configure(input,{publicProject=false}={}){
    if(managed&&!publicProject)return {ok:false,error:'此版本的云项目由软件发布者统一配置'};
    const checked=configurationValidator(input);if(checked.error)return {ok:false,error:checked.error};
    if(configuration?.envId===checked.envId&&configuration.anonKey===checked.anonKey&&configuration.url===checked.url)return {ok:true,configured:true,managed,changed:false};
    sessionEpoch++;recovery=null;configuration=checked;managed=!!publicProject;session=null;lastObservedRemoteAt=null;lastFetchedRemoteAt=null;
    return {ok:true,configured:true,managed,changed:true};
  }
  function applySession(result,email=''){
    const userId=result?.user?.id;
    if(typeof result?.access_token!=='string'||result.access_token.split('.').length!==3||!result.refresh_token||!validUser(userId))throw Error('Supabase 登录会话不完整');
    if(session?.userId!==userId){lastObservedRemoteAt=null;lastFetchedRemoteAt=null;}
    const seconds=Number(result.expires_in);
    session={access_token:result.access_token,refresh_token:result.refresh_token,userId,email:result.user.email||email||session?.email||'',
      expiresAt:Date.now()+(seconds>0?seconds:3600)*1000};
    try{onSessionChanged({provider,envId:configuration.envId,url:configuration.url,anonKey:configuration.anonKey,
      refreshToken:session.refresh_token,userId,email:session.email});}catch{}
  }
  async function request(path,{method='GET',body,authenticated=false,prefer,retry=true,expectedUserId,epoch=sessionEpoch,accessToken,detached=false}={}){
    if(!configuration)throw Error('请先配置 Supabase 项目');
    if(!detached)checkSession(epoch);
    const project=configuration;
    if(authenticated){await ensureAccess();checkSession(epoch);if(expectedUserId&&session?.userId!==expectedUserId)throw Error('Supabase 账号已切换，请重新打开学习广场');}
    const sentToken=authenticated?session.access_token:accessToken;
    const stage=path.includes('grant_type=password')?'登录':path.includes('grant_type=refresh_token')?'恢复登录':
      path.endsWith('/recover')||body?.type==='recovery'||path.endsWith('/user')?'密码重置':/signup|resend|verify/.test(path)?'注册确认':path.includes('studyflow_square')?'学习广场':path.includes('/auth/')?'账号连接':'云端同步';
    let response,raw,signal;
    try{
      signal=AbortSignal.timeout(25000);
      response=await fetchImpl(project.url+path,{method,headers:{'Content-Type':'application/json',apikey:project.anonKey,
        ...(sentToken?{Authorization:`Bearer ${sentToken}`} : {}),...(prefer?{Prefer:prefer}:{})},
        ...(body===undefined?{}:{body:JSON.stringify(body)}),signal,redirect:'error'});
      raw=await response.text();
    }catch(error){
      if(signal?.reason?.name==='TimeoutError'||error?.name==='TimeoutError'||error?.code==='SocketTimeoutException')throw Error(`Supabase 连接超时（${stage}），请开启 VPN 后重试，并检查项目状态；本地学习不受影响`);
      throw Error(`无法连接 Supabase（${stage}），请开启 VPN，并检查项目地址和系统代理；本地学习不受影响`);
    }
    if(!detached)checkSession(epoch);
    let data;try{data=raw?JSON.parse(raw):null;}catch{data=null;}
    if(response.status===401&&authenticated&&retry){
      if(session.access_token===sentToken)await refreshOnce();
      checkSession(epoch);return request(path,{method,body,authenticated,prefer,retry:false,expectedUserId,epoch});
    }
    if(!response.ok){
      const code=String(data?.error_code||data?.code||'');
      if(path.includes('grant_type=refresh_token')&&(response.status===401||/refresh_token_not_found|refresh_token_already_used|invalid_grant/.test(code)||/invalid.*refresh|refresh.*(?:invalid|expired|revoked)/i.test(raw)))throw loginError();
      if(authenticated&&response.status===401){session.access_token=null;session.requiresLogin=true;throw loginError();}
      if(provider==='postgres'&&response.status!==401)throw Error(String(data?.error_description||`学习服务器请求失败（HTTP ${response.status}）`).slice(0,300));
      if(body?.type==='recovery'&&(/otp_expired/.test(code)||response.status===400||response.status===403))throw Error('重置密码链接已失效或过期，请重新发送邮件');
      if(/weak_password/.test(code))throw Error('新密码未达到云端安全要求，请使用更强的密码');
      if(/otp_expired|otp_disabled/.test(code)||path.endsWith('/verify')&&(response.status===400||response.status===403))throw Error('邮箱验证码错误或已过期，请重新发送验证邮件并输入最新验证码');
      if(/email_not_confirmed/.test(code))throw Error('此账号邮箱尚未确认，请联系管理员确认该账号，并关闭 Supabase 的 Confirm email 后再注册');
      if(path.includes('grant_type=password')&&(response.status===400||response.status===401))throw Error('Supabase 登录失败，请检查邮箱、密码及邮箱确认状态');
      if(response.status===404||/^(42P01|PGRST202|PGRST205|42883)$/.test(code))throw Object.assign(Error(`Supabase 接口或 StudyFlow 数据表尚未配置（${stage}），请检查项目地址并执行配套 SQL`),{setupRequired:true});
      if(response.status===401&&path.endsWith('/user')&&accessToken)throw Error('重置密码会话已过期，请重新发送邮件');
      if(response.status===401)throw Error(`Supabase 未授权（HTTP 401，${stage}），请检查公钥并登录后重试`);
      if(response.status===403)throw Error(`Supabase 拒绝访问（${stage}），请检查登录状态及 SQL 的 GRANT / RLS 设置`);
      if(response.status===429)throw Error(`Supabase 请求过于频繁（${stage}），请稍后重试并检查邮件发送额度`);
      if(/captcha_required|captcha_failed/.test(code))throw Error('Supabase 要求额外图片验证，请在项目控制台检查认证安全策略');
      throw Error(`Supabase 请求失败（HTTP ${response.status}，${stage}），请检查项目认证与 SQL 配置`);
    }
    return data;
  }
  async function refreshSession(token,email,epoch){
    if(!token)throw Error('没有可恢复的 Supabase 登录状态');
    const expectedId=session?.userId;
    try{
      const result=await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:token},epoch});
      checkSession(epoch);if(expectedId&&result?.user?.id!==expectedId)throw Error('Supabase 刷新会话的账号身份不一致，请重新登录');
      applySession(result,email);return status();
    }catch(error){checkSession(epoch);if(error.requiresLogin&&session){session.access_token=null;session.requiresLogin=true;}throw error;}
  }
  function refreshOnce(token=session?.refresh_token,email=''){
    if(session?.requiresLogin)return Promise.reject(loginError());
    if(refreshing?.epoch===sessionEpoch&&refreshing.token===token)return refreshing.promise;
    const pending={epoch:sessionEpoch,token};
    pending.promise=refreshSession(token,email,pending.epoch).finally(()=>{if(refreshing===pending)refreshing=null;});refreshing=pending;return pending.promise;
  }
  async function ensureAccess(){
    if(!session?.refresh_token)throw Error('请先登录 Supabase 账号');
    if(session.requiresLogin)throw loginError();
    if(!session.access_token||session.expiresAt<=Date.now()+60000)await refreshOnce();
  }
  async function signIn({email,password,verificationCode}={}){
    const confirming=verificationCode!==undefined;
    if(!validEmail(email))return {ok:false,error:'请输入有效邮箱'};
    if(confirming&&!/^\d{6,10}$/.test(String(verificationCode)))return {ok:false,error:'请输入邮件中的 6～10 位数字验证码'};
    if(!confirming&&(String(password||'').length<6||String(password).length>200))return {ok:false,error:'请输入邮箱和 6～200 位密码'};
    const epoch=++sessionEpoch;recovery=null;
    try{
      const result=await request(confirming?'/auth/v1/verify':'/auth/v1/token?grant_type=password',{
        method:'POST',body:confirming?{type:'signup',email,token:verificationCode}:{email,password},epoch});
      checkSession(epoch);applySession(result,email);return {ok:true,user:status().user};
    }catch(error){return failure(error);}
  }
  async function signUp({email,password}={}){
    if(!validEmail(email)||String(password||'').length<6||String(password).length>200)return {ok:false,error:'请输入邮箱和 6～200 位密码'};
    const epoch=++sessionEpoch;recovery=null;
    try{
      const result=await request('/auth/v1/signup',{method:'POST',body:{email,password},epoch});checkSession(epoch);
      if(!result?.access_token&&!result?.refresh_token)return {ok:true,confirmationRequired:true,message:'云端仍开启注册邮箱确认，暂时无法直接登录。请管理员关闭 Confirm email；已有未确认账号需在控制台确认后登录。'};
      applySession(result,email);return {ok:true,user:status().user,message:'注册成功，已登录 Supabase'};
    }catch(error){return failure(error);}
  }
  async function sendVerification({email}={}){
    if(!validEmail(email))return {ok:false,error:'请输入有效邮箱'};
    try{await request('/auth/v1/resend',{method:'POST',body:{type:'signup',email}});return {ok:true,confirmationRequired:true,message:'验证邮件已请求发送，请输入最新邮件中的验证码；若只有链接，请联系管理员更新注册邮件模板。'};}catch(error){return failure(error);}
  }
  function restoreOffline(record){
    if(!matchesConfiguration(record)||!validUser(record.userId)||typeof record.refreshToken!=='string'||!record.refreshToken)return false;
    sessionEpoch++;recovery=null;session={access_token:null,refresh_token:record.refreshToken,userId:record.userId,email:record.email||'',expiresAt:0};
    lastObservedRemoteAt=null;lastFetchedRemoteAt=null;return true;
  }
  async function resume(refreshToken,email=''){
    if(!configuration)return {ok:false,error:'请先配置 Supabase 项目'};
    try{if(session)await ensureAccess();else await refreshOnce(refreshToken,email);return {ok:true,user:status().user};}catch(error){return failure(error);}
  }
  async function signOut(){
    const accessToken=session?.access_token;sessionEpoch++;recovery=null;session=null;lastObservedRemoteAt=null;lastFetchedRemoteAt=null;
    try{onSessionChanged(null);}catch{}
    if(accessToken)void request('/auth/v1/logout',{method:'POST',accessToken,body:{},detached:true}).catch(()=>{});
    return {ok:true};
  }
  const unsupported=async()=>({ok:false,error:'Supabase 当前版本暂未接入账号内修改密码及账号注销；忘记密码请使用邮件重置入口。'});
  const requestPasswordChangeCode=unsupported,changePassword=unsupported,requestDeletionCode=unsupported,deleteAccount=unsupported;
  async function requestRecoveryCode({email}={}){
    if(!validEmail(email))return {ok:false,error:'请输入有效的注册邮箱'};
    try{
      await request('/auth/v1/recover',{method:'POST',body:{email}});
      return {ok:true,message:'如果该邮箱已注册，重置密码邮件将发送到邮箱。请点击最新邮件中的链接，在软件内设置新密码。'};
    }catch(error){return failure(error);}
  }
  function acceptRecoveryLink({url,cancel=false}={}){
    if(cancel===true){sessionEpoch++;recovery=null;return {ok:true,message:'请重新发送重置密码邮件'};}
    try{
      if(!configuration||typeof url!=='string'||url.length>2000)throw Error();
      const link=new URL(url),keys=[...link.searchParams.keys()];
      if(link.protocol!=='studyflow:'||link.hostname!=='auth'||link.pathname!=='/recovery'||link.port||link.username||link.password||link.hash||
        keys.length!==2||new Set(keys).size!==2||!keys.includes('project')||!keys.includes('token_hash')||
        link.searchParams.get('project')!==new URL(configuration.url).hostname.split('.')[0]||
        !/^[A-Za-z0-9_-]{32,256}$/.test(link.searchParams.get('token_hash')||''))throw Error();
      sessionEpoch++;recovery={tokenHash:link.searchParams.get('token_hash')};
      return {ok:true,message:'已收到重置密码链接，请设置邮件对应账号的新密码。'};
    }catch{return {ok:false,error:'重置链接无效或不属于当前云项目，请使用最新重置邮件中的完整链接'};}
  }
  async function resetPassword({newPassword}={}){
    if(typeof newPassword!=='string'||newPassword.length<8||newPassword.length>200)return {ok:false,error:'新密码需要 8～200 位'};
    if(!recovery)return {ok:false,error:'请先打开重置密码邮件中的链接'};
    const pending=recovery,epoch=sessionEpoch;
    try{
      if(!pending.session){
        const verified=await request('/auth/v1/verify',{method:'POST',body:{type:'recovery',token_hash:pending.tokenHash},epoch});
        checkSession(epoch);
        if(!validUser(verified?.user?.id)||typeof verified.access_token!=='string'||verified.access_token.split('.').length!==3||!verified.refresh_token)throw Error('重置密码会话不完整，请重新发送邮件');
        pending.session=verified;delete pending.tokenHash;
      }
      const updated=await request('/auth/v1/user',{method:'PUT',body:{password:newPassword},accessToken:pending.session.access_token,epoch});
      checkSession(epoch);
      if(updated?.id!==pending.session.user.id)throw Error('重置密码账号身份不一致，已阻止切换账号');
      applySession({...pending.session,user:updated});recovery=null;sessionEpoch++;
      return {ok:true,signedIn:true,user:status().user,message:'密码已重置，已登录。以后请使用新密码登录。'};
    }catch(error){return failure(error);}
  }
  async function probeConnection(){
    const epoch=sessionEpoch;
    let auth={ok:false},database={ok:false};
    try{
      const settings=await request('/auth/v1/settings',{epoch});
      if(!settings?.external||typeof settings.external!=='object'||Array.isArray(settings.external)||typeof settings.external.email!=='boolean')throw Error('Supabase Auth 返回格式不正确');
      auth={ok:true};
      const authenticated=!!session,rows=await request('/rest/v1/studyflow_snapshots?select=updated_at&limit=0',{authenticated,epoch});
      if(!Array.isArray(rows))throw Error('Supabase REST 返回格式不正确，请检查配套 SQL');
      database={ok:true,requiresLogin:!authenticated};
      return {ok:true,auth,database,requiresLogin:!authenticated,message:authenticated?'Supabase Auth 与 REST 只读检查通过。':'Supabase Auth 与 REST 端点可达；尚未登录，用户数据权限需登录后再检查。'};
    }catch(error){return {...failure(error),auth,database};}
  }

  async function pull(){
    const epoch=sessionEpoch;
    try{
      if(!session)throw new Error('请先登录 Supabase 云账号');
      const rows=await request(`/rest/v1/studyflow_snapshots?select=payload,updated_at&user_id=eq.${encodeURIComponent(session.userId)}`,{authenticated:true,epoch});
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
    const epoch=sessionEpoch;
    try{
      const snapshot=input?.snapshot||input;
      const force=input?.force===true;
      if(!snapshot||!Array.isArray(snapshot.tasks)||!Array.isArray(snapshot.notes)||!Array.isArray(snapshot.sessions)||!Array.isArray(snapshot.checkins))throw new Error('云备份内容不完整');
      if(JSON.stringify(snapshot).length>8000000)throw new Error('云备份内容超过 8 MB');
      if(!session)throw new Error('请先登录 Supabase 云账号');
      const userId=session.userId;
      const rows=await request(`/rest/v1/studyflow_snapshots?select=updated_at&user_id=eq.${encodeURIComponent(userId)}`,{authenticated:true,epoch});
      if(!Array.isArray(rows))throw new Error('无法检查云端同步状态');
      const remote=rows[0]?.updated_at||null;
      if(!force&&remote&&lastObservedRemoteAt!==remote)return {ok:false,conflict:true,remoteUpdatedAt:remote,error:'云端已有其他设备的数据。请先导出备份并拉取，或明确确认覆盖。'};
      // A read-then-unconditional-upsert can overwrite a concurrent client.
      // UPDATE WHERE updated_at=<observed revision> is one atomic PG statement.
      const previousEpoch=remote?Date.parse(remote):0;
      const nextEpoch=Math.max(Date.now(),Number.isFinite(previousEpoch)?previousEpoch+1:0);
      const timestamp=new Date(nextEpoch).toISOString();
      const common='/rest/v1/studyflow_snapshots';
      const written=remote
        ?await request(`${common}?user_id=eq.${encodeURIComponent(userId)}&updated_at=eq.${encodeURIComponent(remote)}`,{
          method:'PATCH',authenticated:true,epoch,prefer:'return=representation',body:{payload:snapshot,updated_at:timestamp}})
        :await request(common,{method:'POST',authenticated:true,epoch,prefer:'return=representation',
          body:{user_id:userId,payload:snapshot,updated_at:timestamp}});
      if(!Array.isArray(written)||written.length!==1)return {ok:false,conflict:true,error:'云端数据在上传时被另一台设备修改，请重新拉取核对后再试'};
      lastObservedRemoteAt=written[0].updated_at||timestamp;
      return {ok:true,updatedAt:lastObservedRemoteAt};
    }catch(error){return /HTTP 409/.test(error.message)
      ?{ok:false,conflict:true,error:'云端已有新的并发数据，请重新拉取核对后再试'}
      :failure(error);}
  }
  async function sync({snapshot,base=null,resolutions={}}={}){
    const epoch=sessionEpoch;
    if(!session)return {ok:false,error:'请先登录云端账号'};
    if(!snapshot||!Array.isArray(snapshot.tasks))return {ok:false,error:'本地学习数据不完整'};
    try{
      for(let attempt=0;attempt<3;attempt++){
        const remote=await pull();
        checkSession(epoch);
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
    const epoch=sessionEpoch;
    if(!session)return {ok:false,error:'请先登录'};
    try{
      const id=encodeURIComponent(session.userId);
      const rows=await request(`/rest/v1/studyflow_snapshot_history?select=id,created_at&user_id=eq.${id}&order=created_at.desc&limit=30`,{authenticated:true,epoch});
      return {ok:true,items:Array.isArray(rows)?rows:[]};
    }catch(error){return failure(error);}
  }
  async function readHistory(id){
    const epoch=sessionEpoch;
    if(!session)return {ok:false,error:'请先登录'};
    if(!Number.isSafeInteger(id)||id<=0)return {ok:false,error:'历史版本编号无效'};
    try{
      const rows=await request(`/rest/v1/studyflow_snapshot_history?select=payload,created_at&id=eq.${id}&user_id=eq.${encodeURIComponent(session.userId)}`,{authenticated:true,epoch});
      if(!Array.isArray(rows)||rows.length!==1)return {ok:false,error:'该历史版本不存在或无权限'};
      return {ok:true,snapshot:rows[0].payload,createdAt:rows[0].created_at};
    }catch(error){return failure(error);}
  }
  async function square({action,input={},expectedUserId}={}){
    const epoch=sessionEpoch;
    if(!session||!expectedUserId||session.userId!==expectedUserId)return {ok:false,error:'请登录当前账号后重新打开学习广场'};
    const identity=session.userId;
    try{
      const payload=normalizeSquareCommand(action,input);
      const result=await request('/rest/v1/rpc/studyflow_square',{method:'POST',authenticated:true,epoch,expectedUserId:identity,body:{p_action:action,p_input:payload}});
      if(session?.userId!==identity)return {ok:false,stale:true,error:'账号已切换，已丢弃旧广场响应'};
      if(!result||typeof result!=='object'||result.ok!==true)return {ok:false,error:'广场接口返回无效，请稍后刷新'};
      return result;
    }catch(error){return failure(error);}
  }
  return {configure,matchesConfiguration,status,signIn,signUp,sendVerification,restoreOffline,resume,signOut,
    requestPasswordChangeCode,changePassword,requestRecoveryCode,acceptRecoveryLink,resetPassword,requestDeletionCode,deleteAccount,
    pull,acknowledgePull,push,sync,listHistory,readHistory,square,probeConnection};
}

export {validateSupabaseConfiguration,createSupabaseService};
