export function readConfig(env=process.env){
 const publicURL=new URL(env.PUBLIC_URL||'http://192.0.2.1');
 if(publicURL.username||publicURL.password||publicURL.search||publicURL.hash||publicURL.pathname!=='/')throw Error('PUBLIC_URL 必须是服务器根地址');
 if(publicURL.protocol!=='https:'&&!(publicURL.protocol==='http:'&&['192.0.2.1','localhost','127.0.0.1','[::1]'].includes(publicURL.hostname)))throw Error('其他公网服务器必须使用 HTTPS');
 if(!/^[A-Za-z0-9_-]{43,}$/.test(env.TOKEN_SECRET||''))throw Error('请配置随机 TOKEN_SECRET（至少32字节，不能使用数据库密码）');
 const port=Number(env.PORT||3100);if(!Number.isInteger(port)||port<0||port>65535)throw Error('PORT 无效');
 return {publicURL:publicURL.origin,tokenSecret:env.TOKEN_SECRET,host:env.HOST||'127.0.0.1',port,trustProxy:env.TRUST_PROXY==='true',smtpReady:!!env.SMTP_HOST};
}
