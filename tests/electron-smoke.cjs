// 可选 Electron 真窗口冒烟：真实主进程 + preload + SQLite 工作区，数据目录隔离在系统临时目录。
// 运行前需安装 Playwright 与 Electron 二进制，见 docs/UI_REDESIGN_TASKS.md。
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const electronPath = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const base = path.join(os.tmpdir(), 'studyflow-electron-smoke');
const userData = path.join(base, 'userdata');
const wrapper = path.join(__dirname, 'electron-smoke-main.cjs');
const shots = path.join(base, 'shots');

async function main() {
  fs.rmSync(base, { recursive: true, force: true });
  const ud = path.join(userData, 'ud');
  fs.mkdirSync(ud, { recursive: true });
  fs.mkdirSync(shots, { recursive: true });

  const app = await electron.launch({
    executablePath: electronPath,
    args: [wrapper],
    cwd: root,
    env: { ...process.env, STUDYFLOW_SMOKE_USER_DATA: ud },
    timeout: 60000,
  });
  const mainErrors = [];
  app.process().stderr?.on('data', chunk => {
    const text = String(chunk);
    if (/error/i.test(text)) mainErrors.push(text.trim().slice(0, 400));
  });

  try {
    const page = await app.firstWindow({ timeout: 60000 });
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push('pageerror: ' + error.message));
    page.on('console', msg => { if (msg.type() === 'error') pageErrors.push('console: ' + msg.text()); });

    await page.waitForSelector('.app-shell', { timeout: 30000 });
    await page.waitForFunction(() =>
      document.querySelectorAll('.desktop-nav button').length === 9 &&
      [...document.querySelectorAll('.desktop-nav button')].every(button => !button.disabled),
    null, { timeout: 30000 });
    await page.waitForSelector('.native-page, .database-warning', { timeout: 30000 });
    assert.equal(await page.locator('.database-warning').count(), 0);
    console.log('PASS 真实 Electron 窗口启动，SQLite 加载完成且九页导航可用');

    const info = await app.evaluate(({ BrowserWindow, app: electronApp }) => {
      const win = BrowserWindow.getAllWindows()[0];
      return {
        bounds: win.getBounds(),
        visible: win.isVisible(),
        title: win.getTitle(),
        packaged: electronApp.isPackaged,
        userData: electronApp.getPath('userData'),
      };
    });
    console.log('WINDOW', JSON.stringify(info));
    assert(info.bounds.width <= 1360 && info.bounds.width >= 1040, '窗口宽度异常: ' + info.bounds.width);
    assert(info.bounds.height <= 860 && info.bounds.height >= 690, '窗口高度异常: ' + info.bounds.height);
    assert.equal(info.visible, true);
    assert(info.userData.startsWith(userData), 'userData 未隔离: ' + info.userData);

    const bridge = await page.evaluate(async () => {
      const api = window.studyflowDesktop;
      return {
        keys: Object.keys(api || {}).sort(),
        cloud: await api?.cloudStatus?.(),
        ai: await api?.aiStatus?.(),
      };
    });
    console.log('BRIDGE keys:', bridge.keys.length);
    console.log('CLOUD configured=' + !!bridge.cloud?.configured + ' signedIn=' + !!bridge.cloud?.user);
    assert(bridge.keys.includes('loadData') && bridge.keys.includes('saveData'));
    assert(bridge.cloud && typeof bridge.cloud === 'object');
    assert(bridge.ai && bridge.ai.providers && typeof bridge.ai.providers === 'object');
    console.log('PASS preload 桥接、CloudBase 与 AI 本地状态 IPC');

    const titles = ['今日总览', '学习计划', '专注计时', '错题与笔记', '学习日历', '数据统计', 'AI 学习助手', '账号中心', '设置与数据'];
    for (let i = 0; i < 9; i++) {
      await page.locator('.desktop-nav button').nth(i).click();
      await page.waitForFunction(() => document.querySelector('.desktop-nav button[aria-current="page"]'));
      // 等滚动动画与导航过渡结束再截图
      await page.waitForTimeout(900);
      const state = await page.evaluate(() => ({
        page: document.querySelector('.native-page')?.className || '',
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
        warning: !!document.querySelector('.database-warning'),
      }));
      assert.equal(state.warning, false, titles[i] + ' 出现数据库错误');
      assert.equal(state.overflow, false, titles[i] + ' 出现横向溢出');
      await page.screenshot({ path: path.join(shots, `page-${i + 1}.png`) });
      console.log('PASS 页面', String(i + 1).padStart(2, '0'), state.page.split(' ').filter(Boolean).join('.'), titles[i]);
    }

    await page.locator('.desktop-nav button').first().click();
    await page.locator('.theme-row button').click();
    await page.waitForSelector('.app-shell.dark');
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(shots, 'page-1-dark.png') });
    await page.locator('.theme-row button').click();
    await page.waitForFunction(() => !document.querySelector('.app-shell.dark'));
    console.log('PASS 夜读主题切换');

    // 新建任务 → 等待写入 SQLite → 重新载入窗口后仍在
    await page.locator('.desktop-nav button').nth(1).click();
    await page.waitForSelector('.plan-page');
    await page.locator('.plan-page .head-actions button').click();
    await page.waitForSelector('.edit-dialog');
    const title = 'Electron 实机冒烟任务';
    const titleInput = page.getByRole('textbox', { name: '任务名称' });
    assert(await titleInput.evaluate(el => el === document.activeElement), '弹窗打开后任务名称未自动聚焦');
    await titleInput.fill(title);
    await page.locator('.edit-dialog [type=submit]').click();
    await page.waitForSelector('.edit-dialog', { state: 'detached' });
    await page.waitForSelector(`.cl-row:has-text("${title}")`);
    await page.waitForTimeout(2000);

    const dbs = [];
    (function walk(dir) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.sqlite$/i.test(entry.name)) dbs.push(full.slice(userData.length));
      }
    })(userData);
    console.log('SQLITE', JSON.stringify(dbs));
    assert(dbs.length >= 1, '未找到隔离目录中的 SQLite 数据文件');

    await page.reload();
    await page.waitForSelector('.app-shell', { timeout: 30000 });
    await page.waitForFunction(() => {
      const buttons = document.querySelectorAll('.desktop-nav button');
      return buttons.length === 9 && [...buttons].every(button => !button.disabled);
    }, null, { timeout: 30000 });
    await page.locator('.desktop-nav button').nth(1).click();
    await page.waitForSelector(`.cl-row:has-text("${title}")`, { timeout: 10000 });
    console.log('PASS 任务经 preload IPC 写入真实 SQLite，重新载入后保留');
    await page.screenshot({ path: path.join(shots, 'page-2-task.png') });

    assert.deepEqual(pageErrors, [], '页面报错: ' + pageErrors.join(' | '));
    console.log('PASS 全程无页面控制台错误与未捕获异常');
    if (mainErrors.length) console.log('MAIN STDERR (含 error 字样):', mainErrors.join(' || '));
    else console.log('PASS 主进程 stderr 无 error 输出');
    console.log('SHOTS', shots);
  } finally {
    await app.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => {});
    await app.close().catch(() => {});
  }
}

main().catch(error => { console.error('FAIL', error); process.exitCode = 1; });
