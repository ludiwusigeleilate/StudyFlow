import {randomBytes,createHash,createHmac,timingSafeEqual,scrypt as scryptCallback} from 'node:crypto';
import {promisify} from 'node:util';
const scrypt=promisify(scryptCallback);
export const opaqueToken=()=>randomBytes(32).toString('base64url');
export const digest=value=>createHash('sha256').update(value).digest('hex');
export async function hashPassword(password){const salt=randomBytes(16).toString('hex');return `scrypt:${salt}:${(await scrypt(password,salt,64)).toString('hex')}`;}
export async function verifyPassword(password,encoded){
 const [method,salt,hex]=String(encoded).split(':');
 if(method!=='scrypt'||!(/^[a-f0-9]{32}$/).test(salt)||!(/^[a-f0-9]{128}$/).test(hex))return false;
 const actual=await scrypt(password,salt,64),expected=Buffer.from(hex,'hex');
 return expected.length===actual.length&&timingSafeEqual(actual,expected);
}
export function signAccess(userId,sessionId,config){
 const head=Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url');
 const body=Buffer.from(JSON.stringify({sub:userId,sid:sessionId,aud:config.publicURL,exp:Math.floor(Date.now()/1000)+900})).toString('base64url');
 const signature=createHmac('sha256',config.tokenSecret).update(head+'.'+body).digest('base64url');
 return head+'.'+body+'.'+signature;
}
export function verifyAccess(token,config){
 try{
  if(typeof token!=='string'||token.length>4000)throw Error();
  const parts=token.split('.');if(parts.length!==3||parts.some(p=>!p||!/^[A-Za-z0-9_-]+$/.test(p)))throw Error();
  const expected=createHmac('sha256',config.tokenSecret).update(parts[0]+'.'+parts[1]).digest(),actual=Buffer.from(parts[2],'base64url');
  if(actual.length!==expected.length||!timingSafeEqual(actual,expected))throw Error();
  const head=JSON.parse(Buffer.from(parts[0],'base64url')),claims=JSON.parse(Buffer.from(parts[1],'base64url'));
  if(head.alg!=='HS256'||claims.aud!==config.publicURL||!Number.isSafeInteger(claims.exp)||claims.exp<=Date.now()/1000||!uuid(claims.sub)||!uuid(claims.sid))throw Error();
  return claims;
 }catch{return null;}
}
export const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
