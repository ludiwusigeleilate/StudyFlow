'use strict';
// Allowlisted public payloads only. Never pass a study snapshot to the square.
function normalizeSquareCommand(action,input={}){
 const text=(value,max)=>typeof value==='string'?value.trim().slice(0,max+1):'';
 const id=value=>{if(!/^[1-9][0-9]{0,17}$/.test(String(value||'')))throw Error('动态编号无效');return String(value);};
 const key=value=>{if(!/^[a-f0-9-]{36}$/i.test(String(value||'')))throw Error('发布请求编号无效，请重新打开发布窗口');return String(value);};
 const content=(value,max)=>{const result=text(value,max);if(!result||result.length>max)throw Error(`内容需为 1～${max} 字`);return result;};
 const nickname=value=>{const result=text(value,24);if(!result||result.length>24||/[\r\n\x00-\x1f]/.test(result))throw Error('公开昵称需为 1～24 字');return result;};
 const avatar=value=>{if(!value)return '';if(typeof value!=='string'||value.length>120000||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(value))throw Error('公开头像无效或过大，请关闭头像分享后重试');return value;};
 if(action==='blocked')return {};
 if(action==='block'){
  if(input.confirmed!==true)throw Error('不支持未确认的屏蔽操作');
  if(typeof input.userId!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(input.userId)||typeof input.blocked!=='boolean')throw Error('屏蔽对象或状态无效');
  return {userId:input.userId,blocked:input.blocked};
 }
 if(action==='feed'){const filter=['all','checkin','mine'].includes(input.filter)?input.filter:'all';return {filter,...(input.before?{before:id(input.before)}:{})};}
 if(action==='publish'){
  const kind=input.kind==='checkin'?'checkin':input.kind==='progress'?'progress':null;if(!kind)throw Error('动态类型无效');
  const metrics={};for(const [field,max] of [['minutes',1440],['completed',9999]]){if(input.metrics?.[field]!==undefined){const value=input.metrics[field];if(!Number.isInteger(value)||value<0||value>max)throw Error('分享数据超出范围');metrics[field]=value;}}
  return {requestId:key(input.requestId),kind,body:content(input.body,600),nickname:nickname(input.nickname),avatar:avatar(input.avatar),metrics};
 }
 if(action==='like'){if(typeof input.liked!=='boolean')throw Error('鼓励状态无效');return {postId:id(input.postId),liked:input.liked};}
 if(action==='comments')return {postId:id(input.postId),...(input.before?{before:id(input.before)}:{})};
 if(action==='comment')return {postId:id(input.postId),requestId:key(input.requestId),body:content(input.body,200),nickname:nickname(input.nickname),avatar:avatar(input.avatar)};
 if(action==='delete')return {target:input.target==='comment'?'comment':'post',id:id(input.id)};
 if(action==='report'){if(!['广告骚扰','不当内容','泄露隐私','其他'].includes(input.reason))throw Error('请选择举报原因');return {target:input.target==='comment'?'comment':'post',id:id(input.id),reason:input.reason};}
 throw Error('不支持的广场操作');
}
module.exports={normalizeSquareCommand};
