'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../dist');
const server=http.createServer((req,res)=>{
  const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
  const target=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
  if(!target.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
  try{const content=fs.readFileSync(target);res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'})[path.extname(target)]||'application/octet-stream');res.end(content);}
  catch{res.writeHead(404);res.end();}
});
(async()=>{
 let browser;
 try{
  const screenshots=path.join(__dirname,'../test-results');fs.mkdirSync(screenshots,{recursive:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined,headless:true,args:['--no-sandbox']});
  const context=await browser.newContext({viewport:{width:1360,height:860},timezoneId:'Asia/Shanghai'});
  await context.addInitScript(()=>{
    if(window!==window.top)return;
    const NativeDate=Date;window.__clockOffset=0;
    window.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:[NativeDate.now()+window.__clockOffset]));}static now(){return NativeDate.now()+window.__clockOffset;}};
    const day=new Date().toLocaleDateString('sv-SE');
    const shifted=n=>{const date=new Date(day+'T12:00:00');date.setDate(date.getDate()+n);return date.toLocaleDateString('sv-SE');};
    const task=(id,title,due,minutes=60,extra={})=>({id,title,subject:'408',minutes,actual:0,done:false,priority:'高',due,start:'',end:'',...extra});
    const fixture={tasks:[task(1,'链表边界条件',day),task(2,'英语阅读训练',shifted(-1),45,{subject:'英语'}),task(3,'固定数学课',day,60,{subject:'数学',start:'09:00',end:'10:00'})],
      notes:[{id:100,type:'mistake',subject:'408',title:'空链表判定',content:'先检查 head 是否为空，再访问 next。',reason:'边界条件遗漏',tags:'链表',knowledgePoint:'边界条件',reviewed:false,reviewCount:0,updated:day,nextReview:day},{id:101,type:'mistake',subject:'数学',title:'导数符号判断',content:'先分区间判断导数正负。',reason:'符号错误',tags:'导数',knowledgePoint:'单调性',reviewed:false,reviewCount:0,updated:day,nextReview:day}],
      sessions:[],checkins:[],profile:{nickname:'测试同学',examYear:2028},settings:{reminderEnabled:true,reminderTime:'10:00',dailyBudget:120},examDate:shifted(10),theme:'light',mode:'flex',page:'home',selectedDate:day,filter:'全部',focusDraft:null};
    const key='studyflow-ui-fixture';let stored=JSON.parse(localStorage.getItem(key)||'null')||fixture;
    const copy=x=>JSON.parse(JSON.stringify(x));
    let listener=null,quitListener=null,suspendListener=null;
    const ok=async()=>({ok:true});
    const sync={state:'synced',error:'',conflicts:[],lastSuccess:Date.now()};
    window.__ui={get:()=>copy(stored),emit:event=>listener?.(event),quit:()=>quitListener?.(),suspend:()=>suspendListener?.(),quitReady:false};
    window.studyflowDesktop={
      loadData:async()=>({ok:true,data:copy(stored),workspaceId:'ui-account'}),
      saveData:async snapshot=>{stored=copy(snapshot);localStorage.setItem(key,JSON.stringify(stored));return {ok:true,data:copy(stored),workspaceId:'ui-account'};},
      cloudStatus:async()=>({configured:true,managed:true,user:{id:'user123',email:'fixture@example.org'},workspace:{kind:'account',workspaceId:'ui-account'}}),
      cloudSyncStatus:async()=>copy(sync),cloudSync:async input=>{window.__ui.resolutions=input?.resolutions;return {ok:true,...sync};},
      onSyncEvent:fn=>{listener=fn;return ()=>{listener=null;}},
      onBeforeQuit:fn=>{quitListener=fn;return ()=>{quitListener=null;}},
      onSuspend:fn=>{suspendListener=fn;return ()=>{suspendListener=null;}},
      quitReady:async()=>{window.__ui.quitReady=true;return {ok:true};},
      workspaceListBackups:async()=>({ok:true,items:[]}),workspaceCheckpoint:ok,
      updateStatus:async()=>({configured:false,state:'unavailable',reason:'尚未配置更新源'}),
      updateReminder:async payload=>{window.__ui.reminder=copy(payload);return {ok:true};},previewReminder:ok,focusNotify:ok,
      widgetOpen:async()=>{window.__ui.widgetOpened=true;return {ok:true};},
      onWidgetAction:fn=>{window.__ui.widgetAction=fn;return ()=>{};},
      aiStatus:async()=>({providers:{zhipu:{configured:!!window.__ui.freeConfigured,model:'glm-4.7-flash'},openai:{configured:!!window.__ui.aiConfigured,model:'fixture-model'}},canRemember:false}),
      configureAI:async input=>{window.__ui.freeConfiguration=copy(input);window.__ui.freeConfigured=!input.clear;return {ok:true};},
      askAI:async input=>{window.__ui.aiInput=copy(input);return {ok:true,answer:'先判空，再遍历；用空链表和单节点验证边界。'};},
      cloudHistory:async()=>({ok:true,items:[]}),
      exportBackup:async content=>{window.__ui.exported=content;return {ok:true};},
    };
  });
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',dialog=>dialog.accept());
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.getByRole('heading',{name:'今日总览',exact:true}).waitFor();
  await page.waitForFunction(()=>[...document.querySelectorAll('.title-logo,.brand-square')].every(img=>img.complete&&img.naturalWidth===192));
  assert.equal(await page.locator('.title-logo,.brand-square').count(),2,'title and sidebar use the selected brand image');
  const favicon=await page.request.get(new URL(await page.locator('link[rel=icon]').getAttribute('href'),page.url()).href);
  assert.equal(favicon.status(),200,'packaged favicon is available');
  const visible=await page.locator('body').innerText();assert(!/v1\.5|RC|开发验收版|开发版/.test(visible),'release labels removed from visible UI');
  assert.equal(await page.locator('.sf-task-row').count(),2);
  assert.equal(await page.locator('.desktop-sidebar').getByText(/账号|登录|注册/).count(),0,'daily navigation has no account entry');
  assert.equal(await page.locator('.desktop-nav').getByRole('button',{name:'学习助手',exact:true}).count(),1,'assistant is directly accessible');
  assert.equal(await page.locator('.app-shell').evaluate(el=>getComputedStyle(el).getPropertyValue('--blue').trim()),'#355fb3');
  assert.equal(await page.locator('.desktop-topbar').getByRole('button',{name:/登录|注册|我的账号/}).count(),0);
  // Compact navigation is device-local and does not discard draft input.
  await page.getByLabel('快速添加任务',{exact:true}).fill('尚未保存的草稿');
  await page.getByRole('button',{name:'收起侧栏',exact:true}).click();
  assert.equal(await page.locator('.desktop-sidebar').evaluate(el=>el.getBoundingClientRect().width),64);
  assert.equal(await page.getByLabel('快速添加任务',{exact:true}).inputValue(),'尚未保存的草稿');
  await page.screenshot({path:path.join(screenshots,'compact-sidebar.png')});
  await page.reload();await page.getByRole('button',{name:'展开侧栏',exact:true}).waitFor();
  await page.getByRole('button',{name:'展开侧栏',exact:true}).click();
  // Keyboard creation, save, and restart persist the new task.
  await page.keyboard.press('Control+n');
  await page.getByLabel('任务名称',{exact:true}).fill('线性表复习');
  await page.locator('.task-details-editor>summary').click();
  await page.getByLabel('任务说明',{exact:true}).fill('指定教材范围：第三章第 2 节');
  await page.getByLabel('新步骤',{exact:true}).fill('阅读讲义');await page.getByRole('button',{name:'添加步骤',exact:true}).click();
  await page.getByLabel('新步骤',{exact:true}).fill('完成练习');await page.getByLabel('新步骤',{exact:true}).press('Enter');
  assert.equal(await page.locator('.editor-step').count(),2);

  await page.getByRole('button',{name:'创建任务',exact:true}).click();
  await page.getByText('线性表复习',{exact:true}).waitFor();
  await page.locator('.sf-task-row').filter({hasText:'线性表复习'}).locator('.task-step-details>summary').click();
  await page.getByLabel('完成 线性表复习 的步骤 阅读讲义',{exact:true}).check();
  await page.waitForFunction(()=>window.__ui.get().tasks.find(t=>t.title==='线性表复习').checklist[0].done);
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.find(t=>t.title==='线性表复习').done),false,'step progress never completes the parent');
  await page.reload();await page.getByText('线性表复习',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.find(t=>t.title==='线性表复习').description),'指定教材范围：第三章第 2 节');
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.find(t=>t.title==='线性表复习').checklist[0].done),true);
  await page.getByRole('button',{name:'线性表复习',exact:true}).click();
  await page.getByRole('heading',{name:'编辑学习任务',exact:true}).waitFor();await page.keyboard.press('Escape');
  const keyboardRow=page.locator('.sf-task-row').filter({hasText:'线性表复习'});
  await keyboardRow.focus();await page.keyboard.press('Shift+F10');
  assert.equal(await page.evaluate(()=>document.activeElement.textContent.trim()),'编辑任务');
  await page.keyboard.press('ArrowDown');assert.equal(await page.evaluate(()=>document.activeElement.textContent.trim()),'标记完成');
  await page.keyboard.press('End');assert.equal(await page.evaluate(()=>document.activeElement.textContent.trim()),'删除任务');
  await page.keyboard.press('Escape');assert(await keyboardRow.evaluate(el=>el===document.activeElement));
  await page.getByText('线性表复习',{exact:true}).click({button:'right'});
  await page.getByRole('menuitem',{name:'删除任务',exact:true}).click();
  await page.getByRole('button',{name:'确定删除',exact:true}).click();
  await page.waitForFunction(()=>!window.__ui.get().tasks.some(t=>t.title==='线性表复习'));
  await page.keyboard.press('Control+z');await page.getByText('线性表复习',{exact:true}).waitFor();
  await page.getByRole('button',{name:'批量操作',exact:true}).click();
  await page.getByLabel('全选',{exact:true}).check();
  await page.locator('.task-selection-bar').getByRole('button',{name:'删除',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().tasks.filter(t=>t.due===new Date().toLocaleDateString('sv-SE')).length===0);
  await page.keyboard.press('Control+z');await page.getByText('线性表复习',{exact:true}).waitFor();
  // IME composing keystrokes must not activate global commands.
  await page.evaluate(()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'n',ctrlKey:true,isComposing:true,bubbles:true})));
  assert.equal(await page.getByRole('heading',{name:'创建学习任务'}).count(),0);
  await page.keyboard.press('Control+k');await page.getByLabel('全局搜索').fill('线性表');
  await page.locator('.command-results button').first().click();
  await page.getByRole('heading',{name:'编辑学习任务',exact:true}).waitFor();await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');await page.getByLabel('全局搜索').fill('指定教材范围');
  assert.equal(await page.locator('.command-results button').count(),1,'task descriptions participate in global search');
  await page.keyboard.press('Escape');
  await page.getByLabel('筛选当日任务',{exact:true}).fill('阅读讲义');
  assert.equal(await page.locator('.sf-task-row').count(),1,'task steps participate in plan filtering');
  await page.getByLabel('筛选当日任务',{exact:true}).fill('');
  await page.getByRole('button',{name:'线性表复习',exact:true}).click({button:'right'});
  await page.getByRole('menuitem',{name:'复制为新任务',exact:true}).click();
  await page.getByRole('heading',{name:'创建学习任务',exact:true}).waitFor();
  assert.equal(await page.getByLabel('任务说明',{exact:true}).inputValue(),'指定教材范围：第三章第 2 节');
  assert.equal(await page.getByLabel('完成步骤 阅读讲义',{exact:true}).isChecked(),false);
  const beforeCopy=await page.evaluate(()=>window.__ui.get().tasks.length);
  await page.getByRole('button',{name:'取消',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.length),beforeCopy,'copy draft cancel creates nothing');
  await page.getByRole('button',{name:'线性表复习',exact:true}).click({button:'right'});
  await page.getByRole('menuitem',{name:'复制为新任务',exact:true}).click();
  await page.getByLabel('任务名称',{exact:true}).fill('复用线性表练习');
  await page.getByRole('button',{name:'创建任务',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().tasks.some(t=>t.title==='复用线性表练习'));
  const copied=await page.evaluate(()=>window.__ui.get().tasks.find(t=>t.title==='复用线性表练习'));
  assert.equal(copied.actual,0);assert.equal(copied.done,false);assert(copied.checklist.every(s=>!s.done));
  await page.locator('.content-container').evaluate(el=>el.scrollTo({top:0}));
  await page.screenshot({path:path.join(screenshots,'workspace-redesign.png')});
  const nav=async name=>{
    if(name==='设置与数据'){await page.locator('.sidebar-settings').click();return;}
    if(name==='账号中心'){
      await page.locator('.sidebar-settings').click();
      await page.getByRole('button',{name:'管理账号与同步',exact:true}).click();return;
    }
    await page.locator('.desktop-nav').getByRole('button',{name:name==='数据统计'?'学习统计':name,exact:true}).click();
  };
  await page.getByRole('button',{name:'个人资料',exact:true}).click();
  await page.getByLabel('上传头像',{exact:true}).setInputFiles({name:'bad.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg/>')});
  await page.getByRole('alert').getByText('请选择 JPG、PNG 或 WebP 图片。',{exact:true}).waitFor();
  const avatarPNG=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=90;canvas.height=60;const c=canvas.getContext('2d');c.fillStyle='#355fb3';c.fillRect(0,0,90,60);return canvas.toDataURL('image/png').split(',')[1];});
  await page.getByLabel('上传头像',{exact:true}).setInputFiles({name:'avatar.png',mimeType:'image/png',buffer:Buffer.from(avatarPNG,'base64')});
  await page.waitForFunction(()=>!!document.querySelector('.profile-editor .user-avatar img'));
  assert.equal(await page.evaluate(()=>window.__ui.get().profile.avatar||''),'','avatar preview is not committed');
  await page.getByRole('button',{name:'保存个人资料',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().profile.avatar?.startsWith('data:image/jpeg;base64,'));
  const avatarSaved=await page.evaluate(()=>window.__ui.get().profile.avatar);
  assert(avatarSaved.length<100000);
  await page.reload();await page.locator('.sidebar-profile .user-avatar img').waitFor();
  await page.getByRole('button',{name:'个人资料',exact:true}).click();
  await page.screenshot({path:path.join(screenshots,'profile-avatar.png')});
  await page.getByRole('button',{name:'移除头像',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.__ui.get().profile.avatar),avatarSaved,'removal stays a preview until save');
  await page.getByRole('button',{name:'保存个人资料',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().profile.avatar==='');
  await page.getByLabel('上传头像',{exact:true}).setInputFiles({name:'avatar.png',mimeType:'image/png',buffer:Buffer.from(avatarPNG,'base64')});
  await page.waitForFunction(()=>!!document.querySelector('.profile-editor .user-avatar img'));
  await page.getByRole('button',{name:'保存个人资料',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().profile.avatar?.startsWith('data:image/jpeg;base64,'));
  await nav('学习助手');
  assert.equal(await page.getByLabel('学习问题').isDisabled(),true,'offline actions do not require a model');
  assert.equal(await page.getByLabel('选择服务商').isVisible(),false,'connection settings are collapsed');
  assert.equal(await page.getByRole('button',{name:'连接默认免费模型',exact:true}).count(),1);
  await page.getByRole('button',{name:'连接默认免费模型',exact:true}).click();
  assert.equal(await page.getByLabel('选择服务商').inputValue(),'zhipu');
  assert.equal(await page.getByLabel('模型名称').inputValue(),'glm-4.7-flash');
  assert(await page.getByLabel('模型名称').evaluate(el=>el.readOnly));
  assert.equal(await page.evaluate(()=>window.__ui.aiInput),undefined,'opening setup never sends a question');
  await page.locator('.assistant-connection>summary').click();
  await page.getByRole('button',{name:'复习 2 道错题',exact:true}).click();
  await page.getByRole('button',{name:'关闭复习',exact:true}).click();
  await page.getByRole('button',{name:'专注：链表边界条件',exact:true}).click();
  await page.getByRole('heading',{name:'专注计时',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.get().focusDraft.taskId),1);
  await nav('学习助手');await page.getByRole('button',{name:'写复盘笔记',exact:true}).click();
  await page.getByRole('heading',{name:'新建错题或笔记',exact:true}).waitFor();await page.keyboard.press('Escape');
  await page.evaluate(()=>{window.__ui.aiConfigured=true;});await nav('今日总览');await nav('学习助手');
  await page.getByLabel('学习问题').waitFor();await page.waitForFunction(()=>!document.querySelector('.ai-input-row textarea').disabled);
  await page.getByLabel('学习问题').fill('链表边界怎么判断');
  await page.getByRole('button',{name:'发送问题 →',exact:true}).click();
  await page.getByRole('button',{name:'保存为笔记',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.aiInput.includeContext),false);
  assert.equal(await page.evaluate(()=>window.__ui.aiInput.context),'','summary is omitted without opting in');
  await page.getByRole('button',{name:'保存为笔记',exact:true}).click();
  assert.equal(await page.getByLabel('标题',{exact:true}).inputValue(),'链表边界怎么判断');
  assert.equal(await page.getByLabel('记录类型').inputValue(),'note');
  await page.getByRole('button',{name:'取消',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.__ui.get().notes.length),2,'cancel does not save a note');
  await page.getByRole('button',{name:'保存为笔记',exact:true}).click();
  await page.getByLabel('学习科目').selectOption('英语');
  await page.getByRole('button',{name:'保存记录',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().notes.some(n=>n.title==='链表边界怎么判断'&&n.type==='note'&&n.subject==='英语'));
  await page.screenshot({path:path.join(screenshots,'assistant-blue.png')});
  // Existing configured providers remain usable; new free setup selects a fixed model.
  assert.equal(await page.evaluate(()=>window.__ui.aiInput.provider),'openai');
  await page.locator('.assistant-connection>summary').click();
  await page.getByLabel('选择服务商').selectOption('zhipu');
  await page.getByLabel('智谱（默认免费模型） API Key').fill('fixture-free-key-123456');
  await page.getByRole('button',{name:'连接 智谱（默认免费模型）',exact:true}).click();
  await page.getByRole('button',{name:'清除当前服务商密钥',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.freeConfiguration.model),'glm-4.7-flash');
  await nav('今日总览');await nav('学习助手');
  await page.waitForFunction(()=>!document.querySelector('.ai-input-row textarea').disabled);
  await page.getByLabel('学习问题').fill('默认免费模型学习建议');
  await page.getByRole('button',{name:'发送问题 →',exact:true}).click();
  await page.getByRole('button',{name:'保存为笔记',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.aiInput.provider),'zhipu');
  assert.equal(await page.evaluate(()=>window.__ui.aiInput.context),'');
  await page.screenshot({path:path.join(screenshots,'assistant-default-free.png')});
  await nav('今日总览');
  await page.locator('.batch-entry>summary').click();
  await page.getByLabel('批量任务名称').fill('批量有效任务\n'+'字'.repeat(61));
  const taskCount=await page.evaluate(()=>window.__ui.get().tasks.length);
  await page.getByRole('button',{name:'添加 2 项',exact:true}).click();
  await page.getByRole('alert').getByText(/第 2 项/).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.length),taskCount,'invalid batch creates nothing');
  assert((await page.getByLabel('批量任务名称').inputValue()).includes('批量有效任务'),'failed batch keeps draft');
  await page.getByLabel('快速任务科目').selectOption('英语');
  await page.getByLabel('快速任务预计时长').selectOption('45');
  await page.getByLabel('批量任务名称').fill('批量阅读训练\n\n批量单词复盘');
  await page.getByRole('button',{name:'添加 2 项',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().tasks.filter(t=>['批量阅读训练','批量单词复盘'].includes(t.title)).length===2);
  assert.equal(await page.getByLabel('批量任务名称').inputValue(),'');
  await page.reload();await page.getByRole('button',{name:'批量阅读训练',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.find(t=>t.title==='批量阅读训练').minutes),45);
  // Quick entry, overdue discovery and batch date change work without opening an editor.
  await page.getByLabel('快速添加任务',{exact:true}).fill('快速复习任务');
  const imePrevented=await page.getByLabel('快速添加任务',{exact:true}).evaluate(el=>{
    el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    const ev=new KeyboardEvent('keydown',{key:'Enter',isComposing:true,cancelable:true,bubbles:true});
    el.dispatchEvent(ev);el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));return ev.defaultPrevented;
  });assert(imePrevented,'IME candidate confirmation must not submit the quick task');
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.some(t=>t.title==='快速复习任务')),false);
  await page.getByLabel('快速添加任务',{exact:true}).press('Enter');
  await page.getByText('快速复习任务',{exact:true}).waitFor();
  await page.reload();await page.getByText('快速复习任务',{exact:true}).waitFor();
  await page.getByRole('button',{name:/^逾期/}).click();
  await page.getByText('英语阅读训练',{exact:true}).waitFor();
  await page.getByText('英语阅读训练',{exact:true}).click({button:'right'});
  await page.getByRole('menuitem',{name:'移至今天',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().tasks.find(t=>t.id===2).due===new Date().toLocaleDateString('sv-SE'));
  await page.getByRole('button',{name:/^今天/}).click();
  await page.getByRole('button',{name:'批量操作',exact:true}).click();
  await page.getByLabel('选择 快速复习任务',{exact:true}).check();
  const tomorrow=await page.evaluate(()=>{const d=new Date();d.setDate(d.getDate()+1);return d.toLocaleDateString('sv-SE');});
  await page.getByLabel('批量改期日期').fill(tomorrow);
  await page.getByRole('button',{name:'改期',exact:true}).click();
  await page.waitForFunction(date=>window.__ui.get().tasks.find(t=>t.title==='快速复习任务').due===date,tomorrow);
  // Closing a review before giving feedback must not mark its linked task done.
  await page.evaluate(()=>{const data=window.__ui.get();data.tasks.push({id:999,title:'复习：空链表判定',subject:'408',minutes:15,actual:0,done:false,priority:'高',due:new Date().toLocaleDateString('sv-SE'),start:'',end:'',reviewNoteId:100});window.__ui.emit({workspaceId:'ui-account',before:window.__ui.get(),snapshot:data});});
  await page.locator('.sf-task-row').filter({hasText:'复习：空链表判定'}).getByRole('button',{name:'标记完成',exact:true}).click();
  await page.getByRole('button',{name:'关闭复习',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.find(t=>t.id===999).done),false);

  await nav('错题与笔记');
  const reviewCountBefore=await page.evaluate(()=>window.__ui.get().notes.find(n=>n.id===100).reviewCount);
  await page.getByRole('button',{name:'空链表判定',exact:true}).click();
  await page.getByRole('dialog').getByText('先检查 head 是否为空，再访问 next。',{exact:true}).waitFor();
  await page.screenshot({path:path.join(screenshots,'note-reader.png')});
  await page.keyboard.press('Escape');assert.equal(await page.getByRole('dialog').count(),0);
  assert.equal(await page.evaluate(()=>document.activeElement.textContent.trim()),'空链表判定','reading dialog returns keyboard focus');
  assert.equal(await page.evaluate(()=>window.__ui.get().notes.find(n=>n.id===100).reviewCount),reviewCountBefore,'reading is not review feedback');
  await page.getByLabel('搜索学习记录',{exact:true}).fill('单调性');
  assert.equal(await page.locator('.knowledge-card').count(),1,'knowledge point search works');
  await page.getByRole('button',{name:'连续复习 1 道',exact:true}).click();
  await page.getByRole('heading',{name:'导数符号判断',level:2,exact:true}).waitFor();
  await page.getByRole('button',{name:'关闭复习',exact:true}).click();
  await page.getByLabel('搜索学习记录',{exact:true}).fill('');
  await page.getByRole('button',{name:'连续复习 2 道',exact:true}).click();
  await page.getByRole('button',{name:'查看错题记录',exact:true}).click();
  await page.getByRole('button',{name:'仍不会',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().notes.find(n=>n.id===100).reviewLevel==='again');
  await page.getByRole('heading',{name:'导数符号判断',exact:true,level:2}).waitFor();
  await page.getByRole('button',{name:'查看错题记录',exact:true}).click();await page.getByRole('button',{name:'熟练掌握',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().notes.find(n=>n.id===101).reviewLevel==='easy');
  assert.equal(await page.evaluate(()=>window.__ui.get().tasks.find(t=>t.id===999).done),true,'review task finishes only after feedback');
  await nav('学习计划');
  assert.equal(await page.getByText('自适应七日排程',{exact:true}).isVisible(),false,'planning tools are optional');
  await page.locator('.plan-tools>summary').click();await page.getByText('自适应七日排程',{exact:true}).waitFor();
  await page.getByRole('button',{name:'查看重排建议',exact:true}).click();
  await page.getByRole('button',{name:/应用 \d+ 项调整/}).click();
  assert.equal((await page.evaluate(()=>window.__ui.get().tasks.find(t=>t.id===3))).start,'09:00','adaptive flow preserves fixed arrangement');
  // A deliberately early review can complete its selected future task.
  await page.evaluate(date=>{const before=window.__ui.get(),data=window.__ui.get();data.tasks.push({id:1000,title:'提前复习：空链表',subject:'408',minutes:15,actual:0,done:false,priority:'高',due:date,start:'',end:'',reviewNoteId:100});window.__ui.emit({workspaceId:'ui-account',before,snapshot:data});},tomorrow);
  await page.getByLabel('选择日期',{exact:true}).fill(tomorrow);
  await page.locator('.batch-entry>summary').click();
  await page.getByLabel('批量任务名称').fill('次日批量任务');
  await page.getByRole('button',{name:'添加 1 项',exact:true}).click();
  await page.waitForFunction(date=>window.__ui.get().tasks.some(t=>t.title==='次日批量任务'&&t.due===date),tomorrow);
  await page.locator('.sf-task-row').filter({hasText:'提前复习：空链表'}).getByRole('button',{name:'标记完成',exact:true}).click();
  await page.getByRole('button',{name:'查看错题记录',exact:true}).click();await page.getByRole('button',{name:'可以掌握',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().tasks.find(t=>t.id===1000).done===true);
  await nav('数据统计');await page.locator('.forecast-details>summary').click();
  assert((await page.locator('body').innerText()).includes('记录不足'),'insufficient data is explicit');
  await nav('专注计时');await page.getByLabel('选择当前学习任务').selectOption('0');await page.getByLabel('自由专注科目').selectOption('英语');await page.getByRole('button',{name:/开始专注/}).click();
  await page.getByRole('button',{name:/暂停计时/}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.get().focusDraft.free),true);
  assert.equal(await page.evaluate(()=>window.__ui.get().focusDraft.taskId),null);
  await page.evaluate(()=>window.__ui.suspend());
  await page.waitForFunction(()=>window.__ui.get().focusDraft?.status==='paused');
  await page.getByRole('button',{name:/开始专注|继续专注/}).waitFor();
  await page.evaluate(()=>window.__ui.quit());await page.waitForFunction(()=>window.__ui.quitReady);
  await nav('学习日历');await page.getByRole('button',{name:'年视图',exact:true}).click();
  assert.equal(await page.locator('.year-month-tile').count(),12);
  await nav('账号中心');assert.equal(await page.getByRole('button',{name:/上传本机|拉取云端|覆盖本地/}).count(),0,'no destructive daily sync controls');
  await page.evaluate(()=>window.__ui.emit({workspaceId:'ui-account',status:{state:'conflict',error:'模拟同时编辑',conflicts:[{key:'tasks:1:title',label:'任务名称',local:'本地标题',remote:'云端标题'}]}}));
  await page.locator('.conflict-choice input[value="remote"]').check();await page.getByRole('button',{name:'合并已选版本',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.resolutions?.['tasks:1:title']==='remote');
  await page.evaluate(()=>window.__ui.emit({workspaceId:'ui-account',status:{state:'conflict',error:'模拟头像冲突',conflicts:[{key:'field:profile.avatar',label:'个人头像',local:window.__ui.get().profile.avatar,remote:''}]}}));
  await page.getByText('个人头像',{exact:true}).waitFor();
  assert(!(await page.locator('.account-conflicts').innerText()).includes('data:image'),'avatar conflicts show previews, not encoded image text');
  await page.locator('.conflict-choice input[value="remote"]').check();await page.getByRole('button',{name:'合并已选版本',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.resolutions?.['field:profile.avatar']==='remote');
  await nav('设置与数据');await page.getByLabel('每日可用学习时间（分钟）').fill('180');
  await page.getByRole('button',{name:'保存提醒设置',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().settings.dailyBudget===180);
  await page.locator('summary').filter({hasText:'备份与恢复'}).click();await page.getByRole('button',{name:'导出 JSON',exact:true}).click();
  await page.waitForFunction(()=>!!window.__ui.exported);assert.equal(JSON.parse(await page.evaluate(()=>window.__ui.exported)).format,'studyflow-backup-v1');
  // Each native page is reachable in light/dark and narrower DPI-like layouts.
  await nav('今日总览');await page.screenshot({animations:'disabled',path:path.join(screenshots,'today-light.png')});
  await nav('设置与数据');await page.locator('.theme-control').click();await nav('今日总览');assert(await page.locator('.app-shell').evaluate(el=>el.classList.contains('dark')));
  await page.screenshot({animations:'disabled',path:path.join(screenshots,'today-dark.png')});
  // Inspect every main page in both themes and at the minimum supported window.
  for(const theme of ['dark','light']){
    if(theme==='light'){await nav('设置与数据');await page.locator('.theme-control').click();}
    for(const size of [{width:1360,height:860},{width:880,height:600}]){
      await page.setViewportSize(size);
      for(const name of ['今日总览','学习计划','专注计时','错题与笔记','学习日历','数据统计','学习助手','设置与数据']){
        await nav(name);await page.locator('.native-page').waitFor();
        assert(await page.locator('.content-container').evaluate(el=>el.scrollWidth<=el.clientWidth+2),`no clipping: ${theme} ${size.width} ${name}`);
        if(name==='学习助手'){
          await page.locator('.assistant-connection>summary').click();
          assert(await page.getByLabel('选择服务商').isVisible());
          assert(await page.locator('.content-container').evaluate(el=>el.scrollWidth<=el.clientWidth+2),'model connection fits narrow windows');
          await page.locator('.assistant-connection>summary').click();
        }
        await page.screenshot({animations:'disabled',path:path.join(screenshots,`${theme}-${size.width}-${['今日总览','学习计划','专注计时','错题与笔记','学习日历','数据统计','学习助手','设置与数据'].indexOf(name)}.png`)});
      }
    }
  }
  await page.setViewportSize({width:960,height:720});
  for(const name of ['今日总览','学习计划','专注计时','错题与笔记','学习日历','数据统计','学习助手','账号中心','设置与数据']){
    await nav(name);await page.locator('.native-page').waitFor();
    assert(await page.locator('.content-container').evaluate(el=>el.scrollWidth<=el.clientWidth+2),`no horizontal clipping on ${name}`);
  }
  await nav('学习日历');await page.getByRole('button',{name:'月视图',exact:true}).click();await page.screenshot({path:path.join(screenshots,'calendar-month.png')});
  // All date-sensitive views refresh in place at midnight; input is retained.
  await nav('今日总览');await page.getByLabel('快速添加任务',{exact:true}).fill('跨日草稿');
  await page.evaluate(date=>{const before=window.__ui.get(),data=window.__ui.get();data.notes.push({id:200,type:'mistake',subject:'408',title:'跨日待复习',content:'隔日回顾边界条件。',reason:'',tags:'',reviewed:true,reviewCount:1,updated:date,nextReview:date});window.__ui.emit({workspaceId:'ui-account',before,snapshot:data});},tomorrow);
  const nextDay=await page.evaluate(()=>{window.__clockOffset=86400000;return new Date().toLocaleDateString('sv-SE');});
  await page.waitForFunction(date=>document.querySelector('.dashboard-page .subtle').textContent.includes(date),nextDay);
  assert.equal(await page.getByLabel('快速添加任务',{exact:true}).inputValue(),'跨日草稿');
  await page.getByRole('button',{name:/^逾期/}).click();await page.getByText('固定数学课',{exact:true}).waitFor();
  await nav('错题与笔记');await page.getByRole('button',{name:/连续复习/}).waitFor();
  await page.evaluate(()=>{window.__clockOffset=0;});
  await page.getByRole('button',{name:/连续复习/}).waitFor({state:'hidden'});
  await page.getByLabel('搜索学习记录',{exact:true}).fill('跨日');
  await page.evaluate(()=>{window.__clockOffset=86400000;});
  await page.getByRole('button',{name:'连续复习 1 道',exact:true}).waitFor();
  assert.equal(await page.getByLabel('搜索学习记录',{exact:true}).inputValue(),'跨日','midnight refresh keeps note filters');
  await nav('数据统计');await page.locator('.forecast-details>summary').click();
  assert.equal(await page.getByRole('button',{name:'收起侧栏',exact:true}).count(),1);
  await page.evaluate(()=>{window.__clockOffset=0;});
  // Custom subjects flow through every learning surface and retain old records.
  assert.equal(await page.locator('iframe').count(),0,'no legacy renderer is retained');
  await nav('专注计时');if(await page.getByRole('button',{name:'结束并保存',exact:true}).isEnabled())await page.getByRole('button',{name:'结束并保存',exact:true}).click();
  await nav('设置与数据');await page.getByLabel('科目 3',{exact:true}).fill('专业课');await page.getByRole('button',{name:/添加科目/}).click();await page.getByLabel('科目 5',{exact:true}).fill('论文写作');await page.getByRole('button',{name:'保存科目',exact:true}).click();
  await page.waitForFunction(()=>window.__ui.get().subjects.includes('专业课'));
  const renamed=await page.evaluate(()=>window.__ui.get());assert(renamed.tasks.some(t=>t.subject==='专业课'));assert(!renamed.notes.some(n=>n.subject==='408'));assert.equal(renamed.subjects[4],'论文写作');
  await nav('今日总览');await page.getByLabel('快速任务科目').selectOption('论文写作');await page.getByLabel('快速添加任务',{exact:true}).fill('整理实验结果');await page.getByLabel('快速添加任务',{exact:true}).press('Enter');await page.getByText('整理实验结果',{exact:true}).waitFor();
  await page.getByRole('button',{name:/距考研 10 天/}).waitFor();assert.equal(await page.locator('.exam-countdown').innerText(),`距考研 10 天\n${await page.evaluate(()=>window.__ui.get().examDate)}`);
  await page.getByRole('button',{name:'桌面浮窗',exact:true}).click();assert.equal(await page.evaluate(()=>window.__ui.widgetOpened),true);
  await page.evaluate(()=>window.__ui.widgetAction({type:'task',id:window.__ui.get().tasks.find(t=>t.title==='整理实验结果').id}));await page.getByRole('heading',{name:'编辑学习任务',exact:true}).waitFor();assert.equal(await page.getByLabel('学习科目').inputValue(),'论文写作');await page.keyboard.press('Escape');
  await nav('专注计时');await page.getByLabel('选择当前学习任务').selectOption('0');await page.getByLabel('自由专注科目').selectOption('论文写作');await page.getByRole('button',{name:/开始专注/}).click();await page.getByRole('button',{name:'暂停计时',exact:true}).click();
  await page.reload();await page.getByLabel('自由专注科目').waitFor();assert.equal(await page.getByLabel('自由专注科目').inputValue(),'论文写作');
  await nav('设置与数据');await page.getByText('备份与恢复',{exact:true}).click();await page.getByRole('button',{name:'导出 JSON',exact:true}).click();const backup=await page.evaluate(()=>JSON.parse(window.__ui.exported));assert(backup.state.subjects.includes('论文写作'));assert(backup.state.tasks.some(t=>t.title==='整理实验结果'&&t.subject==='论文写作'));
  const reminder=await page.evaluate(()=>window.__ui.reminder);assert.equal(reminder.enabled,true);assert(reminder.taskSchedule.some(t=>t.title==='整理实验结果'),'reminder still receives native tasks after removing legacy iframe');
  await nav('今日总览');await page.screenshot({path:path.join(screenshots,'custom-subject-countdown.png')});
  // Float renderer uses text-only summaries, including untrusted task titles.
  const widgetPage=await context.newPage();
  await widgetPage.addInitScript(()=>{let listener,summary={workspaceId:'a',day:'2026-10-14',theme:'light',days:66,examDate:'2026-12-19',completed:1,todayTotal:3,pendingTotal:3,pinned:true,collapsed:false,tasks:[{id:1,title:'第三章复习与练习',subject:'专业课',minutes:45,due:'2026-10-14'},{id:2,title:'<img src=x onerror=alert(1)>',subject:'论文写作',minutes:30,due:'2026-10-13'}]};window.__widgetActions=[];window.studyflowWidget={load:async()=>({ok:true,summary}),onUpdate:fn=>{listener=fn;},action:async input=>{window.__widgetActions.push(input);if(input.type==='pin')summary.pinned=!summary.pinned;if(input.type==='collapse')summary.collapsed=!summary.collapsed;listener(summary);return {ok:true};}};window.__widgetTheme=()=>{summary.theme='dark';listener(summary);};});
  await widgetPage.goto(`http://127.0.0.1:${server.address().port}/widget.html`);await widgetPage.getByText('66天',{exact:true}).waitFor();assert.equal(await widgetPage.locator('#tasks img').count(),0);assert.equal(await widgetPage.getByText('专业课 · 45 分钟',{exact:true}).count(),1);await widgetPage.setViewportSize({width:360,height:440});await widgetPage.screenshot({path:path.join(screenshots,'desktop-widget-light.png')});
  await widgetPage.getByLabel('切换置顶').click();assert.equal(await widgetPage.getByLabel('切换置顶').getAttribute('aria-pressed'),'false');await widgetPage.getByText('第三章复习与练习',{exact:true}).click();assert.equal((await widgetPage.evaluate(()=>window.__widgetActions.at(-1))).id,1);
  await widgetPage.getByLabel('折叠浮窗').click();assert.equal(await widgetPage.locator('#body').isVisible(),false);await widgetPage.getByLabel('展开浮窗').click();await widgetPage.evaluate(()=>window.__widgetTheme());await widgetPage.screenshot({path:path.join(screenshots,'desktop-widget-dark.png')});await widgetPage.getByLabel('关闭浮窗').click();assert.equal((await widgetPage.evaluate(()=>window.__widgetActions.at(-1))).type,'close');await widgetPage.close();
  assert.deepEqual(errors,[],'no renderer runtime errors');
  console.log('PASS UI: avatar upload/restart/remove, task description/steps/copy, redesigned workspace, default free model setup, existing provider compatibility, blue theme, visible assistant, offline shortcuts, answer-to-note, atomic multiline entry, compact sidebar, title editing, keyboard menu, read-only notes, filtered review, midnight refresh, simple navigation, quick entry, overdue move, batch date changes, continuous review, free focus, nine pages, keyboard and IME, right-click/undo, persisted task, adaptive plan, review feedback, forecast, suspend/quit, calendar, backup, themes and narrow layout');
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
