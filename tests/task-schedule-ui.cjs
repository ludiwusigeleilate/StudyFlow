'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist'),shots=path.resolve(__dirname,'../test-results/task-schedule');
const server=http.createServer((req,res)=>{
 const target=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/^\/$/,'/index.html'));
 if(!target.startsWith(root+path.sep)){res.writeHead(403).end();return;}
 try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'})[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));}catch{res.writeHead(404).end();}
});
(async()=>{let browser;try{
 fs.mkdirSync(shots,{recursive:true});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
 for(const width of [1440,390]){
  const context=await browser.newContext({viewport:{width,height:1000},isMobile:width<600,hasTouch:width<600,timezoneId:'Asia/Shanghai'});
  await context.addInitScript(require('./ui-fixture.cjs'));
  await context.addInitScript(()=>{
   const state=window.__ui.get();
   if(!state.settings.taskScheduleFixture){
    const day=offset=>{const date=new Date();date.setDate(date.getDate()+offset);return date.toLocaleDateString('sv-SE');};
    state.page='plan';state.mode='flex';state.settings={...state.settings,onboardingVersion:1,dailyBudget:360,taskScheduleFixture:true};
    state.selectedDate=day(1);state.examDate=day(30);state.goals=[];
    state.tasks=[{id:900,title:'已有第二天安排',subject:'408',minutes:60,actual:0,done:false,priority:'中',due:day(2),start:'10:00',end:'11:00'},{id:901,title:'历史已完成任务',subject:'408',minutes:30,actual:17,done:true,priority:'中',due:day(-1),start:'',end:''}];
    state.sessions=[{id:990,taskId:901,subject:'408',date:day(-1),minutes:17}];
    window.studyflowDesktop.saveData(state);
   }
   if(innerWidth<600)window.studyflowDesktop.platform='mobile';
  });
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);const guide=page.getByRole('dialog',{name:'互动使用指引'});if(await guide.isVisible().catch(()=>false))await guide.getByRole('button',{name:'不再提示'}).click();if(width<600)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'计划',exact:true}).click();else await page.getByRole('navigation',{name:'学习空间'}).getByRole('button',{name:'计划与日历',exact:true}).click();await page.getByRole('heading',{name:'计划与日历',exact:true}).waitFor();
  const baseline=await page.evaluate(()=>({sessions:window.__ui.get().sessions,task:window.__ui.get().tasks.find(t=>t.id===901)}));
  const dates=await page.evaluate(()=>[1,2].map(offset=>{const date=new Date();date.setDate(date.getDate()+offset);return date.toLocaleDateString('sv-SE');}));
  await page.getByRole('button',{name:'新建任务',exact:true}).click();
  let dialog=page.getByRole('dialog',{name:'创建任务',exact:true});
  await dialog.getByLabel('任务名称',{exact:true}).fill('跨天分段复习');await dialog.getByLabel('计划日期',{exact:true}).fill(dates[0]);
  await dialog.locator('.task-blocks-editor>summary').click();await dialog.getByRole('button',{name:'添加学习时段',exact:true}).click();
  let blocks=dialog.locator('.task-blocks-editor .form-grid');
  await blocks.nth(0).getByLabel('时段日期',{exact:true}).fill(dates[0]);await blocks.nth(0).getByLabel('开始',{exact:true}).fill('08:00');await blocks.nth(0).getByLabel('结束',{exact:true}).fill('08:30');
  await dialog.getByRole('button',{name:'添加学习时段',exact:true}).click();
  await blocks.nth(1).getByLabel('时段日期',{exact:true}).fill(dates[1]);await blocks.nth(1).getByLabel('开始',{exact:true}).fill('09:00');await blocks.nth(1).getByLabel('结束',{exact:true}).fill('09:30');
  assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'multi-block editor fits the viewport');
  await dialog.getByRole('button',{name:'创建任务',exact:true}).click();await dialog.waitFor({state:'hidden'});
  await page.waitForFunction(()=>window.__ui.get().tasks.some(t=>t.title==='跨天分段复习'));
  const created=await page.evaluate(()=>window.__ui.get().tasks.find(t=>t.title==='跨天分段复习'));
  assert.equal(created.minutes,60);assert.equal(created.scheduleBlocks.length,2);assert.equal(created.due,dates[0]);assert.equal(created.start,'08:00');
  assert(created.scheduleBlocks.every(b=>/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(b.id)));
  await page.reload();if(width<600)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'计划',exact:true}).click();else await page.getByRole('navigation',{name:'学习空间'}).getByRole('button',{name:'计划与日历',exact:true}).click();await page.getByRole('heading',{name:'计划与日历',exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.__ui.get().tasks.find(t=>t.title==='跨天分段复习')),created,'all blocks persist across restart');
   await page.getByLabel('选择日期',{exact:true}).fill(dates[0]);
  await page.getByRole('button',{name:'跨天分段复习',exact:true}).click();dialog=page.getByRole('dialog',{name:'编辑任务',exact:true});
  blocks=dialog.locator('.task-blocks-editor .form-grid');await blocks.nth(1).getByLabel('开始',{exact:true}).fill('10:15');await blocks.nth(1).getByLabel('结束',{exact:true}).fill('10:45');
  await dialog.getByRole('button',{name:'保存修改',exact:true}).click();await dialog.getByRole('alert').filter({hasText:'冲突'}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.__ui.get().tasks.find(t=>t.title==='跨天分段复习')),created,'second-block collision rejects the entire edit');
  await dialog.getByRole('button',{name:'取消',exact:true}).click();await page.getByRole('button',{name:'跨天分段复习',exact:true}).click();dialog=page.getByRole('dialog',{name:'编辑任务',exact:true});
  await dialog.getByLabel('任务状态',{exact:true}).selectOption('paused');await dialog.getByRole('button',{name:'保存修改',exact:true}).click();await dialog.waitFor({state:'hidden'});
  await page.waitForFunction(()=>window.__ui.get().tasks.find(t=>t.title==='跨天分段复习').status==='paused');
  await page.getByRole('button',{name:'已暂停',exact:true}).click();await page.getByRole('button',{name:'跨天分段复习',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'专注学习 跨天分段复习',exact:true}).count(),0);
  await page.screenshot({path:path.join(shots,`${width<600?'mobile':'desktop'}-paused.png`),fullPage:true});
  await page.getByRole('button',{name:'跨天分段复习',exact:true}).click();dialog=page.getByRole('dialog',{name:'编辑任务',exact:true});
  await dialog.getByLabel('任务状态',{exact:true}).selectOption('pending');await dialog.getByRole('button',{name:'保存修改',exact:true}).click();await dialog.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'待完成',exact:true}).click();await page.getByRole('button',{name:'跨天分段复习',exact:true}).waitFor();
  await page.locator('.plan-week-controls').getByLabel('选择日期',{exact:true}).fill(dates[1]);await page.getByRole('button',{name:'跨天分段复习',exact:true}).waitFor();
  const secondDay=page.getByRole('button',{name:'跨天分段复习',exact:true});
  assert.equal(await secondDay.count(),1,'second-day task is shown once');
  const row=page.locator('.sf-task-row').filter({has:secondDay});
  assert.equal(await row.locator('.task-slot').innerText(),'09:00—09:30');
  assert.match(await row.locator('.task-subline').innerText(),/30 分钟/);
  await secondDay.click();
  dialog=page.getByRole('dialog',{name:'编辑任务',exact:true});
  await dialog.getByRole('button',{name:'移除时段 2'}).click();
  await dialog.getByRole('button',{name:'移除时段 1'}).click();
  assert.equal(await dialog.getByLabel('指定开始和结束时间').isChecked(),false);
  await dialog.getByRole('button',{name:'取消',exact:true}).click();
  await page.reload();if(width<600)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'计划',exact:true}).click();else await page.getByRole('navigation',{name:'学习空间'}).getByRole('button',{name:'计划与日历',exact:true}).click();await page.getByRole('heading',{name:'计划与日历',exact:true}).waitFor();
  const final=await page.evaluate(()=>({task:window.__ui.get().tasks.find(t=>t.title==='跨天分段复习'),sessions:window.__ui.get().sessions,historical:window.__ui.get().tasks.find(t=>t.id===901)}));
  assert.equal(final.task.status,'pending');assert.equal(final.task.done,false);assert.deepEqual(final.task.scheduleBlocks,created.scheduleBlocks);
  assert.deepEqual(final.sessions,baseline.sessions);assert.deepEqual(final.historical,baseline.task,'plan and status changes leave actual learning history intact');
  assert.deepEqual(errors,[]);await context.close();
 }
 console.log('PASS task schedule UI: desktop/mobile manual multi-day creation, restart, second-block conflict rejection, pause/resume and unchanged actual sessions');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}})().catch(error=>{console.error(error);process.exitCode=1;});
