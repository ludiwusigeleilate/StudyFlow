'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');const root=path.resolve(__dirname,'../dist'),shots=path.resolve(__dirname,'../test-results/mobile');
const server=http.createServer((req,res)=>{const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname),target=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));if(!target.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}try{const body=fs.readFileSync(target);res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'})[path.extname(target)]||'application/octet-stream');res.end(body);}catch{res.writeHead(404);res.end();}});
(async()=>{let browser;try{
 fs.mkdirSync(shots,{recursive:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));browser=await chromium.launch({headless:true,args:['--no-sandbox'],executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2,timezoneId:'Asia/Shanghai'});
 await context.addInitScript({content:`(${require('./ui-fixture.cjs').toString()})();window.__ui.freeConfigured=true;window.studyflowDesktop.platform='mobile';const load=window.studyflowDesktop.loadData;window.studyflowDesktop.loadData=async()=>{const result=await load();result.data.settings.onboardingVersion=2;return result;};window.studyflowDesktop.requestNotificationPermission=async()=>({ok:true});window.studyflowDesktop.onLifecycle=fn=>{window.__ui.lifecycle=fn;return()=>{};};`});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await page.goto(`http://127.0.0.1:${server.address().port}/`);try{await page.getByRole('heading',{name:'今日总览',exact:true}).waitFor();}catch(error){console.log(await page.locator('body').innerText(),errors);await page.screenshot({path:path.join(shots,'failure.png')});throw error;}
 const nav=page.getByRole('navigation',{name:'手机学习导航'});
 const tab=async name=>{const pages={专注:'专注计时',错题:'错题与笔记'};if(pages[name]){await nav.getByRole('button',{name:'学习',exact:true}).tap();await page.locator('.learning-hub').getByRole('button',{name:pages[name],exact:true}).tap();}else await nav.getByRole('button',{name,exact:true}).tap();};
 const more=async name=>{
  if(name==='学习日历'){await tab('计划');await page.getByRole('button',{name:'日历视图'}).tap();return;}
  if(name==='学习统计'){await tab('今天');await page.getByRole('button',{name:/查看完整统计/}).tap();return;}
  await tab('我的');if(name==='账号与同步')await page.getByRole('button',{name:/账号与同步/}).tap();
 };
 const fits=async name=>{const heading=page.locator('.native-heading:visible,.agent-conversation-heading:visible,.folio-heading:visible').first();await heading.waitFor({state:'visible'});assert(await heading.isVisible(),`page heading remains available ${name}`); assert(await page.locator('.content-container').evaluate(el=>el.scrollWidth<=el.clientWidth+1),`horizontal clipping ${name}`);assert(await page.locator('.app-shell').evaluate(el=>el.scrollWidth<=el.clientWidth+1));};
 assert.equal(await page.locator('.desktop-sidebar').isVisible(),false);assert.equal(await page.getByRole('navigation',{name:'手机学习导航'}).isVisible(),true);await fits('today');await page.screenshot({path:path.join(shots,'today.png')});
 assert.deepEqual(await nav.getByRole('button').allTextContents(),['今天','计划','小砚','学习','我的']);
 await page.getByRole('button',{name:'新建任务',exact:true}).tap();await page.getByLabel('任务名称',{exact:true}).fill('手机快速任务');await page.getByRole('button',{name:'创建任务',exact:true}).tap();await page.getByRole('button',{name:'手机快速任务',exact:true}).waitFor();
 await page.getByRole('button',{name:'更多操作 手机快速任务',exact:true}).click();await page.getByRole('menuitem',{name:'复制为新任务',exact:true}).click();await page.getByLabel('任务名称',{exact:true}).fill('手机复制任务');await page.getByRole('button',{name:'创建任务',exact:true}).click();await page.getByRole('button',{name:'手机复制任务',exact:true}).waitFor();
 await page.reload();await page.getByRole('button',{name:'手机快速任务',exact:true}).waitFor();
 await tab('计划');await page.evaluate(()=>window.__ui.widgetAction({type:'back'}));await page.getByRole('heading',{name:'今日总览',exact:true}).waitFor();await tab('计划');await fits('plan');await page.screenshot({path:path.join(shots,'plan.png')});
 await tab('专注');await fits('focus');await page.getByLabel('选择今天的任务').selectOption('0');await page.getByRole('button',{name:/开始专注/}).click();await page.getByRole('button',{name:/暂停计时/}).waitFor();
 await page.evaluate(()=>window.__ui.lifecycle(false));assert.equal(await page.evaluate(()=>window.__ui.get().focusDraft.status),'running','mobile background does not pause intentional focus');await page.evaluate(()=>{window.__clockOffset=60000;});await page.evaluate(()=>window.__ui.lifecycle(true));await page.getByRole('button',{name:/暂停计时/}).click();assert.equal(await page.evaluate(()=>window.__ui.get().focusDraft.status),'paused');await page.screenshot({path:path.join(shots,'focus.png')});await page.getByRole('button',{name:'结束并保存',exact:true}).click();await page.waitForFunction(()=>window.__ui.get().sessions.length>0);assert.equal(await page.evaluate(()=>window.__ui.get().sessions.at(-1).minutes),1);
 await tab('错题');await fits('notes');await page.getByRole('button',{name:'空链表判定',exact:true}).click();await page.getByRole('dialog').getByText('先检查 head 是否为空，再访问 next。',{exact:true}).waitFor();await page.keyboard.press('Escape');
 await tab('小砚');await fits('assistant');await page.screenshot({path:path.join(shots,'assistant.png')});
 await page.getByRole('button',{name:/看看今天的待办/}).tap();await page.getByRole('button',{name:/^发送/}).tap();await page.locator('.ai-chat-item.ai').getByText('本机任务',{exact:false}).waitFor();assert.equal(await page.evaluate(()=>JSON.parse(window.__ui.aiInput.question).toolResults[0].tool),'list_tasks','mobile natural-language requests use the model-selected read tool');
 const composer=page.getByLabel('学习问题');await composer.fill('未发送的草稿');await tab('今天');await tab('小砚');assert.equal(await composer.inputValue(),'未发送的草稿');
 await more('设置');await fits('settings');assert.equal(await page.getByText('开机启动',{exact:true}).count(),0);await page.getByRole('button',{name:'＋ 添加科目',exact:true}).click();await page.getByLabel('科目 5',{exact:true}).fill('法学');await page.getByRole('button',{name:'保存科目',exact:true}).click();await page.waitForFunction(()=>window.__ui.get().subjects.includes('法学'));
  await page.getByLabel('显示考研工具',{exact:true}).check();await page.getByRole('button',{name:'保存考研工具设置',exact:true}).click();await page.waitForFunction(()=>window.__ui.get().settings.examToolsEnabled===true);await page.locator('#settings-profile > summary').tap();await page.locator('.profile-basic > summary').tap();await page.getByLabel('考研年份（招生年份）',{exact:true}).fill('2027');await page.getByRole('button',{name:'保存个人资料',exact:true}).click();await page.waitForFunction(()=>window.__ui.get().profile.examYear===2027);await page.screenshot({path:path.join(shots,'settings.png')});
 for(const theme of ['light','dark']){
  if(theme==='dark'){await more('设置');await page.locator('.theme-control').click();}
  for(const size of [{width:360,height:740},{width:430,height:932},{width:932,height:430}]){
   await page.setViewportSize(size);
   for(const [tabName,file] of [['今天','today'],['计划','plan'],['专注','focus'],['错题','notes'],['小砚','ai']]){await tab(tabName);await fits(`${theme}-${size.width}-${file}`);await page.screenshot({path:path.join(shots,`${theme}-${size.width}-${file}.png`)});}
   for(const name of ['学习日历','学习统计','设置','账号与同步']){await more(name);await fits(`${theme}-${size.width}-${name}`);}
  }
 }
 assert.deepEqual(errors,[]);console.log('PASS mobile UI: touch navigation, create/copy/restart, settings, background focus, AI-selected tool and draft preservation, light/dark and landscape');
}finally{await browser?.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);process.exitCode=1;});
