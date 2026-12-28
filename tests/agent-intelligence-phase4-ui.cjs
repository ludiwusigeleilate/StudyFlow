'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist'),shots=path.resolve(__dirname,'../test-results/agent-intelligence-phase4');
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
   initial.tasks=[
    {id:101,title:'数学第1天',subject:'数学',due:days[0],minutes:60,priority:'高',start:'08:00',end:'09:00',done:false,actual:0},
    {id:102,title:'英语一',subject:'英语',due:days[0],minutes:60,priority:'中',start:'19:00',end:'20:00',done:false,actual:0},
    {id:103,title:'数学第2天',subject:'数学',due:days[1],minutes:60,priority:'高',start:'08:00',end:'09:00',done:false,actual:0},
    {id:104,title:'英语二',subject:'英语',due:days[1],minutes:60,priority:'中',start:'19:00',end:'20:00',done:false,actual:0},
   ];
   initial.settings.studyTimetable={windows:[{id:'study',label:'学习时段',kind:'study',weekdays:[0,1,2,3,4,5,6],start:'07:00',end:'23:00'}]};
   window.studyflowDesktop.loadData=async()=>({ok:true,data:initial,workspaceId:'ui-account'});if(mobile)window.studyflowDesktop.platform='mobile';
   window.__ui.freeConfigured=true;window.__ui.calls=[];window.__ui.dates=days;window.__ui.retryMode='';window.__ui.turn=0;window.__ui.networkFail=false;
   window.studyflowDesktop.askAI=async input=>{
    window.__ui.calls.push(input);
    if(window.__ui.networkFail){window.__ui.networkFail=false;return {ok:false,error:'网络暂时不可用，请重试'};}
    const q=JSON.parse(input.question),text=q.request;const current=text.includes('本轮消息：')?text.split('本轮消息：').at(-1):text;
    if(current.includes('把明天数学挪到后天'))return {ok:true,answer:JSON.stringify({reply:'把明天数学（11月4日）挪到后天 08:00–09:00，其他任务不动；请核对预览。',actions:[{type:'move_tasks',ids:[101],date:days[1]}]})};
    if(current.includes('把英语一改到晚上九点')){
      window.__ui.turn++;
      if(window.__ui.retryMode==='invalid-once'&&window.__ui.turn===1)return {ok:true,answer:JSON.stringify({reply:'我先试着改一下。',actions:[{type:'edit_times',ids:[102]}]})};
      if(window.__ui.retryMode==='always-invalid')return {ok:true,answer:JSON.stringify({reply:'还是缺少必要参数。',actions:[{type:'edit_times',ids:[102]}]})};
      return {ok:true,answer:JSON.stringify({reply:'英语一改到 21:00–22:00，请核对。',actions:[{type:'edit_times',ids:[102],mode:'set',start:'21:00',end:'22:00'}]})};
    }
    if(current.includes('把时间改到九点')){
      window.__ui.turn++;
      return {ok:true,answer:JSON.stringify({reply:'这次仍然缺少必要参数。',actions:[{type:'edit_times',ids:[101]}]})};
    }
    if(current.includes('解释一下二叉树'))return {ok:true,answer:JSON.stringify({reply:'二叉树有前序、中序和后序遍历，常用递归或栈实现。',actions:[]})};
    return {ok:true,answer:JSON.stringify({reply:'请继续说明需求。',actions:[]})};
   };
  },{mobile,theme});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const guide=page.getByRole('dialog',{name:'互动使用指引'});if(await guide.isVisible().catch(()=>false))await guide.getByRole('button',{name:'不再提示'}).click();
  if(mobile)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'小砚',exact:true}).click();else await page.getByRole('navigation',{name:'学习空间'}).getByRole('button',{name:'小砚',exact:true}).click();
  await page.getByRole('heading',{name:'小砚',exact:true}).waitFor();
  const preview=page.getByRole('region',{name:'助手调整预览'}),dialog=page.getByRole('dialog',{name:'待确认任务清单'}),alert=page.getByRole('alert');
  const task=id=>page.evaluate(id=>window.__ui.get().tasks.find(t=>t.id===id),id);
  const send=async text=>{await page.getByLabel('学习问题',{exact:true}).fill(text);await page.getByRole('button',{name:'发送',exact:true}).click();};
  const confirm=page.getByRole('button',{name:'确认应用调整',exact:true});
  const dates=await page.evaluate(()=>window.__ui.dates);

  // 1) Waiting preview: synchronized external task takes the target slot; show the diff and re-preview at the next free slot.
  await send('把明天数学挪到后天，其他都别动');
  await dialog.waitFor();await page.waitForFunction(()=>document.querySelector('.assistant-change')?.innerText.includes('08:00')&&document.querySelector('.assistant-change')?.innerText.includes('09:00'),null,{timeout:8000});
  assert(await dialog.evaluate(el=>el.contains(document.activeElement)),'opening preview moves keyboard focus into it');
  await page.keyboard.press('Shift+Tab');
  assert(await dialog.evaluate(el=>el.contains(document.activeElement)),'reverse tab stays inside the preview');
  await page.keyboard.press('Tab');
  assert(await dialog.evaluate(el=>el.contains(document.activeElement)),'tab stays inside the preview');
  if(mobile){
   for(const size of [{width:360,height:320},{width:800,height:215}]){
    await page.setViewportSize(size);
    await dialog.evaluate(el=>{el.scrollTop=el.scrollHeight;});
    for(const button of [confirm,dialog.getByRole('button',{name:'取消调整'})]){
     assert(await button.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return r.height>=44&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
     }),'preview action must be reachable and at least 44px high');
    }
   }
   await page.setViewportSize({width,height});
   await page.evaluate(()=>window.__ui.widgetAction({type:'back'}));
  }
  else await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden',timeout:2000});
  const reopen=page.getByRole('button',{name:/待确认清单/});
  assert(await reopen.evaluate(el=>el===document.activeElement),'closing restores focus without opening the keyboard');
  assert.equal((await task(101)).due,dates[0]);
  await page.keyboard.press('Enter');await dialog.waitFor({timeout:2000});
  assert((await page.locator('.assistant-counts').innerText()).includes('匹配 1 项'),'real counts are visible');
  await page.evaluate(days=>{const before=window.__ui.get(),snapshot=JSON.parse(JSON.stringify(before));snapshot.tasks.push({id:199,title:'外部加入·数学模考',subject:'数学',due:days[1],minutes:60,priority:'中',start:'08:00',end:'09:00',done:false,actual:0});window.__ui.emit({workspaceId:'ui-account',before,snapshot});},dates);
  await alert.filter({hasText:'变化'}).waitFor({timeout:8000});
  const alertText=await alert.innerText();
  assert(alertText.includes('外部加入·数学模考'),'the diff names the external task that took the slot: '+alertText);
  await page.waitForFunction(()=>{const p=document.querySelector('.assistant-preview');return p&&p.innerText.includes('09:10')&&p.innerText.includes('10:10');},null,{timeout:8000});
  assert.equal(await confirm.count(),1,'the refreshed preview still needs explicit confirmation');
  assert.equal((await task(101)).due,dates[0],'re-preview still never writes');
  assert.equal((await task(199)).due,dates[1]);
  assert(await page.locator('.content-container').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'no horizontal overflow after diff refresh');
  await preview.screenshot({path:path.join(shots,`${mobile?'mobile':'desktop'}-sync-repreview.png`)});
  await confirm.click();
  await page.waitForFunction(days=>{const t=window.__ui.get().tasks.find(x=>x.id===101);return t.due===days[1]&&t.start==='09:10'&&t.end==='10:10';},dates);
  assert.equal((await task(199)).start,'08:00','the external task is not overwritten');
  await page.getByRole('button',{name:'撤销上次助手调整',exact:true}).click();
  await page.waitForFunction(days=>window.__ui.get().tasks.find(x=>x.id===101).due===days[0],dates);
  assert.equal((await task(101)).start,'08:00');assert.equal((await task(199)).due,dates[1],'undo keeps the synchronized task');

  // 2) Missing fields get one feedback retry in the graph; the corrected answer becomes a preview.
  await page.evaluate(()=>{window.__ui.retryMode='invalid-once';window.__ui.turn=0;window.__ui.calls=[];});
  await send('把英语一改到晚上九点');
  await dialog.waitFor({timeout:8000});
  await page.waitForFunction(()=>document.querySelector('.assistant-change')?.innerText.includes('21:00'),null,{timeout:8000});
  assert.equal(await page.evaluate(()=>window.__ui.calls.length),2,'one validation failure causes exactly one retry');
  assert.equal(await alert.count(),0,'the corrected retry clears the error');
  assert.equal((await task(102)).start,'19:00','retry preview never writes');
  await page.getByRole('button',{name:'取消调整',exact:true}).click();await dialog.waitFor({state:'hidden'});

  // 3) Two invalid attempts keep the previous draft and explain the problem instead of clearing or writing.
  await send('把明天数学挪到后天，其他都别动');
  await dialog.waitFor();await page.waitForFunction(()=>document.querySelectorAll('.assistant-change').length===1,null,{timeout:8000});
  const oldPreview=await preview.innerText();
  await page.evaluate(()=>{window.__ui.turn=0;});
  await page.getByRole('button',{name:'补充条件',exact:true}).click();
  await send('把时间改到九点');
  await alert.filter({hasText:/修改时段|mode/}).waitFor({timeout:8000});
  const errorText=await alert.innerText();
  assert.match(errorText,/修改时段|mode/);
  assert.equal((await task(101)).due,dates[0],'failed correction does not write');
  await page.getByRole('button',{name:/待确认清单/}).click();await dialog.waitFor();
  assert.equal(await preview.innerText(),oldPreview,'the previous draft survives two failed correction attempts');
  assert.equal(await page.evaluate(()=>window.__ui.calls.filter(call=>JSON.parse(call.question).request.includes('把时间改到九点')).length),2,'the model retried only once before stopping');
  await page.getByRole('button',{name:'取消调整',exact:true}).click();await dialog.waitFor({state:'hidden'});

  // 4) A transport failure is retryable without silently reapplying or creating a draft.
  await page.evaluate(()=>{window.__ui.networkFail=true;});
  await send('解释一下二叉树');
  await alert.filter({hasText:'网络'}).waitFor({timeout:8000});
  assert.equal(await preview.count(),0,'a failed model call creates no preview');
  await page.getByRole('button',{name:'重试这条请求',exact:true}).click();
  await page.getByText('二叉树有前序、中序和后序遍历，常用递归或栈实现。',{exact:true}).waitFor({timeout:8000});
  assert.equal(await preview.count(),0,'a read-only answer does not create a draft');
  assert.deepEqual(errors,[]);
  await context.close();
 }
 console.log('PASS agent intelligence UI phase4: desktop light and 390px dark, sync diff + refreshed preview + explicit confirm/undo, measured preview counts, model correction retry, preserved draft on repeated failure and network retry');
}finally{await browser?.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);process.exitCode=1;});
