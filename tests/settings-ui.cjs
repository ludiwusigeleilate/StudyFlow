'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist');
const server=http.createServer((req,res)=>{const target=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/^\/$/,'/index.html'));if(!target.startsWith(root+path.sep)){res.writeHead(403).end();return;}try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'})[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));}catch{res.writeHead(404).end();}});
(async()=>{let browser;try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
 for(const width of [1440,390]){
  const context=await browser.newContext({viewport:{width,height:1000},isMobile:width<600,hasTouch:width<600});await context.addInitScript(require('./ui-fixture.cjs'));
  await context.addInitScript(()=>{const state=window.__ui.get();state.page='settings';state.examDate='2026-12-20';state.profile.examYear=2027;state.settings={...state.settings,examToolsEnabled:false,onboardingDismissed:true};window.studyflowDesktop.saveData(state);if(innerWidth<600)window.studyflowDesktop.platform='mobile';});
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));await page.goto(`http://127.0.0.1:${server.address().port}/`);if(width<600)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'我的',exact:true}).click();
  const toggle=page.getByLabel('显示考研工具',{exact:true});await toggle.waitFor();assert.equal(await toggle.isChecked(),false);
  assert.equal(await page.locator('details.exam-preparation-guide').count(),0,'exam tools are hidden by default');
  const originalDate=await page.evaluate(()=>window.__ui.get().examDate);await toggle.check();await page.getByRole('button',{name:'保存考研工具设置',exact:true}).click();await page.waitForFunction(()=>window.__ui.get().settings.examToolsEnabled===true);assert.equal(await toggle.isChecked(),true);assert.equal(await page.locator('details.exam-preparation-guide').count(),1,'exam preparation content appears when enabled');
  const enabledDate=await page.evaluate(()=>window.__ui.get().examDate);assert(enabledDate,'enabling the tools resolves the stored admission year');
  await toggle.uncheck();await page.getByRole('button',{name:'保存考研工具设置',exact:true}).click();await page.waitForFunction(()=>window.__ui.get().settings.examToolsEnabled===false);assert.equal(await page.locator('details.exam-preparation-guide').count(),0);
  const saved=await page.evaluate(()=>window.__ui.get());assert.equal(saved.settings.examToolsEnabled,false);assert.equal(saved.examDate,enabledDate,'hiding the tools keeps the last exam date');assert(originalDate,'the existing exam date remains in storage');assert.equal(saved.profile.examYear,2027,'hiding tools does not erase exam data');assert.deepEqual(errors,[]);await context.close();
 }
 console.log('PASS settings UI: optional exam tools toggle persists on desktop/mobile without deleting old data');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}})().catch(error=>{console.error(error);process.exitCode=1;});
