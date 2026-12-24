'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist'),shots=path.resolve(__dirname,'../test-results/agent-intelligence-phase3');
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname,target=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
 if(!target.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
 try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'})[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));}catch{res.writeHead(404);res.end();}
});
(async()=>{let browser;try{
 fs.mkdirSync(shots,{recursive:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 browser=await chromium.launch({headless:true,args:['--no-sandbox'],executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
 for(const scenario of [{width:1360,height:900,mobile:false,theme:'light'},{width:390,height:844,mobile:true,theme:'dark'}]){
  const {width,height,mobile,theme}=scenario;const context=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,timezoneId:'Asia/Shanghai'});
  await context.addInitScript(require('./ui-fixture.cjs'));
  await context.addInitScript(({mobile,theme})=>{
   const local=n=>{const d=new Date();d.setDate(d.getDate()+n);return d.toLocaleDateString('sv-SE');};
   const days=[local(1),local(2)];
   const initial=window.__ui.get();initial.page='home';initial.theme=theme;initial.sessions=[];initial.events=[];
   initial.tasks=JSON.parse(localStorage.getItem("review-synced")||"null")||[
    {id:701,title:'数学第1天',subject:'数学',due:days[0],minutes:60,priority:'高',start:'08:00',end:'09:00',done:false,actual:0},
    {id:702,title:'英语第1天',subject:'英语',due:days[0],minutes:60,priority:'中',start:'19:00',end:'20:00',done:false,actual:0},
    {id:703,title:'数学第2天',subject:'数学',due:days[1],minutes:60,priority:'高',start:'08:00',end:'09:00',done:false,actual:0},
    {id:704,title:'英语第2天',subject:'英语',due:days[1],minutes:60,priority:'中',start:'19:00',end:'20:00',done:false,actual:0},
   ];
   initial.settings.studyTimetable={windows:[{id:'study',label:'学习时段',kind:'study',weekdays:[0,1,2,3,4,5,6],start:'07:00',end:'23:00'}]};
   window.studyflowDesktop.loadData=async()=>({ok:true,data:initial,workspaceId:'ui-account'});if(mobile)window.studyflowDesktop.platform='mobile';
   window.__ui.freeConfigured=true;window.__ui.calls=[];window.__ui.dates=days;
   window.studyflowDesktop.askAI=async input=>{
    window.__ui.calls.push(input);const q=JSON.parse(input.question),text=q.request;const current=text.includes('本轮消息：')?text.split('本轮消息：').at(-1):text;
    if(current.includes('新增写作'))return {ok:true,answer:JSON.stringify({reply:'混合清单',actions:[{type:'tool',tool:'task_batch',args:{actions:[{type:'edit_times',mode:'shift',ids:[701],offsetMinutes:30}],items:[{title:'写作',subject:'英语',due:days[0],minutes:30,priority:'中',start:'10:00',end:'10:30'}]}}]})};
    if(current.includes('复盘'))return {ok:true,answer:JSON.stringify({reply:'复盘',actions:[{type:'rolling_plan',startDate:days[0]}]})};
    if(current.includes('都往后挪半小时'))return {ok:true,answer:JSON.stringify({reply:'四项各后移半小时，请核对分组清单。',actions:[{type:'edit_times',selector:{subjects:['数学','英语'],startDate:days[0],endDate:days[1]},mode:'shift',offsetMinutes:30}]})};
    if(current.includes('只保留英语的调整'))return {ok:true,answer:JSON.stringify({reply:'只保留英语的调整，数学恢复原计划。',actions:[],draft:{mode:'revise',retain:{subjects:['英语']}}})};
    return {ok:true,answer:JSON.stringify({reply:'请继续说明需求。',actions:[]})};
   };
  },{mobile,theme});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const guide=page.getByRole('dialog',{name:'互动使用指引'});if(await guide.isVisible().catch(()=>false))await guide.getByRole('button',{name:'不再提示'}).click();
  if(mobile)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'小砚',exact:true}).click();else await page.getByRole('navigation',{name:'学习空间'}).getByRole('button',{name:'小砚',exact:true}).click();
  await page.getByRole('heading',{name:'小砚',exact:true}).waitFor();
  const preview=page.getByRole('region',{name:'助手调整预览'}),dialog=page.getByRole('dialog',{name:'待确认任务清单'});
  const task=id=>page.evaluate(id=>window.__ui.get().tasks.find(t=>t.id===id),id);
  const tasks=()=>page.evaluate(()=>window.__ui.get().tasks.map(t=>({id:t.id,due:t.due,start:t.start,end:t.end,minutes:t.minutes})));
  const original=await tasks();
  const dates=await page.evaluate(()=>window.__ui.dates);
  const send=async text=>{await page.getByLabel('学习问题',{exact:true}).fill(text);await page.getByRole('button',{name:'发送',exact:true}).click();};
  const waitChanges=count=>page.waitForFunction(count=>document.querySelectorAll('.assistant-change').length===count,count,{timeout:8000});
  const askShift=async()=>{await send('把这四天的数学和英语都往后挪半小时');await dialog.waitFor();await waitChanges(4);};

  await askShift();
  let body=await preview.innerText();
  assert.equal(await preview.locator('.assistant-change-group').count(),2,'changes are grouped by target date');
  const headings=await preview.locator('.assistant-date-heading').allInnerTexts();
  assert(headings.some(text=>text.includes(dates[0])),'first date heading is visible');
  assert(headings.some(text=>text.includes(dates[1])),'second date heading is visible');
  assert((body.match(/时长保持 60 分钟/g)||[]).length===4,'every item shows duration preservation');
  assert.equal(await preview.locator('.assistant-change input[type=checkbox]:checked').count(),4,'all changes are checked by default');
  assert.deepEqual(await tasks(),original,'grouped preview does not write');

  // Uncheck one math change; dependency/constraint recheck runs locally and the remaining preview is applied.
  const firstMath=preview.getByLabel('保留 数学第1天 的调整');await firstMath.uncheck();
  await page.waitForFunction(()=>document.querySelector('.assistant-selection-hint')?.innerText.includes('已勾选 3 项'),null,{timeout:5000});
  assert.equal(await firstMath.isChecked(),false);
  assert.equal(await preview.locator('.assistant-change').count(),4,'unchecked item stays visible for review');
  assert.equal(await page.evaluate(()=>window.__ui.calls.length),1,'checkbox changes never call the model');
  assert.deepEqual(await tasks(),original,'unchecking does not write');
  const confirm=page.getByRole('button',{name:'确认应用调整',exact:true});
  assert.equal(await confirm.isEnabled(),true,'confirmation remains available with a non-empty subset');
  await preview.screenshot({path:path.join(shots,`${mobile?'mobile':'desktop'}-grouped-partial.png`)});
  await page.evaluate(()=>{const before=window.__ui.get(),snapshot=JSON.parse(JSON.stringify(before));snapshot.tasks.push({...snapshot.tasks[0],id:799,title:'同步新增',start:'16:00',end:'17:00'});localStorage.setItem('review-synced',JSON.stringify(snapshot.tasks));window.__ui.emit({workspaceId:'ui-account',before,snapshot});});
  await page.getByText(/已按最新日程重新计算预览/).first().waitFor({timeout:5000});
  await page.waitForTimeout(300);
  await page.reload();
  if(mobile)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'小砚',exact:true}).click();
  await preview.waitFor({timeout:5000});
  assert.equal(await preview.locator('.assistant-change').count(),3);
  await page.getByRole('button',{name:'取消调整',exact:true}).click();
  await page.evaluate(()=>localStorage.removeItem('review-synced'));
  await page.reload();
  if(mobile)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'小砚',exact:true}).click();
  await askShift();await firstMath.uncheck();
  // Two synchronous clicks must still save only one batch.
  await page.evaluate(()=>{const button=[...document.querySelectorAll('button')].find(item=>item.textContent.trim()==='确认应用调整');button.click();button.click();});
  await page.waitForFunction(()=>{const t=window.__ui.get().tasks;return t.find(x=>x.id===702).start==='19:30'&&t.find(x=>x.id===703).start==='08:30';});
  let applied=await tasks();
  assert.equal(applied.find(t=>t.id===701).start,'08:00','unchecked math task stays at original time');
  assert.equal(applied.find(t=>t.id===701).end,'09:00');
  assert.equal(applied.find(t=>t.id===702).start,'19:30');assert.equal(applied.find(t=>t.id===702).end,'20:30');
  assert.equal(applied.find(t=>t.id===703).start,'08:30');assert.equal(applied.find(t=>t.id===704).start,'19:30');
  assert.equal(applied.length,4,'double click does not duplicate or drop tasks');
  await page.getByRole('button',{name:'撤销上次助手调整',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().tasks.every(t=>t.start==='08:00'||t.start==='19:00'));
  assert.deepEqual(await tasks(),original,'undo restores the three applied changes');

  // Inline edit one item; this is recalculated against the original snapshot and remains preview-only.
  await askShift();
  await firstMath.uncheck();
  const english=preview.locator('.assistant-change').filter({hasText:'英语第1天'});
  await english.getByRole('button',{name:'编辑时间',exact:true}).click();
  const form=english.locator('form.assistant-change-edit');await form.waitFor();
  const timeInputs=form.locator('input[type=time]');await timeInputs.nth(0).fill('20:00');await timeInputs.nth(1).fill('21:00');
  await form.getByRole('button',{name:'保存并重算',exact:true}).click();
  await page.waitForFunction(()=>{const article=[...document.querySelectorAll('.assistant-change')].find(item=>item.innerText.includes('英语第1天'));return article&&article.innerText.includes('20:00')&&article.innerText.includes('21:00');},null,{timeout:6000});
  assert.equal(await preview.locator('.assistant-change').count(),4,'editing one item keeps the other preview items');
  assert.equal(await firstMath.isChecked(),false);
  body=await preview.innerText();assert(body.includes('08:30')&&body.includes('19:30'),'other selected items keep their recalculated shifts');
  assert.equal(await page.evaluate(()=>window.__ui.calls.length),2,'inline edit is local and does not call the model');
  assert.deepEqual(await tasks(),original,'inline edit never writes');
  await confirm.click();
  await page.waitForFunction(()=>{const t=window.__ui.get().tasks.find(x=>x.id===702);return t.start==='20:00'&&t.end==='21:00';});
  assert.equal((await task(701)).start,'08:00');
  assert.equal((await task(703)).start,'08:30');
  await page.getByRole('button',{name:'撤销上次助手调整',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().tasks.every(t=>t.start==='08:00'||t.start==='19:00'));
  assert.deepEqual(await tasks(),original,'undo after inline edit restores all changed tasks');

  // Continuing the conversation keeps the pending draft and can drop only math changes.
  await askShift();
  await page.getByRole('button',{name:'补充条件',exact:true}).click();
  await send('只保留英语的调整');
  await waitChanges(2);
  assert.equal(await preview.locator('.assistant-change-group').count(),2);
  body=await preview.innerText();assert(body.includes('英语第1天')&&!body.includes('数学第1天'),'retain-only continuation lists only English');
  assert.deepEqual(await tasks(),original,'continued preview never writes');
  await confirm.click();
  await page.waitForFunction(()=>{const t=window.__ui.get().tasks;return t.find(x=>x.id===702).start==='19:30'&&t.find(x=>x.id===701).start==='08:00';});
  assert.equal((await task(703)).start,'08:00','math is restored while English is saved');
  assert.equal((await task(704)).start,'19:30');
  await page.getByRole('button',{name:'撤销上次助手调整',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().tasks.every(t=>t.start==='08:00'||t.start==='19:00'));
  assert.deepEqual(await tasks(),original,'whole-batch undo after continuation restores original data');
  assert(await page.locator('.content-container').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'no horizontal overflow');
  assert.deepEqual(errors,[]);
  await send('第一天数学推迟半小时，再新增写作');
  const batchConfirm=page.getByRole('button',{name:'确认执行工具'});
  await batchConfirm.waitFor({timeout:6000});
  assert.deepEqual(await tasks(),original);
  await batchConfirm.click();
  await page.waitForFunction(()=>window.__ui.get().tasks.length===5,null,{timeout:5000});
  assert.equal((await task(701)).start,'08:30');
  await page.getByRole('button',{name:'撤销上次助手调整',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().tasks.length===4,null,{timeout:5000});
  assert.deepEqual(await tasks(),original);
  await page.evaluate(()=>{
    const before=window.__ui.get(),snapshot=JSON.parse(JSON.stringify(before));
    snapshot.tasks=[{...before.tasks[0],start:'',end:'',minutes:150,actual:40}];
    localStorage.setItem('review-synced',JSON.stringify(snapshot.tasks));
    window.__ui.emit({workspaceId:'ui-account',before,snapshot});
  });
  await send('复盘并安排明天开始的七天');
  await preview.waitFor({timeout:6000});
  assert.match(await preview.innerText(),/110/);
  assert.equal((await task(701)).actual,40);
  await page.reload();
  if(mobile)await navRolling();
  async function navRolling(){await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'小砚',exact:true}).click();}
  await preview.waitFor({timeout:6000});
  await confirm.click();
  await page.waitForFunction(()=>window.__ui.get().tasks[0].remainingMinutes===110,null,{timeout:5000});
  assert.equal((await task(701)).minutes,150);
  await page.getByRole('button',{name:'撤销上次助手调整',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().tasks[0].remainingMinutes!==110,null,{timeout:5000});
  assert.deepEqual(errors,[]);
  await context.close();
 }
 console.log('PASS agent intelligence UI phase3: desktop light and 390px dark, grouped date preview, checkboxes, double-click single save, inline edit, conversation continuation, partial apply and undo');
}finally{await browser?.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);process.exitCode=1;});
