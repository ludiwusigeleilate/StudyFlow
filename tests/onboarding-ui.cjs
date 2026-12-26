'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist');
const server=http.createServer((req,res)=>{const pathname=new URL(req.url,'http://localhost').pathname,target=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));if(!target.startsWith(root+path.sep)){res.writeHead(403).end();return;}try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css'})[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));}catch{res.writeHead(404).end();}});
async function contextFor(browser,{guest=false,width=1360}={}){const context=await browser.newContext({viewport:{width,height:900},isMobile:width<600,hasTouch:width<600,timezoneId:'Asia/Shanghai'});await context.addInitScript(require('./ui-fixture.cjs'));await context.addInitScript(({guest})=>{const load=window.studyflowDesktop.loadData;window.studyflowDesktop.loadData=async()=>{const result=await load();if(!localStorage.getItem('studyflow-ui-fixture'))result.data.settings.onboardingVersion=0;return result;};if(guest)window.studyflowDesktop.cloudStatus=async()=>({configured:true,managed:true,user:null,workspace:{kind:'guest',workspaceId:'ui-guest'}});}, {guest});return context;}
(async()=>{let browser;try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));browser=await chromium.launch({headless:true,args:['--no-sandbox'],executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});const url=`http://127.0.0.1:${server.address().port}/`;
 for(const width of [1360,390]){const mobile=width<600,context=await contextFor(browser,{width}),page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));await page.goto(url);const tour=page.getByRole('dialog',{name:'互动使用指引'});await tour.waitFor();assert.match(await tour.innerText(),/先从一项小任务开始/);const baseline=await page.evaluate(()=>{const state=window.__ui.get();return {tasks:state.tasks,sessions:state.sessions,notes:state.notes,checkins:state.checkins,aiInput:window.__ui.aiInput||null};});
  await tour.getByRole('button',{name:'不再提示'}).click();await page.waitForFunction(()=>window.__ui.get().settings.onboardingDismissed===true);await page.reload();await page.locator('.app-shell').waitFor();assert.equal(await page.getByRole('dialog',{name:'互动使用指引'}).count(),0,'dismissal persists across restart');
  if(mobile)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'我的',exact:true}).click();else{await page.getByRole('button',{name:'个人菜单'}).click();await page.getByRole('button',{name:'全部设置'}).click();}
  await page.getByRole('button',{name:'互动指引',exact:true}).click();await tour.waitFor();assert.match(await tour.innerText(),/互动指引 · 1 \/ 6/);await tour.getByRole('button',{name:'稍后继续'}).click();await page.waitForFunction(()=>!document.querySelector('.study-tour-card'));if(mobile)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'我的',exact:true}).click();else{await page.getByRole('button',{name:'个人菜单'}).click();await page.getByRole('button',{name:'全部设置'}).click();}
  await page.getByRole('button',{name:'打开说明书'}).click();const manual=page.getByRole('dialog',{name:'把学习安排得更顺手'});await manual.waitFor();assert((await manual.innerText()).includes('/改期'));await manual.getByRole('button',{name:'关闭说明书'}).click();
  const final=await page.evaluate(()=>{const state=window.__ui.get();return {tasks:state.tasks,sessions:state.sessions,notes:state.notes,checkins:state.checkins,aiInput:window.__ui.aiInput||null};});assert.deepEqual(final,baseline,'opening guides does not alter study records or call AI');await page.getByRole('button',{name:'打开说明书'}).click();
  await manual.getByRole('button',{name:/^\/改期/}).click();
  assert(!await manual.isVisible(),'using an example closes the manual');
  assert.match(await page.getByLabel('学习问题').inputValue(),/^\/改期/);
  assert.equal(await page.evaluate(()=>window.__ui.aiInput),undefined);
  assert.deepEqual(errors,[]);await context.close();
 }
 for(const width of [1360,360]){
  const context=await contextFor(browser,{width,guest:true}),page=await context.newPage();
  await page.addInitScript(()=>{
    const load=window.studyflowDesktop.loadData;
    window.studyflowDesktop.loadData=async()=>{
      const result=await load();
      result.data.tasks=[];
      result.data.settings.appearance='journal';
      return result;
    };
  });
  await page.goto(url);
  await page.locator('.task-workspace').waitFor();
  assert.equal(await page.locator('.task-workspace .empty-state').count(),1,'show one empty message');
  assert.equal(await page.getByRole('button',{name:'新建任务',exact:true}).count(),1,'one visible create action');
  await context.close();
 }
 for(const width of [1360,360]){
  const context=await contextFor(browser,{width}),page=await context.newPage();
  page.setDefaultTimeout(4000);
  await page.addInitScript(()=>{
    const load=window.studyflowDesktop.loadData;
    window.studyflowDesktop.loadData=async()=>{
      const result=await load();
      if(!localStorage.getItem('studyflow-ui-fixture')){
        result.data.settings.appearance='journal';
        result.data.tasks=[];
      }
      return result;
    };
  });
  await page.goto(url);
  const tour=page.getByRole('dialog',{name:'互动使用指引'});
  const click=async (scope,name)=>scope.getByRole('button',{name,exact:true}).click();
  await click(tour,'下一步');
  await click(page,'新建任务');
  await page.getByLabel('任务名称',{exact:true}).fill('第一条计划');
  await click(tour,'下一步');
  await click(page,'取消');
  assert.match(await tour.innerText(),/点这里创建任务/,'cancel returns to the real create button');
  await click(page,'新建任务');
  await page.waitForFunction(()=>window.__ui.get().settings.onboardingStep===2);
  await page.reload();
  await tour.waitFor();
  assert.match(await tour.innerText(),/点这里创建任务/,'restart never points at a closed editor');
  await click(page,'新建任务');
  await page.getByLabel('任务名称',{exact:true}).fill('完成新手操作');
  await click(tour,'下一步');
  await click(page,'创建任务');
  await click(page,'添加附件或选择能力');
  const box=await tour.boundingBox();
  assert(box.y>=0&&box.y+box.height<=page.viewportSize().height,'completion card fits viewport');
  await click(tour,'完成指引');
  await page.waitForFunction(()=>window.__ui.get().settings.onboardingVersion===2);
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.length),1);
  assert.equal(await page.evaluate(()=>window.__ui.aiInput),undefined);
  await context.close();
 }
 const guestContext=await contextFor(browser,{guest:true}),guest=await guestContext.newPage();await guest.goto(url);await guest.locator('.native-page').first().waitFor();assert.equal(await guest.getByRole('dialog',{name:'互动使用指引'}).count(),0,'guest does not receive automatic onboarding');await guestContext.close();
 console.log('PASS onboarding UI: authenticated desktop/mobile auto-open, persistent dismissal, settings reopen, manual, guest empty state, cancel, resume and full guided creation');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}})().catch(error=>{console.error(error);process.exitCode=1;});
