'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist'),shots=path.resolve(__dirname,'../test-results/agent');
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname,target=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
 if(!target.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
 try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'})[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));}catch{res.writeHead(404);res.end();}
});
(async()=>{let browser;try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH});
 for(const mobile of [false,true]){
 const context=await browser.newContext({viewport:{width:mobile?390:1360,height:900},isMobile:mobile,hasTouch:mobile});await context.addInitScript({content:`(${require('./ui-fixture.cjs').toString()})();
   const state=window.__ui.get();state.settings.onboardingVersion=2;window.studyflowDesktop.saveData(state);
   ${mobile?"window.studyflowDesktop.platform='mobile';":''}`});const page=await context.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.getByRole('heading',{name:'今日总览',exact:true}).waitFor();if(mobile)await page.getByRole('button',{name:'新建任务',exact:true}).tap();else await page.keyboard.press('Control+n');
  await page.getByRole('dialog',{name:'创建任务',exact:true}).waitFor();
  await page.getByLabel('任务名称',{exact:true}).fill('依赖测试练习');
  await page.locator('.task-constraints-editor>summary').click();
  await page.getByLabel('预计剩余工作量（分钟）',{exact:true}).fill('35');
  await page.getByLabel('完成标准',{exact:true}).fill('独立完成练习并复盘');
  await page.getByLabel('前置任务',{exact:true}).selectOption(['1']);
  await page.getByRole('button',{name:'创建任务',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().tasks.some(task=>task.title==='依赖测试练习'));const task=await page.evaluate(()=>window.__ui.get().tasks.find(task=>task.title==='依赖测试练习'));
  assert.deepEqual(task.dependsOn,[1]);
  assert.equal(task.remainingMinutes,35);
  assert.equal(task.completionCriteria,'独立完成练习并复盘');
  await page.reload();
  await page.getByRole('heading',{name:'今日总览',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.find(task=>task.title==='依赖测试练习').remainingMinutes),35);await context.close();
 }
 console.log('PASS task constraints UI: desktop/mobile dependency selection, manual remaining work, completion criteria and reload');
}finally{await browser?.close();await new Promise(r=>server.close(r));}})().catch(error=>{console.error(error);process.exitCode=1;});
