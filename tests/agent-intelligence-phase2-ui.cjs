'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist'),shots=path.resolve(__dirname,'../test-results/agent-intelligence-phase2');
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
   const tomorrow=local(1),nextDay=local(2),weekday=new Date(tomorrow+'T12:00:00').getDay();
   const initial=window.__ui.get();initial.page='home';initial.theme=theme;initial.sessions=[];initial.events=[];
   initial.tasks=[{id:501,title:'英语阅读',subject:'英语',due:tomorrow,minutes:60,priority:'中',start:'',end:'',done:false,actual:0}];
   initial.settings.studyTimetable={windows:[
    {id:'evening',label:'晚间学习',kind:'study',weekdays:[0,1,2,3,4,5,6],start:'18:00',end:'23:00'},
    {id:'class-evening',label:'晚课',kind:'busy',weekdays:[weekday],start:'19:00',end:'20:00'},
   ]};
   window.studyflowDesktop.loadData=async()=>({ok:true,data:initial,workspaceId:'ui-account'});if(mobile)window.studyflowDesktop.platform='mobile';
   window.__ui.freeConfigured=true;window.__ui.calls=[];window.__ui.dates={tomorrow,nextDay};window.__ui.allowNextDay=false;
   window.studyflowDesktop.askAI=async input=>{
    window.__ui.calls.push(input);const q=JSON.parse(input.question),text=q.request;
    if(text.includes('19:00 开始学英语'))return {ok:true,answer:JSON.stringify({reply:'按你指定的时间安排英语阅读，请核对。',actions:[{type:'edit_times',ids:[501],mode:'set',start:'19:00'}]})};
    return {ok:true,answer:JSON.stringify({reply:'请继续说明需求。',actions:[]})};
   };
  },{mobile,theme});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const guide=page.getByRole('dialog',{name:'互动使用指引'});if(await guide.isVisible().catch(()=>false))await guide.getByRole('button',{name:'不再提示'}).click();
  if(mobile)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'小砚',exact:true}).click();else await page.getByRole('navigation',{name:'学习空间'}).getByRole('button',{name:'小砚',exact:true}).click();
  await page.getByRole('heading',{name:'小砚',exact:true}).waitFor();
  const preview=page.getByRole('region',{name:'助手调整预览'}),dialog=page.getByRole('dialog',{name:'待确认任务清单'}),conflicts=page.getByRole('region',{name:'时间冲突与可选方案'});
  const task=()=>page.evaluate(()=>window.__ui.get().tasks.find(t=>t.id===501));
  const original=await task();const dates=await page.evaluate(()=>window.__ui.dates);
  const send=async text=>{await page.getByLabel('学习问题',{exact:true}).fill(text);await page.getByRole('button',{name:'发送',exact:true}).click();};

  await send('明天 19:00 开始学英语一小时');
  await conflicts.waitFor({timeout:8000});await dialog.waitFor();
  let conflictText=await conflicts.innerText();
  assert(conflictText.includes('晚课'),'the class source is visible');
  assert(conflictText.includes('19:00'),'the requested time is shown');
  assert(conflictText.includes('未固定时段'),'the original flexible slot is shown');
  assert(/同日\s+\d{4}-\d{2}-\d{2}\s+20:10–21:10/.test(conflictText),'same-day candidate after the class is offered: '+conflictText);
  assert.equal(await page.evaluate(()=>window.__ui.calls.length),1,'conflict preview is computed locally without another model call');
  assert.deepEqual(await task(),original,'conflict preview never writes');
  const confirm=page.getByRole('button',{name:'确认应用调整',exact:true});
  assert.equal(await confirm.isDisabled(),true,'confirmation is blocked until a candidate is chosen');
  assert(await page.locator('.content-container').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'no horizontal overflow with conflict panel');
  assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'dialog has no horizontal overflow');
  await conflicts.screenshot({path:path.join(shots,`${mobile?'mobile':'desktop'}-conflict.png`)});

  const sameDay=dialog.getByRole('button',{name:/同日/}).first();await sameDay.scrollIntoViewIfNeeded();await sameDay.click();
  await conflicts.waitFor({state:'hidden',timeout:8000});
  await page.waitForFunction(()=>document.querySelectorAll('.assistant-change').length===1&&document.querySelector('.assistant-preview')?.innerText.includes('20:10'),null,{timeout:8000});
  let body=await preview.innerText();
  assert(body.includes('20:10')&&body.includes('21:10'),'selected candidate becomes the new preview time');
  assert.equal(await page.evaluate(()=>window.__ui.calls.length),1,'candidate selection does not call the model');
  assert.deepEqual(await task(),original,'selected candidate preview still does not write');
  assert.equal(await confirm.isEnabled(),true,'confirmation is enabled after selecting a candidate');
  await confirm.scrollIntoViewIfNeeded();await confirm.click();
  await page.waitForFunction(()=>{const t=window.__ui.get().tasks.find(x=>x.id===501);return t.start==='20:10'&&t.end==='21:10'&&t.due===window.__ui.dates.tomorrow;});
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.length),1);
  await page.getByRole('button',{name:'撤销上次助手调整',exact:true}).click();
  await page.waitForFunction(()=>{const t=window.__ui.get().tasks.find(x=>x.id===501);return !t.start&&!t.end;});

  // A flexible request may opt into next-day candidates; the model response is still only a proposal.
  await page.evaluate(()=>{window.__ui.allowNextDay=true;});
  await page.evaluate(()=>{window.studyflowDesktop.askAI=async input=>{window.__ui.calls.push(input);return {ok:true,answer:JSON.stringify({reply:'明天同一时间有课，可以看看次日的候选。',actions:[{type:'edit_times',ids:[501],mode:'set',start:'19:00',allowNextDay:true}]})};};});
  await send('明天 19:00 开始学英语一小时，如果没空可以顺延到次日');
  await conflicts.waitFor({timeout:8000});
  conflictText=await conflicts.innerText();
  assert(/次日\s+\d{4}-\d{2}-\d{2}\s+19:00–20:00/.test(conflictText),'next-day candidate is offered only when allowNextDay is true: '+conflictText);
  const nextDay=dialog.getByRole('button',{name:/次日/}).first();await nextDay.scrollIntoViewIfNeeded();await nextDay.click();
  await conflicts.waitFor({state:'hidden',timeout:8000});
  await page.waitForFunction(()=>document.querySelectorAll('.assistant-change').length===1&&document.querySelector('.assistant-preview')?.innerText.includes('19:00'),null,{timeout:8000});
  assert.deepEqual(await task(),original,'next-day candidate preview never writes');
  await page.getByRole('button',{name:'确认应用调整',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().tasks.find(t=>t.id===501).due===window.__ui.dates.nextDay);
  const applied=await task();assert.equal(applied.start,'19:00');assert.equal(applied.end,'20:00');
  await page.getByRole('button',{name:'撤销上次助手调整',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().tasks.find(t=>t.id===501).due===window.__ui.dates.tomorrow);
  assert.deepEqual(await task(),original,'undo restores the original flexible task');
  assert.deepEqual(errors,[]);
  await context.close();
 }
 console.log('PASS agent intelligence UI phase2: desktop light and 390px dark, class conflict sources, disabled confirm, same-day candidate selection, local recalculation, next-day opt-in and undo');
}finally{await browser?.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);process.exitCode=1;});
