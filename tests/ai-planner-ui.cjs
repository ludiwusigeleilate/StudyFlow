'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist'),shots=path.resolve(__dirname,'../test-results/ai-planner');
const server=http.createServer((req,res)=>{
 const target=path.resolve(root,'.'+(new URL(req.url,'http://localhost').pathname==='/'?'/index.html':new URL(req.url,'http://localhost').pathname));
 if(!target.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
 try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'})[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));}catch{res.writeHead(404);res.end();}
});
(async()=>{let browser;try{
 fs.mkdirSync(shots,{recursive:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 browser=await chromium.launch({headless:true,args:['--no-sandbox'],executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
 for(const mobile of [false,true])for(const theme of ['light','dark']){
  const context=await browser.newContext({viewport:mobile?{width:360,height:800}:{width:1360,height:900},isMobile:mobile,hasTouch:mobile,timezoneId:'Asia/Shanghai'});
  await context.addInitScript({content:`(${require('./ui-fixture.cjs').toString()})();
   const initial=window.__ui.get();initial.page='plan';initial.theme=${JSON.stringify(theme)};localStorage.setItem('studyflow-ui-fixture',JSON.stringify(initial));
   const load=window.studyflowDesktop.loadData;window.studyflowDesktop.loadData=async()=>{const r=await load();r.data.page='plan';r.data.theme=${JSON.stringify(theme)};return r;};
   ${mobile?"window.studyflowDesktop.platform='mobile';":''}
   window.__ui.calls=0;window.studyflowDesktop.askAI=async input=>{window.__ui.aiInput=input;window.__ui.calls++;return await new Promise(resolve=>{window.__ui.resolvePlan=resolve;});};
   window.studyflowDesktop.workspaceCheckpoint=async()=>{if(window.__ui.checkpointFail)return {ok:false,error:'fixture checkpoint failure'};if(window.__ui.holdCheckpoint)await new Promise(resolve=>{window.__ui.resolveCheckpoint=resolve;});return {ok:true};};
  `});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);await page.getByRole('heading',{name:'学习计划',exact:true}).waitFor();
  const planner=page.locator('.ai-planner');await planner.locator('summary').click();
  const submit=planner.getByRole('button',{name:'生成 AI 计划预览',exact:true});assert(await submit.isDisabled());
  await planner.getByLabel('智谱 API Key',{exact:true}).fill('fixture-zhipu-planner-key');await planner.getByRole('button',{name:'连接模型',exact:true}).click();
  const dates=await page.evaluate(()=>{const d=new Date();d.setDate(d.getDate()+1);const start=d.toLocaleDateString('sv-SE');d.setDate(d.getDate()+6);return [start,d.toLocaleDateString('sv-SE')];});
  await planner.getByLabel('学习目标',{exact:true}).fill('复习树和图，结合练习和复盘');
  await planner.getByLabel('当前进度与学习资料',{exact:true}).fill('已学二叉树，使用自己的讲义');
  await planner.getByLabel('规划开始',{exact:true}).fill(dates[0]);await planner.getByLabel('本阶段截止',{exact:true}).fill(dates[1]);
  await planner.getByLabel('每日总学习上限（分钟）',{exact:true}).fill('180');
  await page.evaluate(()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true})));
  assert.equal(await page.evaluate(()=>window.__ui.calls),0,'IME never submits');
  assert(await page.locator('.content-container').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'form fits viewport');
  await planner.getByLabel('学习目标',{exact:true}).scrollIntoViewIfNeeded();await page.screenshot({path:path.join(shots,`${mobile?'mobile':'desktop'}-${theme}-form.png`)});
  const base=await page.evaluate(()=>window.__ui.get().tasks.length);
  const plan=JSON.stringify({summary:'先复习树的遍历，再做练习并记录错因。图论留待下一阶段。',tasks:[{title:'AI 树的遍历',subject:'408',minutes:30,description:'闭卷写出三种遍历，完成五道练习',dayOffset:0},{title:'AI 遍历练习',subject:'408',minutes:30,description:'完成五道题并复盘错因',dayOffset:0}]});
  const resolve=answer=>page.evaluate(answer=>window.__ui.resolvePlan({ok:true,answer}),answer);
  // Cancelled and malformed answers must not write anything.
  await submit.click();await planner.getByRole('button',{name:'取消本次生成',exact:true}).click();await resolve(plan);
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.length),base);
  await submit.click();await resolve('not JSON');await planner.getByRole('alert').filter({hasText:'JSON'}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.length),base);
  // Generating a valid proposal must not write tasks before confirmation.
  await submit.click();await resolve(plan);
  await page.waitForFunction(()=>!document.querySelector('.ai-planner fieldset').disabled);
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.length),base,'AI generation must only preview until explicitly confirmed');
  await planner.getByRole('region',{name:'AI 计划预览'}).waitFor();
  await planner.getByLabel('任务 1 名称',{exact:true}).fill('AI 修改后的任务');
  await planner.getByLabel('任务 1 时长（分钟）',{exact:true}).fill('45');
  await planner.getByLabel('加入任务 2',{exact:true}).uncheck();
  await planner.getByRole('button',{name:'确认加入 1 项任务',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.length),base,'editing and exclusion never write');
  await planner.getByRole('button',{name:'取消预览',exact:true}).click();
  // A valid but oversized proposal stays editable so exclusion can make it fit.
  await planner.getByLabel('本阶段截止',{exact:true}).fill(dates[0]);
  await submit.click();await resolve(JSON.stringify({summary:'需要删减的计划',tasks:[{title:'长任务一',subject:'408',minutes:90,description:'先做练习',dayOffset:0},{title:'长任务二',subject:'408',minutes:90,description:'再复盘',dayOffset:0}]}));
  await page.waitForFunction(()=>!document.querySelector('.ai-planner fieldset').disabled);
  assert.equal(await planner.getByRole('region',{name:'AI 计划预览'}).count(),1,'capacity failure must retain an editable proposal');
  await planner.getByLabel('加入任务 2',{exact:true}).uncheck();
  assert(await planner.getByRole('button',{name:'确认加入 1 项任务',exact:true}).isEnabled());
  await planner.getByRole('button',{name:'取消预览',exact:true}).click();
  await planner.getByLabel('本阶段截止',{exact:true}).fill(dates[1]);
  // Failed checkpoints cannot fall through to an insertion.
  await page.evaluate(()=>{window.__ui.checkpointFail=true;});await submit.click();await resolve(plan);
  await planner.getByRole('button',{name:'确认加入 2 项任务',exact:true}).click();
  await planner.getByRole('alert').filter({hasText:'备份原日程'}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.length),base);await page.evaluate(()=>{window.__ui.checkpointFail=false;});
  // A sync arriving while the checkpoint is pending invalidates the confirmed slots.
  await page.evaluate(()=>{window.__ui.holdCheckpoint=true;});
  await planner.getByRole('button',{name:'确认加入 2 项任务',exact:true}).click();
  await page.waitForFunction(()=>!!window.__ui.resolveCheckpoint);
  await page.evaluate(date=>{const before=window.__ui.get(),snapshot=JSON.parse(JSON.stringify(before));snapshot.tasks.push({id:98,title:'备份期间同步的课程',subject:'数学',minutes:60,actual:0,done:false,priority:'高',due:date,start:'19:00',end:'20:00'});window.__ui.emit({workspaceId:'ui-account',before,snapshot});},dates[0]);
  await page.waitForFunction(()=>window.__ui.get().tasks.some(t=>t.id===98));
  await page.evaluate(()=>{window.__ui.holdCheckpoint=false;window.__ui.resolveCheckpoint();});
  await planner.getByRole('alert').filter({hasText:'变化'}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.filter(t=>t.title.startsWith('AI ')).length),0,'stale checkpoint preview cannot insert tasks');
  await page.evaluate(()=>{const before=window.__ui.get(),snapshot=JSON.parse(JSON.stringify(before));snapshot.tasks=snapshot.tasks.filter(t=>t.id!==98);window.__ui.emit({workspaceId:'ui-account',before,snapshot});});
  await page.waitForFunction(()=>!window.__ui.get().tasks.some(t=>t.id===98));
  // Confirmation saves only the edited, selected content.
  await planner.getByLabel('任务 1 名称',{exact:true}).fill('AI 编辑后确认');
  await planner.getByLabel('任务 1 时长（分钟）',{exact:true}).fill('45');
  await planner.getByLabel('加入任务 2',{exact:true}).uncheck();
  await planner.getByRole('button',{name:'确认加入 1 项任务',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().tasks.some(t=>t.title==='AI 编辑后确认'));
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.find(t=>t.title==='AI 编辑后确认').minutes),45);
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.length),base+1);
  await planner.getByRole('button',{name:'撤销上次 AI 添加',exact:true}).click();
  await page.waitForFunction(count=>window.__ui.get().tasks.length===count,base);
  // Add a new busy event while the request is pending; placement uses current state.
  await submit.click();const calls=await page.evaluate(()=>window.__ui.calls);
  await planner.locator('form').evaluate(form=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  assert.equal(await page.evaluate(()=>window.__ui.calls),calls,'submission locked');
  await page.evaluate(date=>{const before=window.__ui.get(),snapshot=JSON.parse(JSON.stringify(before));snapshot.tasks.push({id:99,title:'刚同步的课程',subject:'数学',minutes:60,actual:0,done:false,priority:'高',due:date,start:'19:00',end:'20:00'});window.__ui.emit({workspaceId:'ui-account',before,snapshot});},dates[0]);
  await resolve(plan);await planner.getByRole('region',{name:'AI 计划预览'}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.filter(t=>t.title.startsWith('AI ')).length),0);
  await planner.getByRole('region',{name:'AI 计划预览'}).scrollIntoViewIfNeeded();await page.screenshot({path:path.join(shots,`${mobile?'mobile':'desktop'}-${theme}-preview.png`)});
  await planner.getByRole('button',{name:'确认加入 2 项任务',exact:true}).click();await planner.getByRole('status').filter({hasText:'已自动加入 2 项'}).waitFor();
  const added=await page.evaluate(()=>window.__ui.get().tasks.filter(t=>t.title.startsWith('AI ')));
  assert.equal(added.length,2);assert.equal(added[0].start,'20:10');assert.equal(added[1].start,'20:50');
  const sent=await page.evaluate(()=>window.__ui.aiInput);
  assert.equal(sent.purpose,'plan');assert(!sent.question.includes('链表边界条件'));assert(!sent.question.includes('fixture@example'));
  await planner.getByRole('button',{name:'撤销上次 AI 添加',exact:true}).scrollIntoViewIfNeeded();await page.screenshot({path:path.join(shots,`${mobile?'mobile':'desktop'}-${theme}-result.png`)});
  // Preserve a task the user has completed since this batch was created.
  await page.evaluate(id=>{const before=window.__ui.get(),snapshot=JSON.parse(JSON.stringify(before));snapshot.tasks.find(t=>t.id===id).done=true;window.__ui.emit({workspaceId:'ui-account',before,snapshot});},added[0].id);
  await planner.getByRole('button',{name:'撤销上次 AI 添加',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().tasks.filter(t=>t.title.startsWith('AI ')).length===1);
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.find(t=>t.title.startsWith('AI ')).done),true);
  await submit.click();await resolve(plan);await planner.getByRole('alert').filter({hasText:'相同 AI 任务'}).waitFor();
  // Leaving the page during generation also discards the late answer.
  await submit.click();
  if(mobile)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'今天',exact:true}).click();
  else await page.locator('.desktop-nav').getByRole('button',{name:'今日总览',exact:true}).click();
  await page.getByRole('heading',{name:'今日总览',exact:true}).waitFor();await resolve(plan);
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.filter(t=>t.title.startsWith('AI ')).length),1);
  await page.reload();await page.getByRole('heading',{name:'学习计划',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.filter(t=>t.title.startsWith('AI ')).length),1,'AI tasks persist across restart');
  assert.equal(await page.evaluate(()=>window.__ui.get().mode),'fixed');assert.deepEqual(errors,[]);
  await context.close();
 }
 console.log('PASS AI planning UI: desktop/mobile, both themes, connection, editable preview, explicit confirmation, concurrent sync, cancellation, checkpoint failure, duplicate lock, safe undo and restart');
}finally{await browser?.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);process.exitCode=1;});
