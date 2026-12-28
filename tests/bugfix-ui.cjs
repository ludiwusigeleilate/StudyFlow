'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../dist');
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname,target=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
 if(!target.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
 try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'})[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));}catch{res.writeHead(404);res.end();}
});
(async()=>{let browser;try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined,args:['--no-sandbox']});
 for(const mobile of [false,true]){
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1360,height:860},isMobile:mobile,hasTouch:mobile,timezoneId:'Asia/Shanghai'});
  await context.addInitScript(require('./ui-fixture.cjs'));
  await context.addInitScript(isMobile=>{
   if(isMobile)window.studyflowDesktop.platform='mobile';
   const load=window.studyflowDesktop.loadData;
   window.studyflowDesktop.loadData=async()=>{
    const result=await load();result.data.settings.onboardingVersion=2;result.data.settings.examToolsEnabled=true;if(localStorage.getItem('bugfix-seeded'))return result;
    localStorage.setItem('bugfix-seeded','1');
    const day=new Date().toLocaleDateString('sv-SE');
    result.data.page='focus';result.data.profile.examYear=2027;
    result.data.tasks=[{...result.data.tasks[0],id:7,title:'旧任务',actual:15},{...result.data.tasks[1],id:8,title:'新任务',due:day}];
    result.data.sessions=[{id:1,taskId:7,subject:'408',date:day,minutes:25},{id:2,taskId:99,subject:'数学',date:day,minutes:10}];
    result.data.focusDraft={taskId:99,subject:'数学',status:'idle',segments:[]};return result;
   };
   window.__ui.widgetCount=0;
   window.studyflowDesktop.widgetStatus=async()=>({available:true,supported:true,installedCount:window.__ui.widgetCount});
   window.studyflowDesktop.widgetOpen=async()=>({ok:true,requested:true,installedCount:0,message:'已向系统请求添加，请在系统弹窗中确认。若无弹窗，请长按桌面添加 StudyFlow。'});
  },mobile);
  const page=await context.newPage(),errors=[];page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const select=page.getByLabel('选择今天的任务');
  async function openFocus(){
   if(mobile){
    await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'学习',exact:true}).click();
    await page.locator('.learning-hub').getByRole('button',{name:'专注计时'}).click();
   }
   await select.waitFor();
  }
  await openFocus();
  assert.equal(await select.inputValue(),'7');assert.equal(await select.locator('option[value="99"]').count(),0);
  await page.getByRole('button',{name:'删除当前任务',exact:true}).click();await page.getByRole('button',{name:'确定删除',exact:true}).click();
  await page.waitForFunction(()=>!window.__ui.get().tasks.some(t=>t.id===7));assert.equal(await select.inputValue(),'8');
  assert.equal(await page.evaluate(()=>window.__ui.get().sessions.length),2,'task deletion keeps history');
  await page.getByRole('button',{name:'撤销删除',exact:true}).click();await select.selectOption('7');
  await page.locator('.focus-records summary').click();
  await page.getByRole('button',{name:'删除专注记录：旧任务',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().sessions.length===1);
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.find(t=>t.id===7).actual),0);
  await page.getByRole('button',{name:'撤销删除',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().sessions.length===2);
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.find(t=>t.id===7).actual),15,'undo restores exact clamped actual minutes');
  await page.getByRole('button',{name:'删除专注记录：数学 已删除的任务',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().sessions.length===1);await page.reload();await openFocus();
  assert.equal(await page.evaluate(()=>window.__ui.get().sessions.length),1,'deletion survives restart');
  assert.equal(await page.getByRole('button',{name:'撤销删除',exact:true}).count(),0,'reload clears undo records');
  if(mobile)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'我的',exact:true}).click();
  else{
   await page.getByRole('button',{name:'个人菜单',exact:true}).click();
   await page.getByRole('button',{name:'全部设置',exact:true}).click();
  }
  await page.locator('#settings-profile>summary').click();
  await page.locator('.profile-basic>summary').click();
  const year=page.getByLabel('考研年份（招生年份）',{exact:true});await year.waitFor();
  assert.equal(await page.locator('.profile-basic input[type=date]').count(),0,'manual exam date is removed');
  await year.fill('2028');await page.getByRole('button',{name:'保存个人资料',exact:true}).click();await page.waitForFunction(()=>window.__ui.get().examDate==='2027-12-25'&&window.__ui.get().examDateEstimated===true);
  await page.getByText('预计 2027-12-25 至 2027-12-26',{exact:true}).waitFor();
  const tasksBeforeAnnouncement=await page.evaluate(()=>window.__ui.get().tasks);
  // Synthetic future announcement: prove that a newly published year updates
  // both the saved countdown and the already-open settings view.
  await page.evaluate(()=>{window.studyflowDesktop.examCalendar=async()=>({ok:true,record:{year:2028,date:'2027-12-18',endDate:'2027-12-19',source:'https://yz.chsi.com.cn/yzwb/',checkedAt:'2027-09-01'}});});
  await page.getByRole('button',{name:'联网更新考试日期',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().examDate==='2027-12-18');await page.getByText('2027-12-18 至 2027-12-19',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.__ui.get().examDateEstimated),false);
  assert.deepEqual(await page.evaluate(()=>window.__ui.get().tasks),tasksBeforeAnnouncement,'official date update never moves existing tasks');
  await year.fill('2027');await page.getByRole('button',{name:'保存个人资料',exact:true}).click();await page.waitForFunction(()=>window.__ui.get().examDate==='2026-12-19');
  await page.evaluate(()=>{window.studyflowDesktop.examCalendar=async()=>({ok:false,error:'离线测试：保留已核验日期'});});
  await page.getByRole('button',{name:'联网更新考试日期',exact:true}).click();await page.getByText('离线测试：保留已核验日期',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.get().examDate),'2026-12-19');
  await page.evaluate(()=>{window.studyflowDesktop.examCalendar=async()=>({ok:true,record:{year:2027,date:'2026-12-19',endDate:'2026-12-20',source:'https://yz.chsi.com.cn/yzwb/',checkedAt:'2026-10-28'}});});
  await page.getByRole('button',{name:'联网更新考试日期',exact:true}).click();await page.getByText('已联网核对官方公告。',{exact:true}).waitFor();
  await page.screenshot({path:path.resolve(__dirname,`../test-results/bugfix-${mobile?'mobile':'desktop'}.png`),fullPage:true});
  if(mobile){await page.getByRole('button',{name:'添加小组件',exact:true}).click();await page.getByRole('status').filter({hasText:'系统弹窗'}).waitFor();
   await page.evaluate(()=>window.__ui.widgetCount=1);
   await page.getByRole('button',{name:'检查添加结果'}).click({timeout:1500});
   await page.getByText('桌面已添加小组件。',{exact:true}).waitFor();
   assert.equal(await page.getByText(/系统弹窗/).count(),0);
  }
  assert.deepEqual(errors,[]);await context.close();
 }
 console.log('PASS bugfix UI desktop/mobile: task and orphan-history deletion, exact undo, persistence, year-only official dates and refresh');
}finally{await browser?.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);process.exitCode=1;});
