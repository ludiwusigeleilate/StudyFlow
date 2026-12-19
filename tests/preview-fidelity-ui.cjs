'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../dist'),shots=path.resolve(__dirname,'../test-results/preview-fidelity');
const reference=process.env.STUDYFLOW_REFERENCE_DIR;
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost'),ref=url.pathname.startsWith('/files/');
 const base=ref?reference:root;if(!base){res.writeHead(404);res.end();return;}
 const target=path.resolve(base,'.'+(ref?url.pathname.slice(6):(url.pathname==='/'?'/index.html':url.pathname)));
 if(!target.startsWith(path.resolve(base)+path.sep)){res.writeHead(403);res.end();return;}
 try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'})[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));}catch{res.writeHead(404);res.end();}
});
(async()=>{let browser;try{
 fs.mkdirSync(shots,{recursive:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin=`http://127.0.0.1:${server.address().port}`;
 browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
 if(reference){const page=await browser.newPage({viewport:{width:1600,height:1160}});for(const style of ['editorial','ghibli']){
  await page.goto(`${origin}/files/08-dual-theme-daily-quote-final.html#today?style=${style}`);await page.waitForFunction(()=>window.__dualThemeReady);
  await page.locator('.desktop').screenshot({path:path.join(shots,`reference-${style}-desktop.png`)});
  await page.locator('.phone').screenshot({path:path.join(shots,`reference-${style}-mobile.png`)});
 }await page.close();}
 for(const width of [1360,390,360])for(const appearance of ['journal','ghibli']){
  const mobile=width<768,context=await browser.newContext({viewport:{width,height:mobile?850:1000},isMobile:mobile,hasTouch:mobile,timezoneId:'Asia/Shanghai'});
  await context.addInitScript({content:`(${require('./ui-fixture.cjs').toString()})();const fixtureLoad=window.studyflowDesktop.loadData;window.studyflowDesktop.loadData=async()=>{const result=await fixtureLoad();if(!localStorage.getItem('studyflow-ui-fixture')){result.data.settings.appearance=${JSON.stringify(appearance)};
const day=result.data.selectedDate,base={due:day,done:false,actual:0,priority:'中',checklist:[]};
result.data.tasks=[{...base,id:1,subject:'数学',title:'极限与连续专题',minutes:60,start:'09:00',end:'10:00',description:'专题训练 · 12 道练习'},{...base,id:2,subject:'英语',title:'阅读精练一篇',minutes:30,start:'11:00',end:'11:30',description:'精读与选项分析'},{...base,id:3,subject:'408',title:'树与二叉树',minutes:45,start:'14:00',end:'14:45',description:'知识回顾 · 典型题'},{...base,id:4,subject:'政治',title:'马原知识点回顾',minutes:20,start:'19:00',end:'19:20',description:'整理易混概念'},...[5,6,7].map(id=>({...base,id,subject:'数学',title:'已完成学习 '+id,minutes:20,start:'',end:'',done:true}))];
result.data.sessions=[{id:10,date:day,taskId:1,task:'极限与连续专题',subject:'数学',minutes:85}];
result.data.checkins=Array.from({length:14},(_,i)=>{const date=new Date(day+'T12:00:00');date.setDate(date.getDate()-i);return date.toLocaleDateString('sv-SE');});
const exam=new Date(day+'T12:00:00');exam.setDate(exam.getDate()+54);result.data.examDate=exam.toLocaleDateString('sv-SE');
}return result;};${mobile?"window.studyflowDesktop.platform='mobile';":''}`});
  const page=await context.newPage();page.setDefaultTimeout(8000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);await page.getByRole('heading',{name:'今日总览',exact:true}).waitFor();
  const label=`${appearance}-${width}`;
  if(appearance==='journal'){
   await page.locator('.journal-period').first().waitFor();
   const row=page.locator('.sf-task-row').first();
   assert(await row.locator('.task-time').isVisible(),`${label}: timeline time is visible`);
   const time=await row.locator('.task-time').boundingBox(),check=await row.locator('.task-checkbox').boundingBox();assert(time.x<check.x,`${label}: time left, check right`);
   assert(await page.locator('.journal-plant').isVisible(),`${label}: original watercolor decoration`);
   if(!mobile){const sidebar=await page.locator('.desktop-sidebar').boundingBox();assert(sidebar.width<=80,`${label}: original icon rail`);}
  }else{
   const art=await page.locator('.home-landscape .landscape-art').boundingBox();if(mobile)assert(art.height>=140,`${label}: full landscape artwork`);
   assert((await page.locator('.landscape-copy h2').innerText()).replace(/\s/g,'')==='沿着自己的节奏，走向想去的地方。',`${label}: original two-line headline`);
   assert(await page.locator('.sf-task-row .task-subject-icon').first().count(),`${label}: colored subject icon`);
  }
  const quote=page.locator('.daily-quote');assert.equal(await quote.locator('time').getAttribute('datetime'),await page.evaluate(()=>window.__ui.get().selectedDate));assert.equal(await quote.locator('.quote-art').count(),1,'original quote illustration');
  await page.screenshot({path:path.join(shots,`${label}-today.png`)});
  if(mobile){assert.equal(await page.locator('.desktop-topbar').isVisible(),false,'single-layer mobile heading');
   assert.equal(await page.locator('.home-desktop-create').first().isVisible(),false,'desktop create button never squeezes the mobile heading');
   if(appearance==='ghibli')assert((await page.locator('.story-header h1').boundingBox()).height<50,'original mobile title stays on one line');
   if(appearance==='ghibli')assert.equal(await page.locator('.daily-quote-text').evaluate(el=>getComputedStyle(el).fontSize),'14px','mobile quote keeps the reference reading size');
   const fab=page.locator('.home-fab');
   if(await fab.isVisible()){await fab.click();await page.getByRole('dialog').waitFor();await page.getByRole('button',{name:'取消',exact:true}).click();}
   else{assert((await fab.getAttribute('class')).includes('quote-reading'),'FAB yields only while reading the quote');await page.locator('.home-quick-tools>summary').click();await page.getByLabel('快速添加任务',{exact:true}).fill('格言阅读时仍能新增任务');await page.getByRole('button',{name:'添加',exact:true}).click();await page.getByRole('button',{name:'格言阅读时仍能新增任务',exact:true}).waitFor();}
  }
  const before=await quote.getAttribute('data-quote-id');await quote.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(shots,`${label}-quote.png`)});assert.equal(await quote.getAttribute('data-quote-id'),before);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'no horizontal overflow');assert.deepEqual(errors,[]);await context.close();
 }
 console.log('PASS preview fidelity: journal timeline/icon rail, storybook landscape/headline/subject icons, single mobile heading/FAB, illustrated dated quotes and actual task editing');
}finally{await browser?.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);process.exitCode=1;});
