'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist');
const server=http.createServer((req,res)=>{const part=new URL(req.url,'http://local').pathname,target=path.resolve(root,'.'+(part==='/'?'/index.html':part));if(!target.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'})[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));}catch{res.writeHead(404);res.end();}});
(async()=>{let browser;try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
 for(const mobile of [false,true])for(const url of ['http://192.0.2.1','https://study.example.com']){
  const context=await browser.newContext({viewport:{width:mobile?390:1360,height:900},isMobile:mobile,hasTouch:mobile});
  await context.addInitScript(require('./ui-fixture.cjs'));
  await context.addInitScript(({isMobile,url})=>{
   if(isMobile)window.studyflowDesktop.platform='mobile';
   const load=window.studyflowDesktop.loadData;window.studyflowDesktop.loadData=async()=>{const result=await load();result.data.page='account';return result;};
   window.__server={};window.studyflowDesktop.cloudStatus=async()=>({provider:'postgres',configured:true,managed:true,user:localStorage.getItem('sync-test')?{id:'user123',email:'fixture@example.org'}:null,connection:{url},capabilities:{emailConfirmation:'none',passwordRecovery:'email-link',passwordManagement:false,accountDeletion:false}});
   window.studyflowDesktop.configureCloud=async value=>{window.__server.config=value;return {ok:false,error:'模拟停止保存以保持当前测试页面'};};
   window.studyflowDesktop.cloudSignUp=async value=>{window.__server.signup=value;return {ok:false,error:'模拟停止注册以保持当前测试页面'};};
   window.studyflowDesktop.cloudRecoveryCode=async value=>{window.__server.recovery=value;return {ok:true,message:'如果邮箱已注册，已请求发送重置邮件'};};
  },{isMobile:mobile,url});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(`http://127.0.0.1:${server.address().port}/`);const guide=page.getByRole('dialog',{name:'互动使用指引'});if(await guide.isVisible().catch(()=>false))await guide.getByRole('button',{name:'不再提示'}).click();if(mobile){await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'我的',exact:true}).click();await page.getByRole('button',{name:/账号与同步/}).click();}await page.getByRole('heading',{name:'账号中心',exact:true}).waitFor();
  assert.equal(await page.getByText('云端连接需要 VPN，本地学习可离线使用',{exact:true}).count(),0);
  await page.getByText('使用内置学习服务器',{exact:true}).waitFor();
  await page.locator('.account-connection>summary').click();
  assert.equal(await page.getByLabel('云端连接方式',{exact:true}).count(),0);
  assert.equal(await page.getByLabel('学习服务器地址',{exact:true}).count(),0);
  assert.equal(await page.getByLabel('Supabase 客户端公钥',{exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'保存连接设置',exact:true}).count(),0);
  assert((await page.locator('.account-connection').innerText()).includes(url),'server address follows active connection');
  assert.equal(await page.locator('.cloud-network-notice').getByText(/未加密/).count(),Number(url.startsWith('http:')));
  assert.equal(await page.evaluate(()=>window.__server.config),undefined);
  await page.getByRole('button',{name:'注册',exact:true}).click();assert.equal(await page.getByLabel('邮箱验证码',{exact:true}).count(),0);
  await page.getByLabel('邮箱',{exact:true}).fill('test@example.com');await page.getByLabel('密码',{exact:true}).fill('testing-password');await page.getByLabel('确认密码',{exact:true}).fill('testing-password');await page.getByRole('button',{name:'注册账号',exact:true}).click();await page.waitForFunction(()=>!!window.__server.signup);
  assert.equal(await page.evaluate(()=>window.__server.signup.verificationCode),undefined);
  await page.getByRole('button',{name:'忘记密码',exact:true}).click();await page.getByLabel('注册邮箱',{exact:true}).fill('test@example.com');await page.getByRole('button',{name:'发送重置密码邮件',exact:true}).click();await page.waitForFunction(()=>!!window.__server.recovery);
  if(url.startsWith('https:')){
   await page.evaluate(()=>localStorage.setItem('sync-test','1'));
   await page.reload();
   if(mobile){await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'我的',exact:true}).click();await page.getByRole('button',{name:/账号与同步/}).click();}
   await page.getByRole('heading',{name:'欢迎回来'}).waitFor({timeout:5000});
   const notify=remote=>page.evaluate(remote=>window.__ui.emit({workspaceId:'ui-account',status:{state:'conflict',conflicts:[
    {key:'tasks:1:remainingMinutes',label:'学习任务 · 数学 · remainingMinutes',local:60,remote},
    {key:'tasks:2:title',label:'学习任务 · 英语 · title',local:'单词',remote:'阅读'}
   ]}}),remote);
   await notify(75);
   const submit=page.getByRole('button',{name:'合并已选版本'});
   await submit.waitFor({timeout:4000});
   assert(await submit.isDisabled());
   const options=page.locator('.conflict-choice input');
   await options.nth(1).check();await options.nth(2).check();
   assert(await submit.isEnabled());
   await notify(85);
   assert(await submit.isDisabled());
   assert.equal(await options.nth(1).isChecked(),false);
   assert.equal(await options.nth(2).isChecked(),true);
   assert((await page.locator('.account-conflicts').innerText()).includes('85 分钟'));
   await options.nth(1).check();await submit.click();
   await page.waitForFunction(()=>!!window.__ui.resolutions);
   assert.deepEqual(await page.evaluate(()=>window.__ui.resolutions),{'tasks:1:remainingMinutes':'remote','tasks:2:title':'local'});
  }
  assert(await page.locator('.content-container').evaluate(el=>el.scrollWidth<=el.clientWidth+1));assert.deepEqual(errors,[]);await context.close();
 }
 console.log('PASS PostgreSQL account UI: desktop/mobile server URL, no DB credentials, direct signup, reset mail and domestic connection notice');
}finally{await browser?.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);process.exitCode=1;});
