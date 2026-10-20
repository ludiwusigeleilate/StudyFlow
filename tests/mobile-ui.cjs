'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');const root=path.resolve(__dirname,'../dist'),shots=path.resolve(__dirname,'../test-results/mobile');
const server=http.createServer((req,res)=>{const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname),target=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));if(!target.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}try{const body=fs.readFileSync(target);res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'})[path.extname(target)]||'application/octet-stream');res.end(body);}catch{res.writeHead(404);res.end();}});
(async()=>{let browser;try{
 fs.mkdirSync(shots,{recursive:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));browser=await chromium.launch({headless:true,args:['--no-sandbox'],executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2,timezoneId:'Asia/Shanghai'});
 await context.addInitScript({content:`(${require('./ui-fixture.cjs').toString()})();window.studyflowDesktop.platform='mobile';window.studyflowDesktop.requestNotificationPermission=async()=>({ok:true});window.studyflowDesktop.onLifecycle=fn=>{window.__ui.lifecycle=fn;return()=>{};};`});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await page.goto(`http://127.0.0.1:${server.address().port}/`);try{await page.getByRole('heading',{name:'今日总览',exact:true}).waitFor();}catch(error){console.log(await page.locator('body').innerText(),errors);await page.screenshot({path:path.join(shots,'failure.png')});throw error;}
 const tab=name=>page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name,exact:true}).click();
 const more=async name=>{await page.getByRole('button',{name:'更多页面与设置'}).click();await page.getByRole('dialog',{name:'更多页面'}).getByRole('button',{name,exact:true}).click();};
 const fits=async name=>{const bounds=await page.locator('.desktop-topbar').boundingBox();assert(bounds.y>=0,`header remains visible ${name}`); assert(await page.locator('.content-container').evaluate(el=>el.scrollWidth<=el.clientWidth+1),`horizontal clipping ${name}`);assert(await page.locator('.app-shell').evaluate(el=>el.scrollWidth<=el.clientWidth+1));};
 assert.equal(await page.locator('.desktop-sidebar').isVisible(),false);assert.equal(await page.getByRole('navigation',{name:'手机学习导航'}).isVisible(),true);await fits('today');await page.screenshot({path:path.join(shots,'today.png')});
 await page.getByLabel('快速添加任务',{exact:true}).fill('手机快速任务');await page.getByRole('button',{name:'添加',exact:true}).click();await page.getByRole('button',{name:'手机快速任务',exact:true}).waitFor();
 await page.getByRole('button',{name:'更多操作 手机快速任务',exact:true}).click();await page.getByRole('menuitem',{name:'复制为新任务',exact:true}).click();await page.getByLabel('任务名称',{exact:true}).fill('手机复制任务');await page.getByRole('button',{name:'创建任务',exact:true}).click();await page.getByRole('button',{name:'手机复制任务',exact:true}).waitFor();
 await page.reload();await page.getByRole('button',{name:'手机快速任务',exact:true}).waitFor();
 await tab('计划');await page.evaluate(()=>window.__ui.widgetAction({type:'back'}));await page.getByRole('heading',{name:'今日总览',exact:true}).waitFor();await tab('计划');await fits('plan');await page.screenshot({path:path.join(shots,'plan.png')});
 await tab('专注');await fits('focus');await page.getByLabel('选择当前学习任务').selectOption('0');await page.getByRole('button',{name:/开始专注/}).click();await page.getByRole('button',{name:/暂停计时/}).waitFor();
 await page.evaluate(()=>window.__ui.lifecycle(false));assert.equal(await page.evaluate(()=>window.__ui.get().focusDraft.status),'running','mobile background does not pause intentional focus');await page.evaluate(()=>{window.__clockOffset=60000;});await page.evaluate(()=>window.__ui.lifecycle(true));await page.getByRole('button',{name:/暂停计时/}).click();assert.equal(await page.evaluate(()=>window.__ui.get().focusDraft.status),'paused');await page.screenshot({path:path.join(shots,'focus.png')});await page.getByRole('button',{name:'结束并保存',exact:true}).click();await page.waitForFunction(()=>window.__ui.get().sessions.length>0);assert.equal(await page.evaluate(()=>window.__ui.get().sessions.at(-1).minutes),1);
 await tab('错题');await fits('notes');await page.getByRole('button',{name:'空链表判定',exact:true}).click();await page.getByRole('dialog').getByText('先检查 head 是否为空，再访问 next。',{exact:true}).waitFor();await page.keyboard.press('Escape');
 await tab('助手');await fits('assistant');await page.screenshot({path:path.join(shots,'assistant.png')});
 await more('设置');await fits('settings');assert.equal(await page.getByText('开机启动',{exact:true}).count(),0);await page.getByRole('button',{name:'＋ 添加科目',exact:true}).click();await page.getByLabel('科目 5',{exact:true}).fill('法学');await page.getByRole('button',{name:'保存科目',exact:true}).click();await page.waitForFunction(()=>window.__ui.get().subjects.includes('法学'));
 await page.getByLabel('考试日期',{exact:true}).fill('2028-12-23');await page.getByRole('button',{name:'保存个人资料',exact:true}).click();await page.waitForFunction(()=>window.__ui.get().examDate==='2028-12-23');await page.screenshot({path:path.join(shots,'settings.png')});
 for(const theme of ['light','dark']){
  if(theme==='dark'){await more('设置');await page.locator('.theme-control').click();}
  for(const size of [{width:360,height:740},{width:430,height:932},{width:667,height:375}]){
   await page.setViewportSize(size);
   for(const [tabName,file] of [['今天','today'],['计划','plan'],['专注','focus'],['错题','notes'],['助手','ai']]){await tab(tabName);await fits(`${theme}-${size.width}-${file}`);await page.screenshot({path:path.join(shots,`${theme}-${size.width}-${file}.png`)});}
   for(const name of ['学习日历','学习统计','设置','账号与同步']){await more(name);await fits(`${theme}-${size.width}-${name}`);}
  }
 }
 assert.deepEqual(errors,[]);console.log('PASS mobile UI: touch navigation and menus, quick/copy/restart, custom subjects, countdown, background focus, assistant visibility, 9 pages, both themes, 360/390/430 portrait and 667 landscape without clipping');
}finally{await browser?.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);process.exitCode=1;});
