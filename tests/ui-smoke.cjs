// Optional production UI suite. See docs/UI_REDESIGN_TASKS.md for setup.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const dist = path.resolve(__dirname, '../dist');
const origin = 'http://127.0.0.1:4173/';
const errors = [];

async function open(browser, width, height, scale, setup, seed) {
  const page = await browser.newPage({
    viewport: { width, height }, deviceScaleFactor: scale, hasTouch: width < 900,
    reducedMotion: 'reduce', serviceWorkers: 'block', timezoneId: 'Asia/Shanghai',
  });
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  // Serve only the local build, without contacting a server or using any account.
  await page.route('**/*', route => {
    const url = route.request().url();
    const file = path.resolve(dist, new URL(url).pathname.slice(1) || 'index.html');
    if (!url.startsWith(origin) || !file.startsWith(dist + path.sep)) return route.abort();
    return route.fulfill({ path: file });
  });
  if (setup) await page.addInitScript(setup, seed);
  await page.goto(origin);
  await page.waitForSelector('.native-page, .database-warning');
  return page;
}

async function go(page, index) {
  const nav = page.viewportSize().width <= 900 ? '.mnav' : '.desktop-nav button';
  await page.locator(nav).nth(index).click();
  assert.equal(await page.locator(nav).nth(index).getAttribute('aria-current'), 'page');
}

function seedLists(count) {
  if (window !== top || localStorage.getItem('studyflow-demo-v2')) return;
  const due = new Date().toLocaleDateString('sv-SE');
  const tasks = Array.from({ length: count }, (_, i) => ({
    id: i + 1, title: 'W'.repeat(55) + i, due, done: false, subject: '数学',
    priority: '高', start: i ? '' : '09:00', end: i ? '' : '09:45', minutes: 45,
  }));
  const notes = tasks.map(t => ({
    ...t, type: 'mistake', updated: due, tags: 'W'.repeat(500), reason: t.title, content: '复习' + t.id,
  }));
  localStorage.setItem('studyflow-demo-v1', JSON.stringify({ tasks, notes, mode: 'fixed' }));
}

async function layouts(browser) {
  for (const [width, height, scale] of [[320, 640, 1], [390, 844, 1], [560, 780, 1],
    [820, 900, 1], [1040, 690, 1.25], [1360, 860, 1.5]]) {
    const page = await open(browser, width, height, scale, seedLists, 1);
    for (const dark of [false, true]) {
      if (dark) await page.locator(width <= 900 ? '.mnav-theme' : '.theme-row button').click();
      assert.equal(await page.locator('.app-shell.dark').count(), Number(dark));
      for (let i = 0; i < 9; i++) {
        await go(page, i);
        if (i === 0) {
          assert.match(await page.locator('.stack-chart').getAttribute('aria-label'), /柱状图/);
          assert.equal(await page.locator('.bar-slot[aria-label*="分钟"]').count(), 7);
        }
        if (i === 3) {
          assert(await page.locator('.seek input').isDisabled());
          await page.locator('.seek-btn').click();
          await page.locator('.seek input').fill('复习');
          assert.equal(await page.locator('.knowledge-card').count(), 1);
        }
        if (i === 5) {
          await page.getByText('年度', { exact: true }).click();
          assert.equal(await page.locator('.stats-native-col[role="img"]').count(), 12);
        }
        const overflow = await page.evaluate(() =>
          [document.documentElement, ...document.querySelectorAll('.native-page, .sf-panel, .notes-search')]
            .some(el => getComputedStyle(el).overflowX !== 'hidden' && el.scrollWidth > el.clientWidth + 2));
        assert(!overflow, 'overflow at width ' + width + ' page ' + (i + 1));
      }
    }
    await page.close();
    console.log('PASS layouts', width, height, scale, 'light + dark');
  }
}

