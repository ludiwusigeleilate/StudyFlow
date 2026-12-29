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
        const due=new Date().toLocaleDateString('sv-SE'),tomorrow=new Date(Date.now()+86400000).toLocaleDateString('sv-SE');
        const task={title:'数学练习',due,subject:'数学',id:1,priority:'中',minutes:60,done:false,actual:10,remainingMinutes:50};
        localStorage.setItem(key,JSON.stringify({page:'today',tasks:[
          {...task,scheduleBlocks:[{id:'a',date:due,start:'08:00',end:'08:30'},{id:'b',date:tomorrow,start:'08:00',end:'08:30'}]},
          {...task,id:2,dependsOn:[1],title:'订正',minutes:30,remainingMinutes:30,actual:0}
        ],sessions:[{id:1,taskId:1,subject:'数学',date:due,minutes:10}]}));
      });
      await page.goto(url);
      const nav=page.getByRole('navigation',{name:width<600?'手机学习导航':'学习空间'});
      await nav.getByRole('button',{name:width<600?'今天':'今日总览',exact:true}).click();
      await page.getByText(/还需 50 分钟/).first().waitFor();
      const next=page.locator('.next-focus');
      assert.match(await next.innerText(),/数学练习.*20 分钟/);
      await nav.getByRole('button',{name:width<600?'计划':'计划与日历',exact:true}).click();
      const filters=page.getByRole('group',{name:'按任务状态筛选'});
      await filters.getByRole('button',{name:'全部',exact:true}).click();
      const blocked=page.locator('.sf-task-row').filter({hasText:'订正'}).locator('.task-checkbox');
      await blocked.click();
      assert.equal(await blocked.getAttribute('aria-pressed'),'false');
      assert.equal(await page.locator('.just-checked').count(),0,'a blocked task must not play a completion cue');
      await page.getByRole('button',{name:'日历视图'}).click();
      assert.match(await page.locator('.calendar-task-row').filter({hasText:'数学练习'}).innerText(),/当日剩余 20 分钟/);
      if(width>600){
        await nav.getByRole('button',{name:'小砚',exact:true}).click();
        assert.match(await page.locator('.day-sheet button').filter({hasText:'数学练习'}).innerText(),/今日剩余 20 分钟/);
      }
      await nav.getByRole('button',{name:width<600?'今天':'今日总览',exact:true}).click();
      await next.click();
      await page.getByRole('heading',{name:'专注计时'}).first().waitFor();
      await page.evaluate(()=>{
        const key='studyflow-demo-v2',state=JSON.parse(localStorage.getItem(key));
        const due=new Date().toLocaleDateString('sv-SE');
        const task={title:'背单词',due,subject:'英语',id:5,priority:'中',minutes:15,done:false,actual:0,seriesId:'series-a',seriesIndex:0};
        state.tasks=[task,{...task,id:6,title:'默写',seriesId:undefined},{...task,id:7,seriesIndex:1,due:due.slice(0,8)+(due.endsWith('01')?'02':'01')}];
        localStorage.setItem(key,JSON.stringify(state));
      });
      await page.reload();
      await nav.getByRole('button',{name:width<600?'计划':'计划与日历',exact:true}).click();
      await page.getByRole('button',{name:'日历视图'}).click();
      await page.locator('.calendar-series summary').click();
      assert.equal(await page.locator('.calendar-series button:visible').count(),2);
      const boxes=page.locator('.calendar-task-row input');
      await boxes.first().check();await boxes.last().check();
      const day=page.locator('.calendar-month-day:not(.today)').last(),date=await day.getAttribute('data-date');
      if(width>600)await page.locator('.calendar-task-row').first().dragTo(day);
      else await page.locator('.calendar-move input').fill(date);
      assert.equal(await boxes.count(),2);
      await page.getByRole('button',{name:'确认改期'}).click();
      await boxes.first().waitFor({state:'hidden'});
      await day.click();
      assert.equal(await boxes.count(),2);
      await page.evaluate(()=>{
        const key='studyflow-demo-v2',state=JSON.parse(localStorage.getItem(key));
        state.notes=[{id:81,type:'mistake',title:'链表',subject:'408',content:'空指针',reviewLevel:'hard',nextReview:new Date(Date.now()+86400000).toLocaleDateString('sv-SE')}];
        localStorage.setItem(key,JSON.stringify(state));
      });
      await page.reload();
      if(width<600)await nav.getByRole('button',{name:'学习',exact:true}).click();
      await page.getByRole('button',{name:/错题与笔记/}).first().click();
      await page.locator('.notes-insights summary').click();
      page.once('dialog',d=>d.accept());
      await page.getByRole('button',{name:'预览 1 项复习'}).click();
      await page.getByRole('button',{name:'预览 0 项复习'}).waitFor();
      assert.deepEqual(errors,[]);
      await context.close();
    }
    console.log('PASS daily planning desktop and mobile');
  } finally {await browser?.close();await server.httpServer.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
