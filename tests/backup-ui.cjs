'use strict';
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

(async () => {
  const {preview} = await import('vite');
  const server = await preview({preview:{host:'127.0.0.1',port:0,open:false}});
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined});
    for (const mobile of [false,true]) {
      const context = await browser.newContext({viewport:{width:mobile?360:1360,height:850},isMobile:mobile,hasTouch:mobile});
      await context.addInitScript({content:`(${require('./ui-fixture.cjs').toString()})();
        const bridge=window.studyflowDesktop;
        const state=window.__ui.get();
        state.page='settings';
        state.settings.onboardingVersion=2;
        bridge.saveData(state);
        if(${mobile})bridge.platform='mobile';
        bridge.workspaceListBackups=async()=>({ok:true,items:[{name:'recent',label:'上次自动备份'}]});
        bridge.workspaceReadBackup=async name=>({ok:name==='recent',content:window.replacement});
        window.checkpoints=[];
        bridge.workspaceCheckpoint=async reason=>{
          checkpoints.push(reason);
          if(window.fail)return {ok:false,error:'模拟磁盘空间不足'};
          if(window.hold)return new Promise(resolve=>window.finish=()=>resolve({ok:true}));
          return {ok:true};
        };
      `});
      const page=await context.newPage(),errors=[];
      page.setDefaultTimeout(8000);
      page.on('pageerror',error=>errors.push(error.message));
      let accept=false;
      const confirmations=[];
      page.on('dialog',async dialog=>{
        confirmations.push(dialog.message());
        if(accept)await dialog.accept();else await dialog.dismiss();
      });
      await page.goto('http://127.0.0.1:'+server.httpServer.address().port);
      if(mobile)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'我的'}).click();
      const panel=page.locator('.backup-settings');
      await panel.locator('summary').click();
      const button=name=>panel.getByRole('button',{name,exact:true});
      await button('导出 JSON').click();
      await page.waitForFunction(()=>window.__ui.exported);
      const initial=await page.evaluate(()=>{
        const json=JSON.parse(window.__ui.exported);
        json.state.tasks[0].title='备份里的任务';
        delete json.state.goals;
        window.replacement=JSON.stringify(json);
        return window.__ui.get().tasks;
      });
      const loadFile=async content=>{
        const choosing=page.waitForEvent('filechooser');
        await button('从 JSON 恢复').click();
        await (await choosing).setFiles({name:'plan.json',mimeType:'application/json',buffer:Buffer.from(content)});
      };
      const status=message=>page.locator('.native-toast').filter({hasText:message}).waitFor();
      await loadFile('{');
      await status('导入失败');
      assert.equal(confirmations.length,0);
      await loadFile(await page.evaluate(()=>window.replacement));
      await page.waitForFunction(()=>!document.querySelector('.backup-settings button').disabled);
      assert.equal(confirmations.length,1);
      assert.match(confirmations[0],/备份：3 项任务/);
      assert.deepEqual(await page.evaluate(()=>window.checkpoints),[]);
      assert.deepEqual(await page.evaluate(()=>window.__ui.get().tasks),initial);
      accept=true;
      await panel.getByRole('combobox').selectOption('recent');
      const restore=button('恢复选中备份');
      await page.evaluate(()=>window.fail=true);
      await restore.click();await status('模拟磁盘空间不足');
      assert.deepEqual(await page.evaluate(()=>window.__ui.get().tasks),initial);
      await page.evaluate(()=>{window.fail=false;window.hold=true;});
      await restore.click();await page.waitForFunction(()=>!!window.finish);
      assert(await restore.isDisabled());
      await page.evaluate(()=>{
        const before=window.__ui.get(),snapshot=structuredClone(before);
        snapshot.tasks[0].title='同步来的新修改';
        window.__ui.emit({workspaceId:'ui-account',before,snapshot});
        window.finish();
      });
      await status('当前记录已变化');
      await page.waitForFunction(()=>window.__ui.get().tasks[0].title==='同步来的新修改');
      await page.evaluate(()=>window.hold=false);
      await restore.click();await status('历史备份恢复完成');
      assert.deepEqual(await page.evaluate(()=>window.checkpoints),Array(3).fill('before-import'));
      await page.reload();
      await page.waitForFunction(()=>window.__ui.get().tasks[0].title==='备份里的任务');
      assert.deepEqual(errors,[]);
      await context.close();
    }
    console.log('PASS backup UI: export, invalid file, cancellation, checkpoint failure, concurrent sync conflict, restore and reopen');
  } finally {
    await browser?.close();
    await server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
