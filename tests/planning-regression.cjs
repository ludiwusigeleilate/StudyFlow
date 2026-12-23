'use strict';
// Exercise the built browser app, including its real localStorage fallback.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

(async () => {
  const {preview} = await import('vite');
  const server = await preview({preview:{host:'127.0.0.1',port:0,open:false}});
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined});
    const url = 'http://127.0.0.1:' + server.httpServer.address().port;
    for (const width of [1360,390]) {
      const context = await browser.newContext({viewport:{width,height:900},timezoneId:'Asia/Shanghai',serviceWorkers:'block'});
      const errors = [];
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      page.on('pageerror',e => errors.push(e.message));
      await page.addInitScript(() => {
        const key='studyflow-demo-v2';
        if(localStorage.getItem(key))return;
        const task={title:'整理笔记',due:'2035-04-02',subject:'数学',id:1,priority:'中',minutes:30,done:false,actual:0};
        localStorage.setItem(key,JSON.stringify({page:'plan',selectedDate:task.due,mode:'flex',tasks:[
          {...task,scheduleBlocks:[]},
          {...task,id:2,title:'检查笔记',dependsOn:[1],priority:'高'},
          {...task,id:3,title:'待补前置',dependsOn:[99]}
        ]}));
      });
      await page.goto(url);
      const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
      const navigate=async()=>button(width<600?'计划':'计划与日历',page.getByRole('navigation',{name:width<600?'手机学习导航':'学习空间'})).click();
      await navigate();
      const date=page.getByLabel('选择日期',{exact:true});
      await date.fill('2035-04-02');
      assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').some(r=>r.name.includes('/StudyAI-'))),false,
        'planning should work before loading the agent bundle');
      await button('日历视图').click();
      await page.getByRole('heading',{name:'2035-04-02 日程'}).waitFor();
      await button('任务视图').click();
      assert.equal(await date.inputValue(),'2035-04-02');
      await page.getByLabel('筛选当日任务').fill('不存在的任务');
      await button('显示当日全部任务').click();
      assert.equal(await page.locator('.sf-task-row').count(),3);
      await page.locator('.plan-tools>summary').click();
      await page.locator('.schedule-skipped summary').click();
      assert.match(await page.locator('.schedule-skipped').innerText(),/待补前置.*前置任务/);
      await button('查看调整预览').click();
      assert.deepEqual(await page.locator('.preview-row strong').allTextContents(),['整理笔记','检查笔记']);
      await button('确认应用').click();
      const tasks=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('studyflow-demo-v2')).tasks);
      assert.deepEqual((await tasks()).map(t=>t.start),['08:00','08:40',undefined]);
      assert.equal(await page.locator('.timeline-entry').count(),2);
      await button('待补前置').click();
      const dialog=page.getByRole('dialog',{name:'编辑任务'});
      const fixed=dialog.getByLabel('指定开始和结束时间');
      assert.equal(await fixed.isChecked(),false,'editing a flexible task must not assign a time');
      await fixed.check();
      await dialog.getByLabel('开始时间',{exact:true}).fill('10:00');
      await fixed.uncheck();
      await button('取消',dialog).click();
      await button('新建任务').click();
      const create=page.getByRole('dialog',{name:'创建任务'});
      await create.getByLabel('任务名称',{exact:true}).fill('临时任务');
      await create.getByLabel('指定开始和结束时间').uncheck();
      await page.evaluate(()=>{
        const write=Storage.prototype.setItem;
        Storage.prototype.setItem=function(key,value){
          if(key==='studyflow-demo-v2'&&!window.allowSave)throw new DOMException('full','QuotaExceededError');
          return write.call(this,key,value);
        };
      });
      await button('创建任务',create).click();
      await page.locator('.database-warning').waitFor();
      await button('重新尝试保存').click();
      assert.equal((await tasks()).length,3,'failed retry retains original data');
      await page.evaluate(()=>{window.allowSave=true;});
      await button('重新尝试保存').click();
      await page.locator('.database-warning').waitFor({state:'hidden'});
      await page.reload();
      await navigate();
      await date.fill('2035-04-02');
      await button('临时任务').waitFor();
      assert.equal((await tasks()).length,4);
      assert.equal(await page.locator('.timeline-entry').count(),2);
      assert(await page.locator('.content-container').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await page.evaluate(()=>{
        const data=JSON.parse(localStorage.getItem('studyflow-demo-v2'));
        data.tasks=[{...data.tasks[0],id:77,due:'2025-01-01',title:'补排测试',minutes:150,remainingMinutes:45,start:'',end:'',scheduleBlocks:[],dependsOn:[]}];
        localStorage.setItem('studyflow-demo-v2',JSON.stringify(data));
      });
      await page.reload();await navigate();
      await page.locator('.plan-tools>summary').click();
      await button('重排未来七天').click();await button('查看调整预览').click();
      const slot=await page.locator('.preview-row span').first().innerText();
      assert.match(await page.locator('.preview-row').innerText(),/45 分/);
      assert.equal((await tasks())[0].due,'2025-01-01');
      await button('确认应用').click();
      const moved=(await tasks())[0];
      assert.equal(moved.minutes,45);
      assert(slot.includes(moved.due+' '+moved.start+'–'+moved.end));
      await page.evaluate(()=>localStorage.setItem('studyflow-demo-v2','{"tasks":"damaged"}'));
      await page.reload();
      await page.locator('.database-warning').waitFor();
      assert.equal(await page.evaluate(()=>localStorage.getItem('studyflow-demo-v2')),'{"tasks":"damaged"}');
      assert.deepEqual(errors,[]);
      await context.close();
    }
    console.log('PASS browser planner: dates, dependencies, fixed/flexible, storage failure, retry, restart and corrupt data protection');
  } finally {
    await browser?.close();
    await server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