async function planner(page) {
  await go(page, 1);
  const add = page.locator('.plan-page .head-actions button');
  await add.tap();
  const title = page.getByRole('textbox', { name: '任务名称' });
  assert(await title.evaluate(el => el === document.activeElement));
  const submit = page.locator('.edit-dialog [type=submit]');
  await submit.focus();
  await page.keyboard.press('Tab');
  assert(await page.locator('.dialog-title button').evaluate(el => el === document.activeElement));
  await page.keyboard.press('Shift+Tab');
  assert(await submit.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Escape');
  assert(await add.evaluate(el => el === document.activeElement));
  await page.getByText('固定时间安排', { exact: true }).tap();
  await page.locator('.subject-filters button').nth(1).tap();
  await add.tap();
  await title.fill('周末起算');
  await page.locator('.task-form [type=date]').fill('2027-01-02');
  const times = page.locator('.task-form [type=time]');
  const minutes = page.locator('.minutes-box input');
  await times.first().fill('23:45');
  await times.first().blur();
  assert.equal(await times.last().inputValue(), '');
  assert.match(await page.locator('.form-error').innerText(), /次日/);
  await times.first().fill('10:00');
  await minutes.fill('60');
  await minutes.blur();
  assert.equal(await times.last().inputValue(), '11:00');
  await times.last().fill('10:35');
  await times.last().blur();
  assert.equal(await minutes.inputValue(), '35');
  await page.locator('.repeat-panel select').selectOption('weekdays');
  await page.locator('.repeat-panel input').fill('3');
  await submit.tap();
  await page.waitForSelector('.timeline-entry');
  assert.equal(await page.locator('.plan-week-controls input').inputValue(), '2027-01-04');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('studyflow-demo-v2')).tasks.length === 3);
  const snapshot = () => page.evaluate(() => JSON.parse(localStorage.getItem('studyflow-demo-v2')));
  assert.deepEqual((await snapshot()).tasks.map(t => t.due), ['2027-01-04', '2027-01-05', '2027-01-06']);
  await page.locator('[title="编辑"]').first().tap();
  await page.getByRole('switch', { name: '固定时间段' }).tap();
  await submit.tap();
  await page.waitForSelector('.timeline-entry', { state: 'detached' });
  await page.locator('[title="编辑"]').first().tap();
  assert.equal(await times.count(), 0);
  await page.keyboard.press('Escape');
  await page.locator('[title="删除"]').first().tap();
  assert(await page.locator('.confirm-dialog .secondary').evaluate(el => el === document.activeElement));
  await page.keyboard.press('Escape');
  await page.reload();
  await page.waitForSelector('.cl-row');
  assert.equal((await snapshot()).tasks[0].start, '');
  console.log('PASS task editor, date, filter, recurrence, keyboard, persistence');
}

async function timer(page) {
  await go(page, 2);
  await page.getByText('开始休息', { exact: true }).tap();
  await go(page, 1);
  await go(page, 2);
  await page.waitForSelector('.break-running');
  await page.locator('.fs-actions button').tap();
  await page.waitForSelector('.sc-handle:enabled');
  assert.equal(await page.locator('.break-running').count(), 0);
  await page.locator('.slide-confirm').evaluate(el => el.scrollIntoView({ block: 'center' }));
  const cdp = await page.context().newCDPSession(page);
  let rect;
  const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: x == null ? [] : [{ x, y: rect.y + 24 }],
  });
  for (const end of ['touchCancel', 'touchEnd']) {
    const handle = page.locator('.sc-handle');
    await handle.hover({ trial: true });
    rect = await page.locator('.slide-confirm').boundingBox();
    await touch('touchStart', rect.x + 24);
    await page.waitForSelector('.slide-confirm.dragging');
    await touch('touchMove', rect.x + rect.width / 2);
    await touch('touchMove', rect.x + rect.width - 24);
    await page.waitForFunction(() => +document.querySelector('.slide-confirm').style.getPropertyValue('--p') > 0.8);
    await touch(end);
    if (end === 'touchCancel') {
      await page.waitForSelector('.slide-confirm:not(.dragging)');
      assert.equal(await page.locator('.slide-confirm').getAttribute('data-done'), 'false');
    }
  }
  await page.waitForSelector('.slide-confirm[data-done=true]');
  assert.match(await page.locator('.native-toast').innerText(), /不足一分钟/);
  for (const key of ['ArrowRight', 'Enter']) {
    await page.waitForSelector('.slide-confirm[data-done=false]');
    await page.locator('.fs-actions button').press('Enter');
    await page.waitForSelector('.sc-handle:enabled');
    await page.locator('.sc-handle').press(key);
    await page.waitForSelector('.slide-confirm[data-done=true]');
  }
  console.log('PASS break navigation, touch cancellation, swipe, ArrowRight and Enter');
}

async function storage(browser) {
  const bad = await open(browser, 1040, 690, 1, () => {
    if (window === top) localStorage.setItem('studyflow-demo-v2', '{broken');
  });
  assert.equal(await bad.locator('.database-warning').count(), 1);
  assert.equal(await bad.evaluate(() => localStorage.getItem('studyflow-demo-v2')), '{broken');
  await bad.close();
  const page = await open(browser, 1040, 690, 1, seedLists, 1000);
  assert.equal(await page.locator('.cl-row').count(), 50);
  await page.getByText(/加载更多任务/).click();
  assert.equal(await page.locator('.cl-row').count(), 100);
  await go(page, 3);
  assert.equal(await page.locator('.knowledge-card').count(), 50);
  await page.getByText(/加载更多记录/).click();
  assert.equal(await page.locator('.knowledge-card').count(), 100);
  await page.locator('.seek-btn').click();
  await page.locator('.seek input').fill('复习1000');
  assert.equal(await page.locator('.knowledge-card').count(), 1);
  await page.keyboard.press('Escape');
  assert(await page.locator('.seek-btn').evaluate(el => el === document.activeElement));
  await page.reload();
  await page.waitForSelector('.knowledge-card');
  assert.equal(await page.locator('.knowledge-card').count(), 50);
  const frame = page.frames().find(f => f.url().includes('studyflow.html'));
  await frame.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (...args) {
      if (window.full) throw new DOMException('Full', 'QuotaExceededError');
      return write.apply(this, args);
    };
    window.full = true;
  });
  await page.locator('.desktop-nav button').first().click();
  await page.waitForSelector('.database-warning');
  await frame.evaluate(() => { window.full = false; });
  await page.getByText('重新尝试保存', { exact: true }).click();
  await page.waitForSelector('.home-page, .tasks-panel');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('studyflow-demo-v2')).page === 'home');
  await page.close();
  console.log('PASS v1/v2, 1000 tasks + 1000 notes, full-list search, corrupt cache, quota retry');
}

