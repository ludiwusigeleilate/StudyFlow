'use strict';
const fs=require('node:fs');
const net=require('node:net');

function validateUpdateFeed(input){
  if(input?.provider==='github'){
    const owner=String(input.owner||'').trim(),repo=String(input.repo||'').trim();
    if(/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37})$/.test(owner)&&
       /^[a-zA-Z0-9_.-]{1,100}$/.test(repo)&&!repo.startsWith('.'))
      return {configured:true,provider:'github',owner,repo,releaseChannel:'stable'};
    return {configured:false,error:'GitHub 更新源需要有效的仓库所有者和仓库名称'};
  }
  if(!input?.feedUrl)return {configured:false,error:'发布者尚未配置正式版本更新地址'};
  try{
    const url=new URL(input.feedUrl);
    if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||
       net.isIP(url.hostname)||url.hostname==='localhost'||!url.hostname.includes('.'))throw Error('地址不安全');
    if(input.releaseChannel&&input.releaseChannel!=='stable')throw Error('仅允许稳定更新通道');
    return {configured:true,provider:'generic',feedUrl:url.toString(),releaseChannel:'stable'};
  }catch{return {configured:false,error:'自动更新地址不正确，发布者必须使用固定的 HTTPS 地址'};}
}
function createUpdateService({configPath,autoUpdater,packaged=false}={}){
  let config={configured:false,error:'尚未配置自动更新'};
  let state='unavailable',lastCheck=null,error='',version=null;
  try{config=validateUpdateFeed(JSON.parse(fs.readFileSync(configPath,'utf8')));}
  catch{/* A missing publisher config disables automatic updating safely. */}
  const enabled=!!packaged&&config.configured&&!!autoUpdater;
  if(enabled){
    state='idle';
    autoUpdater.autoDownload=false;
    autoUpdater.autoInstallOnAppQuit=false;
    autoUpdater.allowPrerelease=false;
    autoUpdater.setFeedURL(config.provider==='github'
      ?{provider:'github',owner:config.owner,repo:config.repo}
      :{provider:'generic',url:config.feedUrl});
    autoUpdater.on('checking-for-update',()=>{state='checking';error='';});
    autoUpdater.on('update-available',info=>{state='available';version=String(info?.version||'');});
    autoUpdater.on('update-not-available',()=>{state='current';version=null;});
    autoUpdater.on('download-progress',()=>{state='downloading';});
    autoUpdater.on('update-downloaded',()=>{state='ready';});
    autoUpdater.on('error',err=>{state='error';error=String(err?.message||'网络连接异常').slice(0,160);});
  }
  const status=()=>({configured:enabled,state,lastCheck,error,
    version,reason:enabled?'':!packaged?'开发模式不使用在线更新':config.error});
  async function check(){
    if(!enabled)return {ok:false,error:status().reason};
    try{lastCheck=Date.now();state='checking';error='';await autoUpdater.checkForUpdates();return {ok:true,...status()};}
    catch(e){state='error';error=String(e.message).slice(0,160);return {ok:false,error};}
  }
  async function download(){
    if(!enabled||state!=='available')return {ok:false,error:'当前没有待下载的更新'};
    try{state='downloading';await autoUpdater.downloadUpdate();return {ok:true};}
    catch(e){state='error';error=String(e.message).slice(0,160);return {ok:false,error};}
  }
  function install(){
    if(!enabled||state!=='ready')return {ok:false,error:'更新尚未下载完成'};
    autoUpdater.quitAndInstall(false,true);
    return {ok:true};
  }
  return {status,check,download,install};
}
module.exports={validateUpdateFeed,createUpdateService};
