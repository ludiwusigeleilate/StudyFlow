'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist'),shots=path.resolve(__dirname,'../test-results/experience');
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname,target=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
 if(!target.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
 try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css'})[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));}catch{res.writeHead(404);res.end();}
});
const appearances=[['journal','留白周刊'],['ghibli','吉卜力风格']];
async function fits(page,label){
 const overflow=await page.evaluate(()=>{
  const width=document.documentElement.clientWidth,problems=[];
  for(const el of document.querySelectorAll('.app-shell,.content-container,.mobile-bottom-nav'))if(el.getBoundingClientRect().width&&el.scrollWidth>el.clientWidth+1)problems.push(`${el.className}: ${el.scrollWidth}/${el.clientWidth}`);
  if(document.documentElement.scrollWidth>width+1)problems.push(`document: ${document.documentElement.scrollWidth}/${width}`);
  for(const el of document.querySelectorAll('.content-container button,.content-container input,.content-container select,.content-container textarea,.content-container h1,.mobile-bottom-nav button')){
   const r=el.getBoundingClientRect(),style=getComputedStyle(el);
   if(!r.width||!r.height||style.visibility==='hidden'||style.display==='none')continue;
   if(r.left< -1||r.right>width+1)problems.push(`${el.tagName} ${(el.getAttribute('aria-label')||el.textContent).trim().slice(0,35)}: ${Math.round(r.left)}..${Math.round(r.right)}`);
  }
  return problems;
 });
 assert.deepEqual(overflow,[],`${label}: controls must fit without horizontal clipping`);
}
async function snapshot(page,label){await fits(page,label);await page.locator('.native-toast').waitFor({state:'hidden'});await page.screenshot({path:path.join(shots,`${label}.png`)});}
async function checkMobileToday(page,label){
 const content=page.locator('.content-container');await content.evaluate(el=>el.scrollTo({top:0}));
 if(await page.locator('.home-landscape').count()){
  assert((await page.locator('.landscape-art').boundingBox()).height>=140,'original full landscape is retained');
 }
 await page.locator('.home-quick-tools>summary').click();
 const quick=page.locator('.quick-entry').first(),title=quick.getByRole('textbox',{name:'快速添加任务',exact:true}),options=quick.getByRole('button',{name:'更多任务选项',exact:true});
 const subject=quick.getByRole('combobox',{name:'快速任务科目',exact:true}),minutes=quick.getByRole('combobox',{name:'快速任务预计时长',exact:true}),batch=quick.locator('summary').filter({hasText:'多行添加'});
 assert.equal(await options.getAttribute('aria-expanded'),'false');assert.equal(await subject.isVisible(),false);assert.equal(await minutes.isVisible(),false);assert.equal(await batch.isVisible(),false);
 const draft='尚未提交的树遍历复习';await title.fill(draft);await options.click();
 assert.equal(await options.getAttribute('aria-expanded'),'true');await subject.waitFor();await minutes.waitFor();await batch.waitFor();
 await subject.selectOption('英语');await minutes.selectOption('45');await snapshot(page,`${label}-quick-options`);await options.click();
 assert.equal(await options.getAttribute('aria-expanded'),'false');assert.equal(await subject.isVisible(),false);assert.equal(await minutes.isVisible(),false);assert.equal(await batch.isVisible(),false);
 assert.equal(await title.inputValue(),draft,'collapsing task options preserves the unsubmitted title');
 assert.equal(await page.evaluate(draft=>window.__ui.get().tasks.some(task=>task.title===draft),draft),false,'expanding options does not create a task');await title.fill('');
}
async function appearanceIs(page,id){await page.waitForFunction(id=>document.querySelector('.app-shell')?.dataset.appearance===id,id);}
async function chooseAppearance(page,id,name,mobile){
 const group=page.getByRole('group',{name:mobile?'界面外观':'切换界面外观',exact:true});
 await group.getByRole('button',{name:mobile?name:`切换为${name}`,exact:true}).click();await appearanceIs(page,id);
 await page.waitForFunction(id=>window.__ui.get().settings.appearance===id,id);
}
async function openSettings(page,mobile){
 if(mobile)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'我的',exact:true}).click();
 else await page.locator('.desktop-sidebar').getByRole('button',{name:'设置',exact:true}).click();
 await page.getByRole('heading',{name:'设置',exact:true}).waitFor();
}
async function checkSettings(page,mobile,label){
 await openSettings(page,mobile);
 const picker=page.getByRole('group',{name:'界面外观',exact:true});assert.equal(await picker.getByRole('button').count(),2);
 for(const [id,name]of appearances){await picker.getByRole('button',{name,exact:true}).click();await appearanceIs(page,id);}
 const wasDark=await page.locator('.app-shell').evaluate(el=>el.classList.contains('dark'));
 await page.getByRole('button',{name:wasDark?'深色 · 切换为浅色':'浅色 · 切换为深色',exact:true}).click();
 await page.waitForFunction(wasDark=>document.querySelector('.app-shell').classList.contains('dark')!==wasDark,wasDark);
 await page.getByRole('button',{name:wasDark?'浅色 · 切换为深色':'深色 · 切换为浅色',exact:true}).click();
 await page.waitForFunction(wasDark=>document.querySelector('.app-shell').classList.contains('dark')===wasDark,wasDark);
 await page.locator('summary').filter({hasText:'备份与恢复'}).click();
 await page.getByRole('button',{name:'导出 JSON',exact:true}).click();await page.waitForFunction(()=>!!window.__ui.exported);
 assert.equal(await page.evaluate(()=>JSON.parse(window.__ui.exported).state.settings.appearance),'ghibli','backup retains appearance');
 await snapshot(page,`${label}-settings`);
}
(async()=>{let browser;try{
 fs.mkdirSync(shots,{recursive:true});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 browser=await chromium.launch({headless:true,args:['--no-sandbox'],executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
 for(const width of [1360,360,390])for(const mode of ['light','dark']){
  const mobile=width<600,label=`${mobile?'mobile':'desktop'}-${width}-${mode}`;
  const context=await browser.newContext({viewport:{width,height:mobile?800:900},isMobile:mobile,hasTouch:mobile,timezoneId:'Asia/Shanghai'});
  await context.addInitScript({content:`(${require('./ui-fixture.cjs').toString()})();
   const fixtureLoad=window.studyflowDesktop.loadData;
   window.studyflowDesktop.loadData=async()=>{const result=await fixtureLoad();if(!localStorage.getItem('studyflow-ui-fixture')){result.data.theme=${JSON.stringify(mode)};result.data.settings.appearance='journal';}return result;};
   ${mobile?"window.studyflowDesktop.platform='mobile';":''}
  `});
  const page=await context.newPage(),errors=[];page.setDefaultTimeout(12000);page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
  await page.goto(`http://127.0.0.1:${server.address().port}/`);await page.getByRole('heading',{name:'今日总览',exact:true}).waitFor();
  await appearanceIs(page,'journal');await page.locator('.daily-quote[data-quote-id]:visible').waitFor();
  const quoteId=await page.locator('.daily-quote:visible').getAttribute('data-quote-id');assert(quoteId,'daily quote has an identity');
  if(!mobile){
   // The same local day keeps its quote even while appearance and network state change.
   await context.setOffline(true);
   for(const [id,name]of appearances){await chooseAppearance(page,id,name,false);assert.equal(await page.locator('.daily-quote:visible').getAttribute('data-quote-id'),quoteId);await snapshot(page,`${label}-${id}-today`);}
   await page.evaluate(()=>{window.__clockOffset=86400000;});
   await page.waitForFunction(previous=>document.querySelector('.daily-quote')?.dataset.quoteId!==previous,quoteId);
   assert((await page.locator('.daily-quote:visible').innerText()).trim(),'next-day quote is available offline');
   await context.setOffline(false);await page.reload();await page.getByRole('heading',{name:'今日总览',exact:true}).waitFor();await appearanceIs(page,'ghibli');
   await checkSettings(page,false,label);
  }else{
   const nav=page.getByRole('navigation',{name:'手机学习导航'});
   assert.deepEqual((await nav.getByRole('button').allTextContents()).map(text=>text.trim()),['智能体','今天','学习','广场','我的']);
   await checkSettings(page,true,label);
   for(const [id,name]of appearances){
    await openSettings(page,true);await chooseAppearance(page,id,name,true);
    await nav.getByRole('button',{name:'今天',exact:true}).click();await page.getByRole('heading',{name:'今日总览',exact:true}).waitFor();
    assert.equal(await page.locator('.daily-quote:visible').getAttribute('data-quote-id'),quoteId);await snapshot(page,`${label}-${id}-today`);await checkMobileToday(page,`${label}-${id}`);
    await nav.getByRole('button',{name:'学习',exact:true}).click();await page.getByRole('heading',{name:'学习',exact:true}).waitFor();await snapshot(page,`${label}-${id}-learning`);
    for(const [name,heading]of [['学习计划','学习计划'],['学习日历','学习日历'],['专注计时','专注计时'],['错题与笔记','错题与笔记'],['学习成长','学习成长'],['学习统计','学习数据统计']]){
     await page.locator('.learning-hub').getByRole('button',{name:new RegExp(name)}).click();try{await page.getByRole('heading',{name:heading,exact:true}).waitFor();}catch(error){console.log(label,id,name,await page.evaluate(()=>window.__ui.get().page),errors);await page.screenshot({path:path.join(shots,'navigation-failure.png')});throw error;}
     assert.equal(await nav.getByRole('button',{name:'学习',exact:true}).getAttribute('aria-current'),'page');await snapshot(page,`${label}-${id}-${name}`);
     await page.getByRole('button',{name:'返回学习入口',exact:true}).click();await page.getByRole('heading',{name:'学习',exact:true}).waitFor();
    }
    for(const [tab,heading]of [['智能体','考研智能体'],['广场','学习广场'],['我的','设置']]){
     await nav.getByRole('button',{name:tab,exact:true}).click();await page.getByRole('heading',{name:heading,exact:true}).waitFor();await snapshot(page,`${label}-${id}-${tab}`);
    }
   }
   await page.reload();await page.getByRole('heading',{name:'设置',exact:true}).waitFor();await appearanceIs(page,'ghibli');
  }
  assert.deepEqual(errors,[],`${label}: no uncaught page errors`);await context.close();
 }
 console.log('PASS experience UI: two appearances, persistence, offline midnight quotes, independent light/dark controls, five mobile tabs, six learning destinations, original mobile hero and collapsible task options at 360/390px');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}})().catch(error=>{console.error(error);process.exitCode=1;});