function mockDesktop(signedIn) {
  if (window !== top) return;
  localStorage.setItem('studyflow-demo-v2', JSON.stringify({ tasks: [{ title: 'other workspace' }] }));
  const task = { id: 1, due: '2027-01-04', title: '测试任务', minutes: 45, subject: '数学', priority: '中' };
  const data = { page: 'account', tasks: [task], notes: [], sessions: [], checkins: [],
    focusDraft: { status: 'paused', segments: [[1000, 91000]], taskId: 1, subject: '数学' } };
  window.prompts = [];
  window.studyflowDesktop = {
    loadData: async () => ({ ok: true, data: signedIn ? data : null, workspaceKind: 'account' }),
    saveData: async state => { window.saved = state; return { ok: true }; },
    updateReminder: async () => ({}),
    cloudStatus: async () => ({ configured: true, user: signedIn ? { email: 'test@example.invalid' } : null }),
    aiStatus: async () => ({ providers: { openai: { configured: true } } }),
    askAI: input => new Promise(resolve => {
      window.prompts.push(input);
      window.reply = resolve;
    }),
    cloudSync: async ({ snapshot, resolutions }) => {
      if (!resolutions) return { ok: false, conflict: true, conflicts: [
        { key: 'tasks:1:title', label: '任务标题', local: '测试任务', remote: '新标题' },
      ] };
      return { ok: true, changed: true, updatedAt: 'v2',
        snapshot: { ...snapshot, tasks: [{ ...task, title: resolutions['tasks:1:title'] === 'remote' ? '新标题' : task.title }] } };
    },
    workspaceCheckpoint: async () => ({ ok: true }),
    cloudSyncAcknowledge: async () => { window.acknowledged = true; return { ok: true }; },
  };
}

async function desktop(browser) {
  const page = await open(browser, 360, 720, 1, mockDesktop, false);
  assert.deepEqual(await page.evaluate(() => window.saved.tasks), []);
  await go(page, 7);
  await page.getByText('注册', { exact: true }).click();
  const otp = page.locator('.otp input');
  await otp.first().fill('123456');
  assert.equal(await otp.last().inputValue(), '6');
  await otp.nth(3).evaluate(el => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', '654 321');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  });
  assert.equal(await otp.evaluateAll(cells => cells.map(c => c.value).join('')), '654321');
  await page.getByText('登录', { exact: true }).click();
  await page.getByText('注册', { exact: true }).click();
  assert.equal(await otp.first().inputValue(), '6');
  await go(page, 6);
  const ask = page.locator('.ai-suggestion').first();
  await ask.click();
  await page.waitForSelector('.ai-loading');
  assert.equal(await page.evaluate(() => window.prompts[0].context), '');
  await page.evaluate(() => window.reply({ ok: false, error: '模拟服务不可用' }));
  await page.waitForSelector('.ai-page [role=alert]');
  assert(await page.locator('.ai-offline-advice').isVisible());
  await page.locator('.ai-page .native-check input').check();
  await ask.click();
  await page.waitForFunction(() => window.prompts.length === 2);
  assert(await page.evaluate(() => window.prompts[1].context.length > 0));
  await page.evaluate(() => window.reply({ ok: true, answer: '模拟回答' }));
  await page.waitForSelector('.ai-chat-item.ai');
  assert(!(await page.locator('.ai-page .native-check input').isChecked()));
  await page.close();

  const account = await open(browser, 1040, 690, 1, mockDesktop, true);
  await account.waitForSelector('.account-conflicts');
  const resolve = account.getByText('合并已选版本', { exact: true });
  await resolve.click();
  await account.waitForSelector('.account-conflicts [role=alert]');
  await account.locator('.account-conflicts [value=remote]').check();
  await resolve.click();
  await account.waitForFunction(() => window.acknowledged);
  const saved = await account.evaluate(() => window.saved);
  assert.equal(saved.page, 'account');
  assert.equal(saved.tasks[0].title, '新标题');
  assert.deepEqual(saved.focusDraft.segments, [[1000, 91000]]);
  assert.equal(await account.evaluate(() => JSON.parse(localStorage.getItem('studyflow-demo-v2')).tasks[0].title), 'other workspace');
  await account.close();
  console.log('PASS mock desktop isolation, OTP, AI states and consent, conflict resolution, timer preservation');
}

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--disable-dev-shm-usage', '--disable-gpu'] });
  try {
    await desktop(browser);
    await storage(browser);
    const page = await open(browser, 360, 720, 1);
    await planner(page);
    await timer(page);
    await page.close();
    await layouts(browser);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
