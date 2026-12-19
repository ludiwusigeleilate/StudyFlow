'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../dist');

(async()=>{
 let server,browser;
 try{
  server=http.createServer((request,response)=>{
   const pathname=new URL(request.url,'http://localhost').pathname,target=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
   if(!target.startsWith(root+path.sep)){response.writeHead(403);response.end();return;}
   try{response.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'})[path.extname(target)]||'application/octet-stream');response.end(fs.readFileSync(target));}catch{response.writeHead(404);response.end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  browser=await chromium.launch({headless:true,args:['--no-sandbox'],executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
  const origin=`http://127.0.0.1:${server.address().port}`;
  for(const mobile of [false,true])for(const scenario of ['requires-login','restore-success','restore-failure','save-failure','delete-busy']){
   const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1360,height:900},isMobile:mobile,hasTouch:mobile});
   await context.addInitScript({content:`(${require('./ui-fixture.cjs').toString()})();
    const state=window.__ui.get();state.page='account';state.settings.onboardingVersion=2;localStorage.setItem('studyflow-ui-fixture',JSON.stringify(state));
    window.studyflowDesktop.loadData=async()=>({ok:true,data:state,workspaceId:'ui-account'});
    ${mobile?"window.studyflowDesktop.platform='mobile';":''}
    const probe=window.__account={signouts:0,restores:0,deletions:0,statusReads:0};
    window.studyflowDesktop.cloudStatus=async()=>{probe.statusReads++;return {configured:true,managed:true,canRestore:true,requiresLogin:${scenario!=='delete-busy'},user:localStorage.getItem('account-signedout')?null:{id:'user123',email:'fixture@example.org'},workspace:{kind:'account',workspaceId:'ui-account'}};};
    window.studyflowDesktop.cloudRestore=async()=>{probe.restores++;return new Promise(resolve=>probe.finishRestore=resolve);};
    window.studyflowDesktop.cloudSignOut=async()=>{probe.signouts++;if(probe.holdSignout)await new Promise(resolve=>probe.finishSignout=resolve);localStorage.setItem('account-signedout','true');return {ok:true};};
    window.studyflowDesktop.cloudDeleteAccount=async()=>{probe.deletions++;return new Promise(resolve=>probe.finishDelete=resolve);};
    const save=window.studyflowDesktop.saveData;window.studyflowDesktop.saveData=async(...args)=>{if(probe.holdSave)return new Promise(resolve=>probe.finishSave=resolve);return save(...args);};
   `});
   const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
   page.on('dialog',dialog=>dialog.accept());
   console.log(`CHECK ${mobile?'mobile':'desktop'} account UI: ${scenario}`);
   await page.goto(origin,{waitUntil:'domcontentloaded'});if(mobile){await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'我的',exact:true}).click();await page.getByRole('button',{name:/账号与同步/}).click();}await page.getByRole('heading',{name:'账号中心',exact:true}).waitFor();
   await page.waitForFunction(()=>window.__account.statusReads>0);
   async function expectSignedOut(){
    await page.waitForFunction(()=>localStorage.getItem('account-signedout')==='true');
    if(mobile){
     await page.getByRole('heading',{name:'今日总览',exact:true}).waitFor();
     await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'我的',exact:true}).click();
     await page.getByRole('button',{name:/账号与同步/}).click();
    }
    await page.getByRole('heading',{name:'登录 StudyFlow',exact:true}).waitFor();
   }
   const signout=page.getByRole('button',{name:'退出登录',exact:true});
   await signout.waitFor({timeout:2500});
   assert(await signout.isEnabled(),`${scenario}: local identity can be signed out`);
   if(scenario==='requires-login'){
    await signout.click();await expectSignedOut();
    assert.equal(await signout.count(),0,'signed out account has no stale local identity');
   }else if(scenario.startsWith('restore-')){
    await page.evaluate(()=>window.__account.holdSignout=true);
    await page.getByRole('button',{name:'重新尝试恢复上次登录',exact:true}).click();
    await page.waitForFunction(()=>window.__account.restores===1);
    assert(await signout.isEnabled(),'local signout can interrupt pending restore');
    await signout.click();await page.waitForFunction(()=>window.__account.signouts===1);
    const reads=await page.evaluate(()=>window.__account.statusReads);
    await page.evaluate(success=>window.__account.finishRestore(success?{ok:true}:{ok:false,error:'fixture stale restore failure'}),scenario==='restore-success');
    await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,0)));
    assert.equal(await page.evaluate(()=>window.__account.statusReads),reads,'late restore does not refresh account state');
    assert(await signout.isDisabled(),'late restore cannot release pending signout busy state');
    assert(!(await page.locator('body').innerText()).includes('fixture stale restore failure'),'obsolete restore error is suppressed');
    await page.evaluate(()=>window.__account.finishSignout());
    await expectSignedOut();assert.equal(await signout.count(),0);
   }else if(scenario==='save-failure'){
    await page.evaluate(()=>{window.__account.holdSave=true;const before=window.__ui.get(),snapshot=structuredClone(before);snapshot.tasks[0].title+=' pending save';window.__ui.emit({workspaceId:'ui-account',before,snapshot});});
    await page.waitForFunction(()=>!!window.__account.finishSave);
    await signout.click();assert.equal(await page.evaluate(()=>window.__account.signouts),0,'local saves finish before changing account');
    await page.evaluate(()=>window.__account.finishSave({ok:false,error:'fixture SQLite save failure'}));
    await page.getByText('SQLite 保存失败：fixture SQLite save failure',{exact:false}).first().waitFor();
    assert.equal(await page.evaluate(()=>window.__account.signouts),0,'failed SQLite flush forbids signout');
   }else{
    await page.getByRole('button',{name:'注销账号并删除云端数据…',exact:true}).click();
    await page.getByLabel('邮箱验证码',{exact:true}).fill('123456');
    await page.getByLabel('输入完整账号邮箱以确认',{exact:true}).fill('fixture@example.org');
    await page.getByRole('button',{name:'永久注销账号和云端数据',exact:true}).click();
    await page.waitForFunction(()=>window.__account.deletions===1);
    assert(await signout.isDisabled(),'irreversible account deletion cannot be interrupted');
    await signout.dispatchEvent('click');assert.equal(await page.evaluate(()=>window.__account.signouts),0,'action guard also rejects signout during deletion');
    await page.evaluate(()=>window.__account.finishDelete({ok:false,error:'fixture deletion stopped'}));
   }
   assert.deepEqual(errors,[],`${mobile?'mobile':'desktop'} ${scenario}: no browser errors`);
   console.log(`PASS ${mobile?'mobile':'desktop'} account UI: ${scenario}`);await context.close();
  }
 }finally{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
