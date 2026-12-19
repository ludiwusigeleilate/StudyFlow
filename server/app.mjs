import {randomUUID} from 'node:crypto';
import {isIP} from 'node:net';
import {recordPlanWrite} from './plan-records.mjs';
import {opaqueToken,digest,hashPassword,verifyPassword,signAccess,verifyAccess,uuid} from './security.mjs';
const error=(status,message,code='request_failed')=>Object.assign(Error(message),{status,code});
const emailOf=value=>String(value||'').trim().toLowerCase();
const validEmail=value=>value.length<=250&&/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(value);
const validPassword=value=>typeof value==='string'&&value.length>=8&&value.length<=200;
const one=async(client,sql,args)=>(await client.query(sql,args)).rows[0];
async function transaction(pool,work){
 const client=await pool.connect();
 try{await client.query('BEGIN');await client.query("SET LOCAL statement_timeout='10s'");const result=await work(client);await client.query('COMMIT');return result;}
 catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}
async function readBody(req){
 if(!['POST','PUT','PATCH'].includes(req.method))return {};
 if(!String(req.headers['content-type']||'').startsWith('application/json'))throw error(415,'请求需要使用 JSON');
 const chunks=[];let size=0;
 for await(const chunk of req){size+=chunk.length;if(size>8_200_000)throw error(413,'请求超过大小限制');chunks.push(chunk);}
 try{const value=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');if(!value||typeof value!=='object'||Array.isArray(value))throw Error();return value;}
 catch{throw error(400,'请求 JSON 无效');}
}
export function createHandler({pool,config,sendMail=async()=>{},logger=console}){
 const limits=new Map();
 function rateLimit(req,path){
  let address=req.socket.remoteAddress||'';
  if(config.trustProxy&&['127.0.0.1','::1','::ffff:127.0.0.1'].includes(address)&&isIP(req.headers['x-real-ip']||''))address=req.headers['x-real-ip'];
  const sensitive=path.startsWith('/auth/')&&path!=='/auth/v1/settings';
  const now=Date.now(),key=address+(sensitive?':auth':':api'),entry=limits.get(key);
  if(!entry||entry.until<now){if(limits.size>=10000)for(const [k,v] of limits)if(v.until<now)limits.delete(k);if(limits.size>=10000)throw error(429,'请求较多，请稍后重试');limits.set(key,{count:1,until:now+(sensitive?900000:60000)});}
  else if(++entry.count>(sensitive?30:240))throw error(429,'请求过于频繁，请稍后重试');
 }
 async function session(client,req,allowRecovery=false){
  const claims=verifyAccess(String(req.headers.authorization||'').replace(/^Bearer /,''),config);
  if(!claims)throw error(401,'登录状态已失效，请重新登录','invalid_grant');
  const row=await one(client,'SELECT s.id,s.user_id,s.scope,u.email FROM public.studyflow_server_sessions s JOIN public.studyflow_server_users u ON u.id=s.user_id WHERE s.id=$1 AND s.user_id=$2 AND s.expires_at>now() AND NOT s.revoked FOR UPDATE OF s',[claims.sid,claims.sub]);
  if(!row||!allowRecovery&&row.scope!=='normal')throw error(401,'登录状态已失效，请重新登录','invalid_grant');
  return row;
 }
 async function newSession(client,user,scope='normal'){
  const id=randomUUID(),refresh=opaqueToken();
  await client.query("INSERT INTO public.studyflow_server_sessions(id,user_id,refresh_hash,scope,expires_at) VALUES($1,$2,$3,$4,now()+CASE WHEN $4='recovery' THEN interval '10 minutes' ELSE interval '30 days' END)",[id,user.id,digest(refresh),scope]);
  return {access_token:signAccess(user.id,id,config),refresh_token:refresh,expires_in:900,token_type:'bearer',user:{id:user.id,email:user.email}};
 }
 async function dispatch(client,req,url,body){
  const path=url.pathname,method=req.method;
  if(path==='/healthz'&&method==='GET'){await client.query('SELECT 1');return {ok:true};}
  if(path==='/auth/v1/settings'&&method==='GET')return {external:{email:true},disable_signup:false,mailer_autoconfirm:true};
  if(path==='/auth/v1/signup'&&method==='POST'){
   const email=emailOf(body.email);if(!validEmail(email)||!validPassword(body.password))throw error(400,'请输入有效邮箱和8～200位密码','weak_password');
   const passwordHash=await hashPassword(body.password);
   const user=await one(client,'INSERT INTO public.studyflow_server_users(id,email,password_hash) VALUES($1,$2,$3) ON CONFLICT(email) DO NOTHING RETURNING id,email',[randomUUID(),email,passwordHash]);
   if(!user)throw error(409,'该邮箱已注册，请登录或找回密码');
   await client.query("INSERT INTO public.studyflow_square_profiles(user_id,friend_code,nickname) VALUES($1,$2,'学习同学') ON CONFLICT(user_id) DO NOTHING",[user.id,String(user.id).replaceAll('-','').slice(0,8).toUpperCase()]);
   return newSession(client,user);
  }
  if(path==='/auth/v1/token'&&method==='POST'){
   if(url.searchParams.get('grant_type')==='password'){
    const email=emailOf(body.email);if(!validEmail(email)||typeof body.password!=='string'||body.password.length>200)throw error(400,'邮箱或密码不正确');
    const user=await one(client,'SELECT id,email,password_hash FROM public.studyflow_server_users WHERE email=$1',[email]);
    // Use the same password derivation cost even for an unknown account.
    const encoded=user?.password_hash||'scrypt:00000000000000000000000000000000:'+ '0'.repeat(128);
    if(!await verifyPassword(body.password,encoded)||!user)throw error(400,'邮箱或密码不正确');
    return newSession(client,user);
   }
   if(url.searchParams.get('grant_type')==='refresh_token'){
    if(typeof body.refresh_token!=='string'||body.refresh_token.length>256)throw error(400,'登录状态已失效，请重新登录','invalid_grant');
    const row=await one(client,"SELECT s.id,s.user_id,u.email FROM public.studyflow_server_sessions s JOIN public.studyflow_server_users u ON u.id=s.user_id WHERE refresh_hash=$1 AND scope='normal' AND NOT revoked AND expires_at>now() FOR UPDATE OF s",[digest(body.refresh_token)]);
    if(!row)throw error(400,'登录状态已失效，请重新登录','invalid_grant');
    const refresh=opaqueToken();await client.query("UPDATE public.studyflow_server_sessions SET refresh_hash=$1,expires_at=now()+interval '30 days' WHERE id=$2",[digest(refresh),row.id]);
    return {access_token:signAccess(row.user_id,row.id,config),refresh_token:refresh,expires_in:900,user:{id:row.user_id,email:row.email}};
   }
   throw error(400,'不支持的登录方式');
  }
  if(path==='/auth/v1/recover'&&method==='POST'){
   const email=emailOf(body.email);if(!validEmail(email))throw error(400,'请输入有效邮箱');
   if(!config.smtpReady)throw error(503,'服务器尚未配置 SMTP 发信，请联系管理员配置后重试');
   const user=await one(client,'SELECT id,email FROM public.studyflow_server_users WHERE email=$1',[email]);
   if(user){
    const token=opaqueToken();await client.query('DELETE FROM public.studyflow_server_recovery WHERE user_id=$1',[user.id]);
    await client.query("INSERT INTO public.studyflow_server_recovery(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '30 minutes')",[digest(token),user.id]);
    const link=`studyflow://auth/recovery?project=${encodeURIComponent(new URL(config.publicURL).hostname.split('.')[0])}&token_hash=${token}`;
    return {mail:{to:user.email,subject:'StudyFlow 密码重置',text:`请在已安装 StudyFlow 的设备上打开以下链接设置新密码，链接30分钟内有效，仅可使用一次。\n\n${link}\n\n如果不是你发起的请求，请忽略。`,html:`<p>请在已安装 StudyFlow 的设备上设置新密码，链接30分钟内有效，仅可使用一次。</p><p><a href="${link.replace(/&/g,'&amp;')}">设置新密码</a></p><p>若按钮无法打开，请复制纯文本版本的完整链接到软件“忘记密码”入口。若不是你发起的请求，请忽略。</p>`}};
   }
   return {};
  }
  if(path==='/auth/v1/verify'&&method==='POST'){
   if(body.type!=='recovery'||!/^[-\w]{32,256}$/.test(body.token_hash||''))throw error(400,'重置链接无效或已过期','otp_expired');
   const row=await one(client,'DELETE FROM public.studyflow_server_recovery WHERE token_hash=$1 AND expires_at>now() RETURNING user_id',[digest(body.token_hash)]);
   if(!row)throw error(400,'重置链接无效或已过期','otp_expired');
   const user=await one(client,'SELECT id,email FROM public.studyflow_server_users WHERE id=$1',[row.user_id]);return newSession(client,user,'recovery');
  }
  if(path==='/auth/v1/logout'&&method==='POST'){const s=await session(client,req,true);await client.query('UPDATE public.studyflow_server_sessions SET revoked=true WHERE id=$1',[s.id]);return {};}
  if(path==='/auth/v1/user'){
   const s=await session(client,req,true);
   if(method==='GET')return {id:s.user_id,email:s.email};
   if(method==='PUT'){
    if(s.scope!=='recovery')throw error(403,'请通过忘记密码邮件重置');
    if(!validPassword(body.password))throw error(400,'新密码需要8～200位','weak_password');
    await client.query('UPDATE public.studyflow_server_users SET password_hash=$1 WHERE id=$2',[await hashPassword(body.password),s.user_id]);
    await client.query('UPDATE public.studyflow_server_sessions SET revoked=true WHERE user_id=$1 AND id<>$2',[s.user_id,s.id]);
    await client.query("UPDATE public.studyflow_server_sessions SET scope='normal',expires_at=now()+interval '30 days' WHERE id=$1",[s.id]);
    return {id:s.user_id,email:s.email};
   }
  }
  if(path==='/rest/v1/studyflow_snapshots'&&method==='GET'&&url.searchParams.get('limit')==='0'){await client.query('SELECT user_id FROM public.studyflow_snapshots LIMIT 0');return [];}
  const s=await session(client,req);
  const owner=url.searchParams.get('user_id');if(owner&&owner!==`eq.${s.user_id}`)throw error(403,'不能访问其他用户的数据');
  if(path==='/rest/v1/studyflow_snapshots'){
   if(method==='GET')return (await client.query('SELECT payload,updated_at::text FROM public.studyflow_snapshots WHERE user_id=$1',[s.user_id])).rows;
   if(method==='POST'||method==='PATCH'){
    const payload=body.payload;
    if(!payload||!['tasks','notes','sessions','checkins'].every(k=>Array.isArray(payload[k]))||Buffer.byteLength(JSON.stringify(payload))>8000000)throw error(400,'学习快照无效或超过8MB');
    if(method==='POST'){
     if(body.user_id!==s.user_id)throw error(403,'不能替其他用户写入数据');
     const rows=(await client.query('INSERT INTO public.studyflow_snapshots(user_id,payload) VALUES($1,$2) ON CONFLICT(user_id) DO NOTHING RETURNING updated_at::text',[s.user_id,payload])).rows;
     if(rows.length)await recordPlanWrite(client,s.user_id,payload);return rows;
    }
    const observed=url.searchParams.get('updated_at');
    if(!observed?.startsWith('eq.')||!Number.isFinite(Date.parse(observed.slice(3))))throw error(400,'缺少有效的同步版本');
    const rows=(await client.query('UPDATE public.studyflow_snapshots SET payload=$1 WHERE user_id=$2 AND updated_at=$3::timestamptz RETURNING updated_at::text',[payload,s.user_id,observed.slice(3)])).rows;
    if(rows.length)await recordPlanWrite(client,s.user_id,payload);return rows;
   }
  }
  if(['/rest/v1/studyflow_plan_revisions','/rest/v1/studyflow_agent_tool_runs'].includes(path)&&method==='GET'){
   const revisions=path.endsWith('studyflow_plan_revisions'),cursorName=revisions?'before_version':'before_id';
   const limit=url.searchParams.get('limit')??'30',cursor=url.searchParams.get(cursorName);
   if(!/^[1-9][0-9]{0,2}$/.test(limit)||Number(limit)>100||cursor!==null&&(!/^[1-9][0-9]{0,15}$/.test(cursor)))throw error(400,'分页参数无效');
   return (await client.query(revisions?
    'SELECT user_id,version::text,content,created_at::text FROM public.studyflow_plan_revisions WHERE user_id=$1 AND ($2::bigint IS NULL OR version<$2) ORDER BY version DESC LIMIT $3':
    'SELECT id::text,user_id,idempotency_key,request_id,name,status,source,reason_code,occurred_at::text,created_at::text FROM public.studyflow_agent_tool_runs WHERE user_id=$1 AND ($2::bigint IS NULL OR id<$2) ORDER BY id DESC LIMIT $3',[s.user_id,cursor,Number(limit)])).rows;
  }
  if(path==='/rest/v1/studyflow_snapshot_history'&&method==='GET'){
   const id=url.searchParams.get('id');
   if(id){if(!/^eq\.[1-9][0-9]{0,15}$/.test(id))throw error(400,'历史编号无效');return (await client.query('SELECT payload,created_at::text FROM public.studyflow_snapshot_history WHERE user_id=$1 AND id=$2',[s.user_id,id.slice(3)])).rows;}
   return (await client.query('SELECT id::text,created_at::text FROM public.studyflow_snapshot_history WHERE user_id=$1 ORDER BY id DESC LIMIT 30',[s.user_id])).rows.map(r=>({...r,id:Number(r.id)}));
  }
  if(path==='/rest/v1/rpc/studyflow_square'&&method==='POST'){
   await client.query("SELECT set_config('studyflow.user_id',$1,true)",[s.user_id]);
   return (await one(client,'SELECT public.studyflow_square($1,$2::jsonb) AS result',[body.p_action,body.p_input])).result;
  }
  throw error(404,'接口不存在');
 }
 return async(req,res)=>{
  res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  // WebViews use native transport. Browser callers must be explicitly same-origin.
  const origin=req.headers.origin;
  if(origin&&origin!==config.publicURL){res.writeHead(403);res.end(JSON.stringify({error_description:'此来源不允许访问'}));return;}
  try{
   const url=new URL(req.url,config.publicURL);rateLimit(req,url.pathname);const body=await readBody(req);
   const result=await transaction(pool,client=>dispatch(client,req,url,body));
   if(result?.mail){void Promise.resolve().then(()=>sendMail(result.mail)).catch(()=>logger.error('StudyFlow mail delivery failed'));res.end('{}');}
   else res.end(JSON.stringify(result));
  }catch(e){
   if(res.destroyed||res.headersSent){res.destroy();return;}
   const status=e.status||(['23505','23503','23514','22P02','P0001'].includes(e.code)?400:503);
   const message=e.status||e.code==='P0001'?e.message:e.code==='42P01'?'服务器数据库尚未初始化，请执行建表脚本':'服务器暂时无法处理请求，请稍后重试';
   if(status>=500)logger.error('StudyFlow backend request failed:',String(e.code||'internal'));
   res.writeHead(status);res.end(JSON.stringify({error_code:e.status?e.code:'server_error',error_description:message}));
  }
 };
}
