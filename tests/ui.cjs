'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '../dist');
const server = http.createServer((req, res) => {
  const route = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
  const file = path.resolve(root, '.' + (route === '/' ? '/index.html' : route));
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  const mime = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png' };
  try {
    const content = fs.readFileSync(file);
    res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
    res.end(content);
  } catch {
    res.writeHead(404).end();
  }
});

async function verify() {
  let browser;
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined, headless:true });
    const context = await browser.newContext({ viewport:{width:1360,height:860}, timezoneId:'Asia/Shanghai' });
    await context.addInitScript({content:`(${require('./ui-fixture.cjs').toString()})();window.__ui.freeConfigured=sessionStorage.getItem('studyflow-test-ai-configured')!=='false';
      const load=window.studyflowDesktop.loadData;
      window.studyflowDesktop.loadData=async()=>{const result=await load();result.data.settings.onboardingVersion=2;return result;};
    `});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(8000);
    const button = (name, parent = page) => parent.getByRole('button', { name, exact:typeof name === 'string' });
    const heading = name => page.getByRole('heading', { name, exact:true });
    const nav = name => button(name, page.getByRole('navigation', { name:'学习空间' })).click();
    const personal = async name => {
      await button('个人菜单').click();
      await button(name, page.getByRole('region', { name:'个人菜单快捷入口' })).click();
    };
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await heading('今日总览').waitFor();
    assert.match(await page.locator('.today-summary').innerText(),/还需 120 分钟/);
    assert.equal(await page.locator('.desktop-sidebar .brand-square').count(), 1);
    assert(await page.locator('.brand-square').evaluate(image => image.complete && image.naturalWidth > 0));
    const favicon = await page.locator('link[rel=icon]').getAttribute('href');
    assert((await page.request.get(new URL(favicon, page.url()).href)).ok());
    await button('展开侧栏').click();
    await button('收起侧栏').click();
    await page.reload();
    await button('展开侧栏').waitFor();

    await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', {key:'n', ctrlKey:true, isComposing:true, bubbles:true})));
    assert.equal(await page.getByRole('dialog').count(), 0);
    await page.keyboard.press('Control+n');
    const taskEditor = page.getByRole('dialog', { name:'创建任务' });
    await taskEditor.getByLabel('任务名称').fill('线性表复习');
    await taskEditor.getByText('任务说明与步骤', {exact:true}).click();
    await taskEditor.getByLabel('任务说明').fill('第三章第 2 节');
    await taskEditor.getByLabel('新步骤').fill('阅读讲义');
    await button('添加步骤', taskEditor).click();
    await button('创建任务', taskEditor).click();
    await button('线性表复习').waitFor();
    await page.waitForFunction(() => window.__ui.get().tasks.some(task => task.title === '线性表复习'));
    await page.reload();
    const task = button('线性表复习');
    await task.click({button:'right'});
    await page.getByRole('menuitem', { name:'复制为新任务' }).click();
    assert.equal(await taskEditor.getByLabel('任务说明').inputValue(), '第三章第 2 节');
    assert.equal(await taskEditor.getByLabel('完成步骤 阅读讲义').isChecked(), false);
    await button('取消', taskEditor).click();
    await task.click({button:'right'});
    await page.getByRole('menuitem', { name:'删除任务' }).click();
    await button('确定删除').click();
    await task.waitFor({state:'hidden'});
    await page.keyboard.press('Control+z');
    await task.waitFor();

    await nav('计划与日历');
    await heading('计划与日历').waitFor();
    await page.getByLabel('筛选当日任务').fill('阅读讲义');
    assert.equal(await page.locator('.sf-task-row:visible').count(), 1);
    await button('日历视图').click();
    await button('任务视图').waitFor();
    await button('任务视图').click();
    await button('日历视图').waitFor();

    await nav('错题与笔记');
    await button('空链表判定').click();
    await page.getByRole('dialog').getByText('先检查 head 是否为空，再访问 next。', {exact:true}).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => window.__ui.get().notes.find(n => n.id === 100).reviewCount), 0);
    await page.getByLabel('搜索学习记录').fill('单调性');
    assert.equal(await page.locator('.knowledge-card').count(), 1);
    await button('连续复习').click();
    await page.getByRole('dialog', {name:'导数符号判断'}).waitFor();
    await button('查看错题记录').click();
    await button('熟练掌握').click();
    await page.waitForFunction(() => window.__ui.get().notes.find(n => n.id === 101).reviewLevel === 'easy');

    await nav('专注计时');
    await page.getByLabel('选择今天的任务').selectOption('0');
    await page.getByLabel('自由专注科目').selectOption('英语');
    await button('开始专注').click();
    await button('暂停计时').waitFor();
    await page.evaluate(() => {
      window.__clockOffset = 61000;
      window.__ui.suspend();
    });
    await page.waitForFunction(() => window.__ui.get().focusDraft?.status === 'paused');
    await button('结束并保存').click();
    await page.waitForFunction(() => window.__ui.get().sessions.some(s => s.subject === '英语' && s.minutes === 1 && s.taskId === null));

    await nav('小砚');
    const composer = page.getByRole('textbox', {name:'学习问题'});
    await composer.fill('查看今天的待办');
    await button(/^发送/).click();
    await page.locator('.ai-chat-item.ai').getByText('本机任务', {exact:false}).waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(window.__ui.aiInput.question).toolResults[0].tool), 'list_tasks', 'natural-language requests use the model-selected read tool');
    await page.evaluate(() => { window.__ui.freeConfigured=false;sessionStorage.setItem('studyflow-test-ai-configured','false'); });
    await page.reload();
    await personal('模型连接');
    const models = page.locator('#settings-models');
    if (!await models.evaluate(element => element.open)) await models.locator('summary').click();
    assert.equal(await models.getByLabel('模型服务').inputValue(), 'deepseek');
    await models.getByLabel('API Key').fill('fixture-key-for-agent');
    await button('连接模型', models).click();
    await models.getByRole('status').getByText('模型连接已保存。', {exact:true}).waitFor();
    await nav('小砚');
    await composer.fill('如何判断链表的边界条件');
    await button(/^发送/).click();
    await button('保存为笔记').click();
    const noteEditor = page.getByRole('dialog', {name:'新建学习记录'});
    assert.equal(await noteEditor.getByLabel('标题').inputValue(), '如何判断链表的边界条件');
    const learning = await page.evaluate(() => JSON.parse(window.__ui.aiInput.question).learning);
    assert.equal(learning.scope.kind, 'all');
    assert.equal(learning.scope.complete, true);
    assert(learning.notes.length > 0 && learning.tasks.length > 0, 'knowledge questions receive the full learning context');
    await button('保存记录', noteEditor).click();
    await page.waitForFunction(() => window.__ui.get().notes.some(note => note.title === '如何判断链表的边界条件'));

    await personal('外观与主题');
    const theme = page.locator('.theme-control');
    await theme.click();
    assert.equal(await page.locator('.app-shell').evaluate(el => el.classList.contains('dark')), true);
    await page.reload();
    await theme.waitFor();
    assert.equal(await page.locator('.app-shell').evaluate(el => el.classList.contains('dark')), true);
    await personal('账号与同步');
    await heading('账号中心').waitFor();
    assert.equal(await page.getByRole('button', {name:/上传本机|拉取云端|覆盖本地/}).count(), 0);
    await page.setViewportSize({width:880,height:650});
    for (const name of ['今日总览', '计划与日历', '专注计时', '错题与笔记', '小砚']) {
      await nav(name);
      await heading(name).waitFor();
      assert(await page.locator('.content-container').evaluate(el => el.scrollWidth <= el.clientWidth + 1), name);
    }
    assert.deepEqual(errors, []);
    console.log('PASS desktop UI: accessible navigation, task persistence and undo, review, calendar, focus, offline and model assistant, account and theme');
  } finally {
    await browser?.close();
    if (server.listening) await new Promise(resolve => server.close(resolve));
  }
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
