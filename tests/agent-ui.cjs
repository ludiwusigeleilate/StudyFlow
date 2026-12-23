'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist'),shots=path.resolve(__dirname,'../test-results/agent');
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname,target=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
 if(!target.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
 try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'})[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));}catch{res.writeHead(404);res.end();}
});
(async()=>{let browser;try{
 fs.mkdirSync(shots,{recursive:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
 for(const [width,appearance,theme] of [[1440,'journal','light'],[1440,'ghibli','light'],[390,'journal','light'],[390,'ghibli','light'],[360,'ghibli','dark']]){
  const mobile=width<760,context=await browser.newContext({viewport:{width,height:1000},isMobile:mobile,hasTouch:mobile,timezoneId:'Asia/Shanghai'});
  await context.addInitScript(require('./ui-fixture.cjs'));
  await context.addInitScript(({appearance,theme,mobile})=>{
   const initial=window.__ui.get();initial.page='home';initial.compactSidebar=false;initial.settings.appearance=appearance;initial.theme=theme;
  if(appearance==='ghibli'){initial.settings.examToolsEnabled=true;initial.examDate='2030-12-20';}
   window.studyflowDesktop.loadData=async()=>({ok:true,data:initial,workspaceId:'ui-account'});if(mobile)window.studyflowDesktop.platform='mobile';
   window.__ui.freeConfigured=true;window.__ui.calls=[];
   window.studyflowDesktop.askAI=async input=>{
    window.__ui.calls.push(input);const date=new Date();date.setDate(date.getDate()+1);const tomorrow=date.toLocaleDateString('sv-SE');
    if(input.purpose==='note_organize')return {ok:true,answer:'题目原文：x² = 1\n关键条件：未提供\n我的错误：未提供\n正确思路与推导：待核对\n关键结论：x = ±1\n下次检查：检查符号'};
    if(input.purpose==='plan')return {ok:true,searchQuery:'考研 数学 复习规划',webSources:[{title:'示例备考参考',url:'https://yz.chsi.com.cn/',kind:'官方信息',date:'',summary:'备考参考'}],answer:JSON.stringify({summary:'按可用时间完成基础巩固，先学后练。',tasks:[{title:'智能体数学极限练习',description:'先回顾概念，再完成基础题与复盘。',subject:'数学',minutes:30,dayOffset:0},{title:'跳过的练习',description:'仅供勾选',subject:'数学',minutes:20,dayOffset:0}]})};
    const request=JSON.parse(input.question).request;
    if(request.includes('每天学数学连续十四天'))return {ok:true,answer:JSON.stringify({reply:'我会按每天重复创建，并逐日列出供你核对。',actions:[{type:'tool',tool:'create_task_series',args:{values:{title:'智能体每日数学复习',subject:'数学',minutes:30,priority:'中',due:tomorrow},rule:'daily',count:14}}]})};
    if(request.includes('整理这道错题'))return {ok:true,answer:JSON.stringify({reply:'我会调用错题整理能力。',actions:[{type:'tool',tool:'organize_notes',args:{}}]})};
    if(request.includes('生成'))return {ok:true,answer:JSON.stringify({reply:'我会调用规划工具，并在添加任务前让你确认。',actions:[{type:'create_plan',goal:'数学极限基础巩固',startDate:tomorrow,endDate:tomorrow}]})};
    return {ok:true,answer:JSON.stringify({reply:'先明确边界条件，再用例题验证。',actions:[]})};
   };
  },{appearance,theme,mobile});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const guide=page.getByRole('dialog',{name:'互动使用指引'});if(await guide.isVisible().catch(()=>false))await guide.getByRole('button',{name:'不再提示'}).click();
  const agentHeading=page.locator('.agent-conversation-heading h1');if(mobile&&!await agentHeading.isVisible().catch(()=>false))await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'小砚',exact:true}).click();
  await agentHeading.waitFor();
   const graphLoaded=()=>page.evaluate(()=>performance.getEntriesByType('resource').some(r=>r.name.includes('/agent-graph-')));
  assert.equal(await graphLoaded(),false,'idle agent skips the graph bundle');
  await page.locator('.agent-composer textarea').waitFor();
  if(appearance==='ghibli'){
   await page.getByRole('button',{name:'安排下周复习'}).click();
   assert.match(await page.getByLabel('学习问题',{exact:true}).inputValue(),/章节进度/);
   assert(await page.locator('.agent-composer textarea').evaluate(el=>el.scrollHeight<=el.clientHeight+1),'preset fits without hidden lines');
  }
  assert.equal(await page.evaluate(()=>window.__ui.calls.length),0,'homepage uses offline advice without paid calls');
  await page.getByRole('button',{name:'添加附件或选择能力'}).click();const skills=page.getByRole('region',{name:'智能体能力与附件'});assert(await skills.isVisible());assert((await skills.innerText()).includes('任务与计划'));await page.getByRole('button',{name:'添加附件或选择能力'}).click();
  assert(await page.locator('.content-container').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'no horizontal overflow');
  await page.screenshot({path:path.join(shots,`${width}-${appearance}-${theme}-home.png`),fullPage:true});
  await page.getByLabel('学习问题',{exact:true}).fill('帮我生成明天的数学复习计划');await page.getByRole('button',{name:'发送',exact:true}).click();
  const preview=page.getByRole('region',{name:'智能体计划预览'});await preview.waitFor();assert(await graphLoaded());
  const before=await page.evaluate(()=>window.__ui.get().tasks.length);assert.equal(await page.evaluate(()=>JSON.parse(window.__ui.calls[1].question).existingTasks),undefined);
  assert.equal(await page.evaluate(()=>window.__ui.calls.length),2,'one assistant turn plus one bounded plan tool call');
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.some(t=>t.title==='智能体数学极限练习')),false,'preview never writes');
  let callBaseline=2;
  if(width===1440&&appearance==='journal'){
   await page.reload();await page.locator('.agent-conversation-heading h1').waitFor();await preview.waitFor();
   assert.equal(await page.evaluate(()=>window.__ui.get().tasks.some(t=>t.title==='智能体数学极限练习')),false,'restoring an approval preview does not write');
   assert.equal(await page.evaluate(()=>window.__ui.calls.length),0,'restoring a preview does not repeat model calls');
   callBaseline=0;
  }
  await preview.getByText('勾选与编辑任务').click();
  await preview.locator('.plan-pick input[type=checkbox]').last().uncheck();
  await preview.getByLabel('计划分钟').first().fill('35');
  await preview.getByRole('button',{name:/重新预览/}).click();
  await preview.getByText(/35 分钟/).first().waitFor({timeout:4000});
  assert.equal(await preview.locator('.agent-plan-row').count(),1);
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.length),before);
  await page.getByRole('button',{name:'确认加入日程',exact:true}).click();await page.waitForFunction(()=>window.__ui.get().tasks.some(t=>t.title==='智能体数学极限练习'));
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.length),before+1);
  await page.getByRole('button',{name:'撤销上次生成计划',exact:true}).click();await page.waitForFunction(()=>!window.__ui.get().tasks.some(t=>t.title==='智能体数学极限练习'));
  const message=await page.locator('.agent-chat').innerText();
  if(mobile)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'计划',exact:true}).click();
  else await page.getByRole('navigation',{name:'学习空间'}).getByRole('button',{name:'计划与日历',exact:true}).click();
  assert.equal(await page.locator('.ai-planner').count(),0,'plan page has no independent AI form');
  await page.locator('.agent-context-entry').click();await page.locator('.agent-conversation-heading h1').waitFor();
  assert.equal(await page.locator('.agent-chat').innerText(),message,'conversation survives navigation');
  assert((await page.getByLabel('学习问题',{exact:true}).inputValue()).includes('学习计划'),'workspace context reaches the same agent');
  await page.getByLabel('学习问题',{exact:true}).fill('怎样理解边界条件');await page.getByRole('button',{name:'发送',exact:true}).click();await page.getByText('先明确边界条件，再用例题验证。',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.calls.length),callBaseline+1,'normal chat adds only one call');
  await page.getByLabel('学习问题',{exact:true}).fill('整理这道错题：x^2 = 1');await page.getByRole('button',{name:'发送',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.agent-chat')?.innerText.includes('题目原文：x² = 1'));
  assert.deepEqual(await page.evaluate(()=>window.__ui.calls.slice(-2).map(call=>call.purpose)),['assistant','note_organize'],'the model selects and invokes the organizer capability');
  const taskCountBeforeSeries=await page.evaluate(()=>window.__ui.get().tasks.length);await page.getByLabel('学习问题',{exact:true}).fill('每天学数学连续十四天');await page.getByRole('button',{name:'发送',exact:true}).click();const seriesPreview=page.getByRole('region',{name:'智能体工具操作预览'});await seriesPreview.waitFor();assert((await seriesPreview.innerText()).includes('14 项任务'),await seriesPreview.innerText());assert.equal(await page.evaluate(()=>window.__ui.get().tasks.length),taskCountBeforeSeries,'a repeating series remains a preview until confirmation');
  await seriesPreview.getByRole('button',{name:'确认执行工具'}).click();await page.waitForFunction(before=>window.__ui.get().tasks.length===before+14,taskCountBeforeSeries);
  await page.evaluate(()=>{window.__ui.batchCalls=0;window.studyflowDesktop.askAI=async input=>{
    const question=JSON.parse(input.question);window.__ui.batchCalls++;
    const date=new Date();date.setDate(date.getDate()+2);
    const items=['数学','英语','408'].map(subject=>({subject,title:subject+'基础复习',due:date.toLocaleDateString('sv-SE'),priority:'中',minutes:30}));
    const count=question.validationError?14:200;
    return {ok:true,answer:JSON.stringify({reply:'请核对三科安排',actions:[{type:'tool',tool:'create_task_series',args:{items,rule:'daily',count}}]})};
  };});
  await page.getByLabel('学习问题',{exact:true}).fill('这三科都安排两周，每天各半小时');await page.getByRole('button',{name:'发送',exact:true}).click();
  await seriesPreview.waitFor({timeout:5000});
  assert.equal(await page.evaluate(()=>window.__ui.batchCalls),2);
  assert.match(await seriesPreview.innerText(),/42 项任务/);
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.length),taskCountBeforeSeries+14);
  await seriesPreview.getByRole('button',{name:'确认执行工具'}).click();
  await page.waitForFunction(before=>window.__ui.get().tasks.length===before+56,taskCountBeforeSeries);
  await page.evaluate(()=>{window.__ui.queryCalls=0;window.studyflowDesktop.askAI=async input=>{window.__ui.queryCalls++;window.__ui.queryInput=input;return {ok:true,answer:JSON.stringify(window.__ui.queryCalls===1?{reply:'先核对安排',actions:[{type:'query',tool:'get_schedule',args:{}}]}:{reply:'已通过工具核对本次授权日程。',actions:[]})};};});
  await page.getByLabel('学习问题',{exact:true}).fill('帮我检查今天的学习安排');await page.getByRole('button',{name:'发送',exact:true}).click();await page.getByText('已通过工具核对本次授权日程。',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.__ui.queryCalls),2);assert.equal(await page.evaluate(()=>JSON.parse(window.__ui.queryInput.question).toolResults[0].tool),'get_schedule');
  await page.evaluate(()=>{window.studyflowDesktop.askAI=async input=>{
    const {today,toolResults}=JSON.parse(input.question);
    return {ok:true,answer:JSON.stringify(toolResults?{reply:'已核对复盘',actions:[]}:{reply:'核对数据',actions:[{type:'query',tool:'generate_review',args:{date:today,subject:'408'}}]})};
  };});
  await page.getByLabel('学习问题',{exact:true}).fill('今天408学得怎么样？');await page.getByRole('button',{name:'发送',exact:true}).click();
  await page.getByRole('heading',{name:/学习复盘 ·/}).waitFor();
  const review=page.locator('.agent-review').last();
  assert.equal(await review.count(),1);
  assert.match(await review.locator('h3').innerText(),/408/);
  assert.doesNotMatch(await review.locator('h3').innerText(),/ 至 /);
  assert.match(await review.textContent(),/计划 60 分钟/);
  const scope=page.locator('.ai-chat-item.you .agent-read-scope').last();
  assert.equal(await scope.evaluate(el=>el.open),false);
  await scope.locator('summary').click();
  assert.match(await scope.innerText(),/项任务/);
  await scope.locator('summary').click();
  await review.scrollIntoViewIfNeeded();
  assert(await review.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.screenshot({path:path.join(shots,width+'-'+appearance+'-'+theme+'-review.png')});
  const beforeReview=await page.evaluate(()=>window.__ui.get().tasks.length);
  await review.getByRole('button',{name:/^安排：/}).first().click();
  const dialog=page.getByRole('dialog',{name:'待确认任务清单'});
  await dialog.waitFor({timeout:3000});
  assert.match(await dialog.innerText(),/25 分钟/);
  await dialog.getByRole('button',{name:'取消计划'}).click();
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.length),beforeReview);

  await page.evaluate(()=>{window.studyflowDesktop.askAI=async()=>new Promise(resolve=>window.__ui.finishHeld=resolve);});
  await page.getByLabel('学习问题',{exact:true}).fill('解释一下链表');await page.getByRole('button',{name:'发送',exact:true}).click();await page.waitForFunction(()=>!!window.__ui.finishHeld);
  if(mobile)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'计划',exact:true}).click();
  else await page.getByRole('navigation',{name:'学习空间'}).getByRole('button',{name:'计划与日历',exact:true}).click();
  await page.locator('.agent-context-entry').click();await page.evaluate(()=>window.__ui.finishHeld({ok:true,answer:JSON.stringify({reply:'边界已经说明。',actions:[]})}));
  await page.waitForFunction(()=>document.querySelector('.agent-composer textarea').value.includes('学习计划'));
  const revisionId=await page.evaluate(()=>window.__ui.get().settings.planHistory?.[0]?.id);assert(revisionId,'confirmed plan changes have persisted records');
  await page.screenshot({path:path.join(shots,`${width}-${appearance}-${theme}-conversation.png`),fullPage:true});
  await page.evaluate(()=>{
    window.studyflowDesktop.askAI=async input=>{
      const q=JSON.parse(input.question);
      window.__ui.last=q;
      return {ok:true,answer:JSON.stringify({reply:'偏好预览',actions:['查看','数学任务先别动'].includes(q.request)?[]:[{type:'save_user_preference',values:{studyPreference:q.request==='清除'?'':q.request}}]})};
    };
  });
  const send=async text=>{await page.getByLabel('学习问题',{exact:true}).fill(text);await page.getByRole('button',{name:'发送',exact:true}).click()};
  const saved=()=>page.evaluate(()=>window.__ui.get().settings.learningProfile?.preferences||'');
  await send('数学任务先别动');
  await page.locator('.ai-chat-item.ai').last().waitFor();
  for(const [text,cancel] of [['偏好早上',true],['偏好早上',false],['改成晚间',false],['清除',false]]){
    const old=await saved();
    await send(text);
    await page.locator('.assistant-preferences').waitFor();
    assert.equal(await page.evaluate(()=>window.__ui.last.learning.learningProfile?.preferences||''),old);
    assert.equal(await saved(),old);
    await page.getByRole('button',{name:cancel?'取消调整':'确认应用调整'}).click();
    await page.locator('.assistant-preferences').waitFor({state:'hidden'});
    await page.waitForFunction(expected=>(window.__ui.get().settings.learningProfile?.preferences||'')===expected,cancel?old:text==='清除'?'':text);
  }
  await send('查看');
  await page.waitForFunction(()=>window.__ui.last?.request==='查看');
  const last=await page.evaluate(()=>window.__ui.last);
  assert(last.history.some(m=>m.content.includes('数学任务先别动')));
  assert(!/改成晚间|偏好早上/.test(JSON.stringify(last)),'cleared preferences leaked through learning data');
  assert(!last.history.some(m=>/改成晚间|偏好早上/.test(m.content)));
  assert.deepEqual(errors,[]);await context.close();
 }
 console.log('PASS agent UI: desktop/mobile themes, no idle calls, plan preview/restore/apply/undo, read tool loop, contextual entry, navigation and overflow');
}finally{await browser?.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);process.exitCode=1;});
