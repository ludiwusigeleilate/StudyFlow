'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path'),{chromium}=require('playwright'),root=path.resolve(__dirname,'../dist');
const server=http.createServer((req,res)=>{const target=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/^\/$/,'/index.html'));if(!target.startsWith(root+path.sep)){res.writeHead(403).end();return;}try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css'})[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));}catch{res.writeHead(404).end();}});
(async()=>{let browser;try{await new Promise(r=>server.listen(0,'127.0.0.1',r));browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});for(const width of [1440,390]){const mobile=width<600,context=await browser.newContext({viewport:{width,height:1000},isMobile:mobile,hasTouch:mobile,timezoneId:'Asia/Shanghai'});await context.addInitScript(require('./ui-fixture.cjs'));await context.addInitScript(()=>{const initial=window.__ui.get();initial.page='home';window.studyflowDesktop.loadData=async()=>({ok:true,data:initial,workspaceId:'ui-account'});window.__ui.freeConfigured=true;window.__ui.skillCalls=[];window.studyflowDesktop.askAI=async input=>{window.__ui.skillCalls.push(input);return {ok:true,answer:'{"reply":"先确认具体章节和目标，再生成预览。","actions":[]}'};};});const page=await context.newPage();await page.goto(`http://127.0.0.1:${server.address().port}/`);const guide=page.getByRole('dialog',{name:'互动使用指引'});if(await guide.isVisible().catch(()=>false))await guide.getByRole('button',{name:'不再提示'}).click();if(mobile)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'小砚',exact:true}).click();else await page.getByRole('navigation',{name:'学习空间'}).getByRole('button',{name:'小砚',exact:true}).click();await page.getByRole('heading',{name:'小砚',exact:true}).waitFor();assert.equal(await page.locator('.agent-tools-button,.agent-catalog-entry').count(),0,'no separate catalogue competes with chat');
if(mobile){
 const composer=page.getByLabel('学习问题',{exact:true}),trigger=page.getByRole('button',{name:'添加附件或选择能力'});
 for(const size of [{width:932,height:430},{width:360,height:300},{width:800,height:165}]){
  await composer.fill('/规划 接下来两周每天复习数学');await composer.focus();
  await page.setViewportSize(size);
  await page.waitForFunction(height=>innerHeight===height,size.height);
  for(const control of [composer,trigger,page.getByRole('button',{name:'发送',exact:true})]){
   assert(await control.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.top>=0&&r.bottom<=innerHeight&&[r.top+3,r.bottom-3].every(y=>el.contains(document.elementFromPoint(r.x+r.width/2,y)));
   }),'composer controls must remain tappable at height '+size.height);
  }
  await trigger.tap();
  const list=page.locator('.skill-menu-list');
  assert(await list.evaluate(el=>el.clientHeight>=44),'skill list collapsed at height '+size.height);
  await page.getByRole('button',{name:'填入制定复习计划示例'}).tap({timeout:3000});
  assert.match(await composer.inputValue(),/^\/规划 /);
  assert.equal(await page.evaluate(()=>window.__ui.skillCalls.length),0);
 }
 await page.evaluate(()=>document.documentElement.classList.add('keyboard-visible'));
 await page.setViewportSize({width:360,height:300});
 await page.locator('input.skill-image-input').setInputFiles({name:'note.jpg',mimeType:'image/jpeg',buffer:Buffer.from(require('./photo-fixture.json').data.split(',')[1],'base64')});
 await page.locator('.note-images img').first().waitFor({timeout:3000});
 assert(await page.locator('.mobile-bottom-nav').isHidden());
 assert(await page.locator('.agent-thread').evaluate(el=>el.clientHeight>=60),'attachment should leave room for the conversation');
 assert(await page.locator('.agent-composer button[type=submit]').evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}));
 await page.evaluate(()=>document.documentElement.classList.remove('keyboard-visible'));
 await page.setViewportSize({width,height:1000});
 await page.getByRole('button',{name:/移除图片/}).tap();
 await trigger.tap();
 await page.evaluate(()=>window.__ui.widgetAction({type:'back'}));
 await page.locator('.skill-menu-panel').waitFor({state:'hidden',timeout:2000});
 assert.equal(await trigger.getAttribute('aria-expanded'),'false');
 await page.getByRole('navigation',{name:'手机学习导航'}).waitFor();
}
await page.getByRole('button',{name:'添加附件或选择能力'}).click();await page.getByRole('button',{name:'填入制定复习计划示例'}).click();assert.match(await page.getByLabel('学习问题',{exact:true}).inputValue(),/^\/规划 /);assert.equal(await page.evaluate(()=>window.__ui.skillCalls.length),0,'selection never sends paid request');
await page.getByLabel('学习问题',{exact:true}).fill('/unknown 删除任务');await page.getByRole('button',{name:'发送',exact:true}).click();await page.getByRole('alert').filter({hasText:'未知指令'}).waitFor();assert.equal(await page.evaluate(()=>window.__ui.skillCalls.length),0);
await page.getByLabel('学习问题',{exact:true}).fill('/规划');await page.getByRole('button',{name:'发送',exact:true}).click();await page.getByRole('alert').filter({hasText:'具体需求'}).waitFor();assert.equal(await page.evaluate(()=>window.__ui.skillCalls.length),0);
await page.getByLabel('学习问题',{exact:true}).fill('/plan 明天复习数学基础，请先确认章节');await page.getByRole('button',{name:'发送',exact:true}).click();await page.waitForFunction(()=>window.__ui.skillCalls.length===1);assert.match(await page.evaluate(()=>JSON.parse(window.__ui.skillCalls[0].question).request),/请结合本次对话、我的学习档案/);await page.getByText('先确认具体章节和目标，再生成预览。',{exact:true}).waitFor();
await page.getByLabel('学习问题',{exact:true}).fill('把明天的任务移到后天');assert.equal(await page.locator('.agent-selected-skill').count(),0,'natural language does not select a skill locally');await page.getByRole('button',{name:'发送',exact:true}).click();await page.waitForFunction(()=>window.__ui.skillCalls.length===2);assert.equal(JSON.parse(await page.evaluate(()=>window.__ui.skillCalls[1].question)).request,'把明天的任务移到后天','the model receives the original request for intent routing');
await page.getByRole('button',{name:'添加附件或选择能力'}).click();const menu=page.getByRole('region',{name:'智能体能力与附件'});await menu.waitFor();assert.equal(await menu.getByRole('button',{name:'工具与执行记录',exact:true}).count(),0,'the user-facing menu only contains selectable skills and attachments');await page.getByRole('button',{name:'添加附件或选择能力'}).click();assert.equal(await page.getByRole('button',{name:'添加附件或选择能力'}).evaluate(el=>el===document.activeElement),true);await context.close();}console.log('PASS skill UI: desktop/mobile composer menu/examples, no unsolicited calls, slash validation, aliases and natural language');}finally{await browser?.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);process.exitCode=1;});
