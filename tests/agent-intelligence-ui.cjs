'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist'),shots=path.resolve(__dirname,'../test-results/agent-intelligence');
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname,target=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
 if(!target.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
 try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'})[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));}catch{res.writeHead(404);res.end();}
});
(async()=>{let browser;try{
 fs.mkdirSync(shots,{recursive:true});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 browser=await chromium.launch({headless:true,args:['--no-sandbox'],executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
 const context=await browser.newContext({viewport:{width:1360,height:900},timezoneId:'Asia/Shanghai'});
 const services=[require('../electron/ai-service.cjs'),await import('../src/mobile/ai-service.mjs')].map(({createAIService})=>{
  const service=createAIService({fetchImpl:async()=>({ok:true,json:async()=>({choices:[{message:{content:'{"reply":"验证通过","actions":[]}'},finish_reason:'stop'}]})})});
  assert(service.configure({provider:'deepseek',apiKey:'sk-fixture-assistant-key'}).ok);
  return service;
 });
 await context.exposeFunction('validateTurn',async input=>{
  for(const service of services){const result=await service.ask(input);assert.equal(result.ok,true,result.error);}
 });
 await context.addInitScript(require('./ui-fixture.cjs'));
 await context.addInitScript(()=>{
  const date=n=>{const d=new Date();d.setDate(d.getDate()+n);return d.toLocaleDateString('sv-SE');};
  const days=[1,2,3,4].map(date);
  const tasks=days.flatMap((due,index)=>[
   {id:401+index*2,title:`数学第${index+1}天`,subject:'数学',due,minutes:60,priority:'高',start:'08:00',end:'09:00',done:false,actual:0,seriesId:'math-ui',seriesIndex:index,seriesRule:'daily'},
   {id:402+index*2,title:`英语第${index+1}天`,subject:'英语',due,minutes:60,priority:'中',start:'19:00',end:'20:00',done:false,actual:0,seriesId:'english-ui',seriesIndex:index,seriesRule:'daily'},
  ]);
  const initial=window.__ui.get();initial.page='home';initial.tasks=tasks;initial.sessions=[];initial.events=[];initial.theme='light';
  if(location.search==='?manyTasks')initial.tasks=Array.from({length:215},(_,i)=>({id:501+i,title:'背单词'+i,due:days[0],subject:'英语',minutes:5,done:false,actual:0}));
  if(location.search==='?longNotes')initial.notes=Array.from({length:7},(_,i)=>({id:10+i,type:'note',title:'笔记'+i,subject:'数学',content:'正文'.repeat(19000)}));
  initial.settings.studyTimetable={windows:[
   {id:'morning',label:'上午',kind:'study',weekdays:[0,1,2,3,4,5,6],start:'08:00',end:'12:00'},
   {id:'evening',label:'晚上',kind:'study',weekdays:[0,1,2,3,4,5,6],start:'18:00',end:'23:00'},
  ]};
  if(location.search==='?longNotes')window.studyflowDesktop.platform='mobile';
  window.studyflowDesktop.loadData=async()=>({ok:true,data:initial,workspaceId:'ui-account'});
  window.__ui.freeConfigured=true;window.__ui.calls=[];window.__ui.dates=days;
  window.studyflowDesktop.askAI=async input=>{
   window.__ui.calls.push(input);await window.validateTurn(input);const q=JSON.parse(input.question),text=q.request;
   const current=text.includes('本轮消息：')?text.split('本轮消息：').at(-1):text;
   if(current.includes('查全部任务')&&!q.toolResults)return {ok:true,answer:JSON.stringify({reply:'查询中',actions:[{type:'query',tool:'list_tasks',args:{}}]})};
   if(q.toolResults)return {ok:true,answer:JSON.stringify({reply:'查询完成。',actions:[]})};
   if(current.includes('这四天都往后挪半小时'))return {ok:true,answer:JSON.stringify({reply:'先把这四天八项各后移半小时，请核对预览。',actions:[{type:'edit_times',selector:{startDate:days[0],endDate:days[3],subjects:['数学','英语']},mode:'shift',offsetMinutes:30}]})};
   if(current.includes('英语再晚半小时'))return {ok:true,answer:JSON.stringify({reply:'英语再晚半小时，数学保持刚才的调整。',actions:[{type:'edit_times',ids:[402,404,406,408],mode:'shift',offsetMinutes:30}],draft:{mode:'revise'}})};
   if(current.includes('只保留英语的调整'))return {ok:true,answer:JSON.stringify({reply:'只保留英语的调整，数学恢复原计划。',actions:[],draft:{mode:'revise',retain:{subjects:['英语']}}})};
   if(current.includes('解释一下二叉搜索树'))return {ok:true,answer:JSON.stringify({reply:'二叉搜索树左子树键值更小，右子树键值更大。',actions:[]})};
   return {ok:true,answer:JSON.stringify({reply:'请继续说明需求。',actions:[]})};
  };
 });
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`http://127.0.0.1:${server.address().port}/`);
 const guide=page.getByRole('dialog',{name:'互动使用指引'});if(await guide.isVisible().catch(()=>false))await guide.getByRole('button',{name:'不再提示'}).click();
 await page.getByRole('navigation',{name:'学习空间'}).getByRole('button',{name:'小砚',exact:true}).click();await page.getByRole('heading',{name:'小砚',exact:true}).waitFor();
 const preview=page.getByRole('region',{name:'助手调整预览'}),dialog=page.getByRole('dialog',{name:'待确认任务清单'});
 const send=async text=>{await page.getByLabel('学习问题',{exact:true}).fill(text);await page.getByRole('button',{name:'发送',exact:true}).click();};
 const tasks=()=>page.evaluate(()=>window.__ui.get().tasks.map(t=>({id:t.id,due:t.due,start:t.start,end:t.end,minutes:t.minutes})));
 const original=await tasks();
 const byId=id=>original.find(t=>t.id===id);
 const expectPreview=async count=>{await dialog.waitFor();await page.waitForFunction(count=>document.querySelectorAll('.assistant-change').length===count,count,{timeout:8000});};
 const closePreview=async()=>{await page.getByRole('button',{name:'关闭清单',exact:true}).click();await dialog.waitFor({state:'hidden'});};
 const reopenPreview=async()=>{await page.getByRole('button',{name:/待确认清单/}).click();await dialog.waitFor();};

 await send('这四天都往后挪半小时');
 await expectPreview(8);
 let body=await preview.innerText();
 assert(body.includes('08:30')&&body.includes('19:30'),'first draft shows shifted math and English');
 assert.deepEqual(await tasks(),original,'preview never writes tasks');
 assert((await page.evaluate(()=>window.__ui.calls[0].question)).includes('references')===false,'first turn has no stale references');
 await closePreview();

 await send('解释一下二叉搜索树');
 await page.getByText('二叉搜索树左子树键值更小，右子树键值更大。',{exact:true}).waitFor();
 await page.getByRole('button',{name:/待确认清单/}).waitFor();
 assert.deepEqual(await tasks(),original,'an unrelated answer never writes or clears the draft');
 await reopenPreview();await expectPreview(8);
 assert((await preview.innerText()).includes('08:30'));

 await page.getByRole('button',{name:'补充条件',exact:true}).click();
 await send('英语再晚半小时，数学不变');
 await page.waitForFunction(()=>document.querySelector('.assistant-change')&&document.body.innerText.includes('20:00'),null,{timeout:8000});
 await expectPreview(8);
 body=await preview.innerText();
 assert(body.includes('08:30')&&body.includes('20:00'),'relative revision keeps math draft and adds another English shift');
 assert.deepEqual(await tasks(),original,'second preview still never writes');
 const wire=JSON.parse(await page.evaluate(()=>window.__ui.calls.at(-1).question));
 assert(wire.pendingDraft?.changes?.length===8,'the prior draft is sent alongside the request');
 assert(wire.references?.pendingDraft?.changes?.length===8,'pending draft is named in references');
 assert(wire.pendingDraft.changes.some(c=>c.after.start==='19:30'),'model sees latest draft values');
 await preview.screenshot({path:path.join(shots,'phase1-desktop-revision.png')});

 // Restart recovery keeps the revised unconfirmed draft and never re-applies it to data.
 await page.reload();
 await page.getByRole('heading',{name:'小砚',exact:true}).waitFor();
 await expectPreview(8);
 body=await preview.innerText();assert(body.includes('08:30')&&body.includes('20:00'),'restart restores the latest revised draft, not the original one');
 assert.deepEqual(await tasks(),original,'restored preview still does not write');
 await preview.screenshot({path:path.join(shots,'phase1-desktop-restored.png')});

 await page.getByRole('button',{name:'补充条件',exact:true}).click();
 await send('只保留英语的调整');
 await expectPreview(4);
 body=await preview.innerText();
 assert(!body.includes('数学第'),'retain-only preview drops math changes');
 assert(body.includes('20:00')&&body.includes('19:00'),'English keeps 20:00 against original 19:00');
 assert.deepEqual(await tasks(),original,'retain-only preview still never writes');
 await preview.screenshot({path:path.join(shots,'phase1-desktop-retain.png')});
 const historyCount=()=>page.evaluate(()=>window.__ui.get().settings.planHistory?.length||0);
 const beforeConfirm=await historyCount();
 await page.getByRole('button',{name:'确认应用调整',exact:true}).evaluate(button=>{button.click();button.click();});
 await page.waitForFunction(()=>{const t=window.__ui.get().tasks;return t.find(x=>x.id===401).start==='08:00'&&t.find(x=>x.id===402).start==='20:00';});
 assert.equal(await historyCount(),beforeConfirm+1,'rapid double confirmation commits one batch');
 let applied=await tasks();
 assert.equal(applied.find(t=>t.id===401).start,'08:00');assert.equal(applied.find(t=>t.id===403).start,'08:00');
 assert.equal(applied.find(t=>t.id===402).start,'20:00');assert.equal(applied.find(t=>t.id===404).end,'21:00');
 assert.equal(applied.find(t=>t.id===401).due,byId(401).due,'math date never changed');
 await send('刚才确认了哪些任务');
 await page.getByText('请继续说明需求。',{exact:true}).last().waitFor({timeout:5000});
 const executed=JSON.parse(await page.evaluate(()=>window.__ui.calls.at(-1).question)).references;
 assert.equal(executed.lastExecuted.changes.length,4);
 assert(!executed.pendingDraft);
 await page.getByRole('button',{name:'撤销上次助手调整',exact:true}).click();
 await page.waitForFunction(ids=>{const t=window.__ui.get().tasks;return t.every(x=>{const o=ids.find(y=>y.id===x.id);return o&&x.due===o.due&&x.start===o.start&&x.end===o.end;});},original);
 assert.deepEqual(await tasks(),original,'whole revised batch undo restores original tasks');
 await page.goto(`http://127.0.0.1:${server.address().port}/?manyTasks`);
 await page.getByRole('heading',{name:'小砚',exact:true}).waitFor();
 await send('查全部任务');
 await page.getByText('查询完成。',{exact:true}).waitFor({timeout:5000});
 await send('刚才那些呢');
 await page.getByText('请继续说明需求。',{exact:true}).waitFor({timeout:5000});
 const lookup=JSON.parse(await page.evaluate(()=>window.__ui.calls.at(-1).question)).references.lastQuery.tools[0];
 assert.equal(lookup.matchedCount,215);
 assert.deepEqual(lookup.taskIds,Array.from({length:215},(_,i)=>501+i));
 await page.setViewportSize({width:360,height:740});
 await page.goto(`http://127.0.0.1:${server.address().port}/?longNotes`);
 await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'小砚',exact:true}).click();
 await page.getByRole('heading',{name:'小砚',exact:true}).waitFor();
 const offer=page.getByRole('button',{name:'本次只附笔记目录继续'});
 await send('查一下我的任务');
 await offer.waitFor({timeout:5000});
 assert.equal(await page.evaluate(()=>window.__ui.calls.length),0);
 assert(await offer.evaluate(el=>el.getBoundingClientRect().right<=innerWidth&&el.getBoundingClientRect().bottom<=innerHeight));
 await offer.click();
 await page.getByText('请继续说明需求。',{exact:true}).waitFor({timeout:5000});
 assert.equal(await page.locator('.ai-chat-item.you').count(),1);
 assert.match(await page.locator('.agent-read-scope summary').innerText(),/笔记仅含目录/);
 const index=JSON.parse(await page.evaluate(()=>window.__ui.calls[0].question));
 assert.equal(index.learning.tasks.length,8);
 assert.equal(index.learning.notes.length,7);
 assert(index.learning.notes.every(note=>note.title&&!Object.hasOwn(note,'content')));
 await send('再检查一下');
 await offer.waitFor({timeout:5000});
 assert.equal(await page.evaluate(()=>window.__ui.calls.length),1,'note index option is per request');
 await page.getByLabel('学习问题',{exact:true}).fill('换一个问题');
 assert.equal(await offer.count(),0,'editing clears the old retry');
 assert.deepEqual(errors,[]);
 console.log('PASS agent intelligence UI phase1: preview, unrelated answer retention, relative draft revision, restart recovery, retain-only restore, double confirm, executed references and undo, 215 task IDs, 360px note index retry, both service validators');
}finally{await browser?.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);process.exitCode=1;});
