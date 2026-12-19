'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist'),shots=path.resolve(__dirname,'../test-results/overdue');
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname;
 const target=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
 if(!target.startsWith(root+path.sep)){res.writeHead(403);return res.end();}
 try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'})[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));}catch{res.writeHead(404);res.end();}
});
(async()=>{let browser;try{
 fs.mkdirSync(shots,{recursive:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
 for(const mobile of [false,true])for(const theme of ['light','dark']){
  const context=await browser.newContext({viewport:mobile?{width:360,height:800}:{width:1360,height:900},isMobile:mobile,hasTouch:mobile,timezoneId:'Asia/Shanghai'});
  await context.addInitScript({content:`(${require('./ui-fixture.cjs').toString()})();
   const initial=window.__ui.get();initial.page='plan';initial.theme=${JSON.stringify(theme)};
   if(!initial.tasks.some(t=>t.id===11))initial.tasks.push({...initial.tasks[1],id:11,title:'待调整数学章节',subject:'数学',minutes:90}, {...initial.tasks[1],id:12,title:'已经开始的任务',actual:10}, {...initial.tasks[1],id:13,title:'固定逾期课',start:'08:00',end:'08:45'});
   localStorage.setItem('studyflow-ui-fixture',JSON.stringify(initial));
   window.studyflowDesktop.saveData(initial);
   const load=window.studyflowDesktop.loadData;window.studyflowDesktop.loadData=async()=>{const r=await load();r.data.page='plan';r.data.settings.onboardingVersion=2;r.data.theme=${JSON.stringify(theme)};return r;};
   ${mobile?"window.studyflowDesktop.platform='mobile';":''}
   window.studyflowDesktop.workspaceCheckpoint=async()=>window.__ui.failCheckpoint?{ok:false}:{ok:true};
  `});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);if(mobile)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'计划',exact:true}).tap();await page.getByRole('heading',{name:'计划与日历',exact:true}).waitFor();
  await page.locator('.plan-tools>summary').click();const recovery=page.locator('.overdue-recovery');
  const date=await page.evaluate(()=>{const d=new Date();d.setDate(d.getDate()+1);return d.toLocaleDateString('sv-SE');});
  await recovery.getByLabel('每日时间缓冲',{exact:true}).selectOption('20');
  await page.waitForFunction(()=>window.__ui.get().settings.planningBufferPercent===20);
  assert.equal(await recovery.getByLabel('调整逾期任务 已经开始的任务',{exact:true}).count(),0);
  assert.equal(await recovery.getByLabel('调整逾期任务 固定逾期课',{exact:true}).count(),0);
  const original=await page.evaluate(()=>window.__ui.get().tasks);
  await recovery.getByLabel('调整逾期任务 待调整数学章节',{exact:true}).check();
  await recovery.getByLabel('调整方式',{exact:true}).selectOption('shrink');await recovery.getByLabel('逾期调整日期',{exact:true}).fill(date);
  await recovery.getByRole('button',{name:'预览逾期调整',exact:true}).click();await recovery.getByRole('region',{name:'逾期调整预览'}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.__ui.get().tasks),original,'preview never writes');
  await recovery.getByText(/剩余 60 分钟保留在/).waitFor();
  await recovery.getByRole('region',{name:'逾期调整预览'}).scrollIntoViewIfNeeded();assert(await page.locator('.content-container').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.screenshot({path:path.join(shots,`${mobile?'mobile':'desktop'}-${theme}-preview.png`),fullPage:true});
  await recovery.getByRole('button',{name:'确认逾期调整',exact:true}).click();
  await recovery.getByRole('status').filter({hasText:'已调整 1 项'}).waitFor();
  const split=await page.evaluate(()=>window.__ui.get().tasks.filter(t=>t.title==='待调整数学章节'));
  assert.equal(split.length,2);assert.equal(split.reduce((s,t)=>s+t.minutes,0),90);assert(split.every(t=>t.start&&t.due>=date));
  await recovery.getByRole('button',{name:'撤销上次逾期调整',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().tasks.find(t=>t.id===11).minutes===90);
  assert.deepEqual(await page.evaluate(()=>window.__ui.get().tasks),original);
  await recovery.getByLabel('调整逾期任务 待调整数学章节',{exact:true}).check();await recovery.getByLabel('调整方式',{exact:true}).selectOption('defer');
  await recovery.getByRole('button',{name:'预览逾期调整',exact:true}).click();
  await page.evaluate(()=>{const before=window.__ui.get(),snapshot=JSON.parse(JSON.stringify(before));snapshot.tasks.find(t=>t.id===11).title='另一端更新的章节';window.__ui.emit({workspaceId:'ui-account',before,snapshot});});
  await recovery.getByRole('button',{name:'确认逾期调整',exact:true}).click();await recovery.getByRole('alert').filter({hasText:'变化'}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.find(t=>t.id===11).due),original.find(t=>t.id===11).due);
  await recovery.getByRole('button',{name:'预览逾期调整',exact:true}).click();await recovery.getByRole('button',{name:'确认逾期调整',exact:true}).click();
  await page.waitForFunction(date=>window.__ui.get().tasks.find(t=>t.id===11).due===date,date);
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.find(t=>t.id===11).start),'');
  await recovery.getByRole('button',{name:'撤销上次逾期调整',exact:true}).click();
  await page.waitForFunction(date=>window.__ui.get().tasks.find(t=>t.id===11).due<date,date);
  await recovery.getByLabel('调整逾期任务 另一端更新的章节',{exact:true}).check();await recovery.getByLabel('调整方式',{exact:true}).selectOption('reschedule');
  await recovery.getByRole('button',{name:'预览逾期调整',exact:true}).click();await page.evaluate(()=>{window.__ui.failCheckpoint=true;});
  await recovery.getByRole('button',{name:'确认逾期调整',exact:true}).click();await recovery.getByRole('alert').filter({hasText:'备份'}).waitFor();
  await page.evaluate(()=>{window.__ui.failCheckpoint=false;});await recovery.getByRole('button',{name:'确认逾期调整',exact:true}).click();
  await page.waitForFunction(()=>!!window.__ui.get().tasks.find(t=>t.id===11).start);
  await page.reload();if(mobile)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'计划',exact:true}).tap();await page.getByRole('heading',{name:'计划与日历',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.get().settings.planningBufferPercent),20);assert.deepEqual(errors,[]);
  await context.close();
 }
 console.log('PASS overdue UI: desktop/mobile light/dark, buffer, preview, split preservation, undo, defer, stale rejection, checkpoint failure and restart');
}finally{await browser?.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);process.exitCode=1;});
