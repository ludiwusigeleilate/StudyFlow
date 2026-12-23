'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist'),shots=path.resolve(__dirname,'../test-results/assistant-actions');
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname,target=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
 if(!target.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
 try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'})[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));}catch{res.writeHead(404);res.end();}
});
(async()=>{let browser;try{
 fs.mkdirSync(shots,{recursive:true});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 browser=await chromium.launch({headless:true,args:['--no-sandbox'],executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
 for(const mobile of [false,true]){
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1360,height:900},isMobile:mobile,hasTouch:mobile,timezoneId:'Asia/Shanghai'});
  await context.addInitScript({content:`const assistantHadStored=!!localStorage.getItem('studyflow-ui-fixture');(${require('./ui-fixture.cjs').toString()})();
   window.__ui.freeConfigured=true;
   const initial=window.__ui.get();initial.page='home';initial.theme=${JSON.stringify(mobile?'dark':'light')};if(!assistantHadStored){initial.tasks=initial.tasks.filter(t=>t.id===1);initial.settings.dailyBudget=240;}
   const date=n=>{const d=new Date();d.setDate(d.getDate()+n);return d.toLocaleDateString('sv-SE');};
   if(!assistantHadStored){initial.tasks[0].due=date(1);
     for(const id of [301,302])initial.tasks.push({id,title:'每日阅读',subject:'英语',due:date(id-290),minutes:30,priority:'中',start:'19:00',end:'19:30',done:false,actual:0,seriesId:'read-daily'});
     initial.examDate=date(30);}localStorage.setItem('studyflow-ui-fixture',JSON.stringify(initial));
   window.studyflowDesktop.loadData=async()=>({ok:true,data:initial,workspaceId:'ui-account'});
   ${mobile?"window.studyflowDesktop.platform='mobile';":''}
   window.__ui.calls=0;window.studyflowDesktop.askAI=async input=>{window.__ui.aiInput=input;window.__ui.calls++;return await new Promise(resolve=>window.__ui.resolveAnswer=answer=>{delete window.__ui.resolveAnswer;resolve(answer)});};
   window.studyflowDesktop.workspaceCheckpoint=async()=>{if(window.__ui.checkpointFail)return {ok:false,error:'fixture checkpoint failure'};if(window.__ui.holdCheckpoint)await new Promise(resolve=>window.__ui.resolveCheckpoint=resolve);return {ok:true};};
  `});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);const guide=page.getByRole('dialog',{name:'互动使用指引'});if(await guide.isVisible().catch(()=>false))await guide.getByRole('button',{name:'不再提示'}).click();if(mobile)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'小砚',exact:true}).click();else await page.getByRole('navigation',{name:'学习空间'}).getByRole('button',{name:'小砚',exact:true}).click();await page.getByRole('heading',{name:'小砚',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.calls),0,'viewing the built-in guide never calls AI');
  await page.getByLabel('学习问题',{exact:true}).fill('解释二叉树的遍历');
  const dates=await page.evaluate(()=>{const date=n=>{const d=new Date();d.setDate(d.getDate()+n);return d.toLocaleDateString('sv-SE');};return [date(1),date(4),date(5)];});
  const move={reply:'把链表任务移到所选日期；请确认下方预览。',actions:[{type:'move_tasks',ids:[1],date:dates[1]}]};
  const ask=async(text='请调整链表任务日期')=>{await page.getByLabel('学习问题',{exact:true}).fill(text);await page.getByRole('button',{name:'发送',exact:true}).click();};
  const resolve=async answer=>{await page.waitForFunction(()=>typeof window.__ui.resolveAnswer==='function',null,{timeout:5000});return page.evaluate(answer=>window.__ui.resolveAnswer({ok:true,answer:typeof answer==='string'?answer:JSON.stringify(answer)}),answer);};
  const task=()=>page.evaluate(()=>window.__ui.get().tasks.find(t=>t.id===1));
  const preview=page.getByRole('region',{name:'助手调整预览'}),confirm=page.getByRole('button',{name:'确认应用调整',exact:true});
  await ask();await resolve(move);await preview.waitFor();assert.equal((await task()).due,dates[0],'preview never writes');
  assert((await preview.innerText()).includes(dates[0]));assert((await preview.innerText()).includes(dates[1]));
  await page.getByRole('button',{name:'编辑改期条件'}).click();
  await page.getByRole('button',{name:'重新核对'}).click();
  await page.getByRole('button',{name:'重新核对'}).waitFor({state:'hidden',timeout:3000});
  await preview.screenshot({path:path.join(shots,`${mobile?'mobile':'desktop'}-movement.png`)});
  const wire=await page.evaluate(()=>window.__ui.aiInput);assert.equal(wire.purpose,'assistant');assert.equal(wire.context,undefined);assert.equal(JSON.parse(wire.question).learning.scope.kind,'all');assert.equal(JSON.parse(wire.question).learning.scope.complete,true);assert.equal(JSON.parse(wire.question).learning.notes.length,2);assert(JSON.parse(wire.question).learning.tasks.length);assert(!wire.question.includes('fixture@example'));
  assert.match(await page.locator('.ai-chat-item.you').first().innerText(),/本次读取：全部学习资料/,'each sent question states that the full learning context was attached');
  assert(await page.locator('.content-container').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'assistant preview fits viewport');
  await page.getByRole('button',{name:'取消调整',exact:true}).click();assert.equal((await task()).due,dates[0]);
  await ask();await resolve(move);await preview.waitFor();await confirm.click();
  await page.waitForFunction(date=>window.__ui.get().tasks.find(t=>t.id===1).due===date,dates[1]);
  await page.getByRole('button',{name:'撤销上次助手调整',exact:true}).click();
  await page.waitForFunction(date=>window.__ui.get().tasks.find(t=>t.id===1).due===date,dates[0]);
  await ask('把每天阅读的固定起止时间都清空，日期不变');
  await resolve({reply:'预览',actions:[{type:'edit_times',mode:'clear',selector:{seriesId:'read-daily'}}]});
  await preview.waitFor({timeout:5000});
  assert.equal(await preview.locator('.assistant-change').count(),2);
  assert.match(await preview.innerText(),/未固定时段/);
  await page.getByRole('button',{name:'补充条件',exact:true}).click();
  await ask('改成这两项都晚半小时');
  await resolve({reply:'预览',actions:[{type:'edit_times',mode:'shift',offsetMinutes:30,ids:[301,302]}]});
  await preview.getByText(/调整后：.*19:30/).first().waitFor({timeout:5000});
  const prior=await page.evaluate(()=>JSON.parse(window.__ui.aiInput.question).pendingDraft);
  assert.deepEqual(prior.actions[0].ids,[301,302]);
  assert.equal(prior.actions[0].mode,'clear');
  await confirm.click();
  await page.waitForFunction(()=>window.__ui.get().tasks.filter(t=>t.id>=301&&t.start==='19:30').length===2);
  await page.getByRole('button',{name:'撤销上次助手调整',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().tasks.filter(t=>t.id>=301&&t.start==='19:00').length===2);
  // Failed checkpoints retain a retryable preview; no data change.
  await ask();await resolve(move);await preview.waitFor();await page.evaluate(()=>window.__ui.checkpointFail=true);await confirm.click();
  await page.getByRole('alert').filter({hasText:'备份'}).waitFor();assert.equal((await task()).due,dates[0]);
  await page.evaluate(()=>window.__ui.checkpointFail=false);await confirm.click();
  await page.waitForFunction(date=>window.__ui.get().tasks.find(t=>t.id===1).due===date,dates[1]);
  await page.reload();if(mobile)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'小砚',exact:true}).click();else await page.getByRole('navigation',{name:'学习空间'}).getByRole('button',{name:'小砚',exact:true}).click();await page.getByRole('heading',{name:'小砚',exact:true}).waitFor();assert.equal((await task()).due,dates[1],'confirmed movement persists across restart');
  // Pending previews become invalid when a synchronized task changes.
  await ask();await resolve({...move,actions:[{type:'move_tasks',ids:[1],date:dates[2]}]});await preview.waitFor();
  await page.evaluate(()=>{const before=window.__ui.get(),snapshot=JSON.parse(JSON.stringify(before));snapshot.tasks[0].minutes=75;window.__ui.emit({workspaceId:'ui-account',before,snapshot});});
  await page.getByRole('alert').filter({hasText:'变化'}).waitFor();assert.equal(await confirm.count(),1,'a waiting preview is re-previewed against the new schedule instead of being silently applied');assert((await preview.innerText()).includes('75 分钟'),'the refreshed preview shows the synchronized duration');assert.equal((await task()).due,dates[1],'the refreshed preview still does not write');await page.getByRole('button',{name:'取消调整',exact:true}).click();
  // A changed plan while the backup is pending cannot be committed after backup completes.
  await ask();await resolve({...move,actions:[{type:'move_tasks',ids:[1],date:dates[2]}]});await preview.waitFor();
  await page.evaluate(()=>window.__ui.holdCheckpoint=true);await confirm.click();await page.waitForFunction(()=>!!window.__ui.resolveCheckpoint);
  await page.evaluate(()=>{const before=window.__ui.get(),snapshot=JSON.parse(JSON.stringify(before));snapshot.tasks[0].minutes=80;window.__ui.emit({workspaceId:'ui-account',before,snapshot});});
  await page.getByRole('alert').filter({hasText:'变化'}).waitFor();
  await page.evaluate(()=>{window.__ui.holdCheckpoint=false;window.__ui.resolveCheckpoint();});
  await page.waitForFunction(()=>!document.querySelector('.agent-composer textarea').disabled);assert.equal((await task()).due,dates[1]);
  // A late response after explicit cancellation cannot create a proposal.
  await ask();await page.getByRole('button',{name:'停止',exact:true}).click();await resolve(move);assert.equal(await preview.count(),0);
  // Knowledge questions carry the full opted-in learning context; changes still require confirmation.
  await ask('解释二叉树的遍历');
  const knowledgeContext=JSON.parse(await page.evaluate(()=>window.__ui.aiInput.question));assert.equal(knowledgeContext.learning.scope.kind,'all');assert.equal(knowledgeContext.learning.notes.length,2);assert.equal(knowledgeContext.learning.tasks.length,3);
  await resolve({...move,actions:[{type:'move_tasks',ids:[1],date:dates[2]}]});await preview.waitFor();assert.equal((await task()).due,dates[1],'an unsolicited but valid change remains preview-only');await page.getByRole('button',{name:'取消调整',exact:true}).click();assert.equal((await task()).due,dates[1]);
  await page.getByRole('button',{name:'新话题',exact:true}).click();
  await ask('结合我的笔记解释考研错题');await resolve({reply:'你的私人笔记写着 PRIVATE_NOTE_EXCERPT',actions:[]});
  await ask('解释二叉树的遍历');
  const independentWire=await page.evaluate(()=>window.__ui.aiInput.question);
  assert.deepEqual(JSON.parse(independentWire).history,[]);assert(!independentWire.includes('PRIVATE_NOTE_EXCERPT'),'new topics do not resend prior conversation');
  await resolve({reply:'二叉树可使用前序、中序和后序遍历。',actions:[]});
  // Screenshots are compressed before transport; image-only questions use a clear default request.
  const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=2200;c.height=1200;const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,c.width,c.height);x.fillStyle='black';x.font='40px sans-serif';x.fillText('Monday 09:00-10:00',80,80);return c.toDataURL('image/png').split(',')[1];});
  const image={name:'课程表.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')};
  await page.getByRole('button',{name:'添加附件或选择能力'}).click();await page.getByRole('group',{name:'能力分类'}).getByRole('button',{name:'课表',exact:true}).click();await page.getByRole('button',{name:/导入课表 粘贴文字或添加课表截图/}).click();
  await page.locator('.skill-image-input').setInputFiles([image,image,image]);
  await page.getByRole('alert').filter({hasText:'最多添加 2 张'}).waitFor();assert.equal(await page.getByRole('button',{name:'移除图片 课程表.png',exact:true}).count(),0);
  await page.locator('.skill-image-input').setInputFiles(image);
  await page.getByLabel('学习问题',{exact:true}).fill('/课表 请识别这份课表并导入我的课程安排');
  await page.getByRole('button',{name:'移除图片 课程表.png',exact:true}).waitFor();await page.getByRole('button',{name:'发送',exact:true}).click();
   const imageWire=await page.evaluate(()=>window.__ui.aiInput);assert.equal(imageWire.images.length,1);assert(imageWire.images[0].startsWith('data:image/jpeg;base64,'));assert(imageWire.question.includes('识别这份课表'));
  const dimensions=await page.evaluate(data=>new Promise(resolve=>{const image=new Image();image.onload=()=>resolve([image.naturalWidth,image.naturalHeight]);image.src=data;}),imageWire.images[0]);assert.equal(dimensions[0],1600);assert(dimensions[1]<=1600);
  const windows=[{kind:'study',label:'晚间自习',weekdays:[0,1,2,3,4,5,6],start:'19:00',end:'22:00'},{kind:'busy',label:'固定课程',weekdays:[0,1,2,3,4,5,6],start:'19:00',end:'20:00'}];
  await resolve({reply:'识别了课程与空闲时段，请核对后确认。',actions:[{type:'update_timetable',mode:'replace',windows},{type:'replan',ids:[1],startDate:dates[2],endDate:dates[2]}]});
  await preview.waitFor();assert((await preview.innerText()).includes('固定课程'));assert((await preview.innerText()).includes('20:00'));
  await preview.screenshot({path:path.join(shots,`${mobile?'mobile':'desktop'}-timetable.png`)});
  assert.equal((await page.evaluate(()=>window.__ui.get())).settings.studyTimetable,undefined,'timetable preview never writes');
  await confirm.click();await page.waitForFunction(()=>window.__ui.get().settings.studyTimetable?.windows.length===2);
  assert.equal((await task()).due,dates[2]);assert.equal((await task()).start,'20:10');
  await page.getByRole('button',{name:'撤销上次助手调整',exact:true}).click();await page.waitForFunction(()=>!window.__ui.get().settings.studyTimetable);
  assert.equal((await task()).due,dates[1]);
  // Supplementing a clock time continues the timetable request and remains previewable.
  await ask('识别课表截图并导入');await resolve({reply:'请补充第一节的具体时间',actions:[]});
  await page.getByLabel('学习问题',{exact:true}).fill('周一第一节从8点到9点');
  await page.getByRole('button',{name:'发送',exact:true}).click();
  assert.equal(JSON.parse(await page.evaluate(()=>window.__ui.aiInput.question)).learning.scope.kind,'all');
  await resolve({reply:'请核对周一第一节的时间。',actions:[{type:'update_timetable',mode:'merge',windows:[{kind:'busy',label:'第一节',weekdays:[1],start:'08:00',end:'09:00'}]}]});
  await preview.waitFor();assert.match(await preview.innerText(),/第一节/);await page.getByRole('button',{name:'取消调整',exact:true}).click();
  assert.deepEqual(errors,[]);await context.close();
 }
 console.log('PASS conversational assistant UI: full learning context, immutable previews, confirm, checkpoint failure, safe undo, reload persistence, stale sync, cancellation, compressed screenshot transport and timetable replan on desktop/mobile');
}finally{await browser?.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);process.exitCode=1;});
