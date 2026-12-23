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
      await next.click();
      await page.getByRole('heading',{name:'专注计时'}).first().waitFor();
      assert.deepEqual(errors,[]);
      await context.close();
    }
    console.log('PASS daily planning desktop and mobile');
  } finally {await browser?.close();await server.httpServer.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
