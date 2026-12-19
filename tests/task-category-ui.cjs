'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist');
const server=http.createServer((req,res)=>{const target=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/^\/$/,'/index.html'));if(!target.startsWith(root+path.sep)){res.writeHead(403).end();return;}try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'})[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));}catch{res.writeHead(404).end();}});
(async()=>{let browser;try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
 for(const width of [1440,390]){
  const context=await browser.newContext({viewport:{width,height:1000},isMobile:width<600,hasTouch:width<600,timezoneId:'Asia/Shanghai'});
  await context.addInitScript(require('./ui-fixture.cjs'));
  await context.addInitScript(()=>{const state=window.__ui.get();const date=new Date();date.setDate(date.getDate()+1);const due=date.toLocaleDateString('sv-SE');state.page='home';state.tasks=[{id:901,title:'旧未分类事项',subject:'',minutes:45,actual:0,done:false,priority:'中',due,start:'',end:''},{id:902,title:'旧有科目任务',subject:'数学',minutes:45,actual:0,done:false,priority:'中',due,start:'',end:''}];state.settings={...state.settings,onboardingDismissed:true};window.studyflowDesktop.saveData(state);if(innerWidth<600)window.studyflowDesktop.platform='mobile';});
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));await page.goto(`http://127.0.0.1:${server.address().port}/`);
  if(width<600)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'计划',exact:true}).click();else await page.getByRole('navigation',{name:'学习空间'}).getByRole('button',{name:'计划与日历',exact:true}).click();
  await page.getByRole('heading',{name:'计划与日历',exact:true}).waitFor();
  const date=new Date();date.setDate(date.getDate()+1);const due=date.toLocaleDateString('sv-SE');
  async function create(title,category){
   await page.getByRole('button',{name:'新建任务',exact:true}).click();
   const dialog=page.getByRole('dialog',{name:'创建任务',exact:true});
   await dialog.getByLabel('任务名称',{exact:true}).fill(title);await dialog.getByLabel('计划日期',{exact:true}).fill(due);
   assert.equal(await dialog.getByLabel('任务类别',{exact:true}).inputValue(),'learning','new tasks default to learning');
   await dialog.getByLabel('任务类别',{exact:true}).selectOption(category);
   if(category==='learning')assert.equal(await dialog.getByLabel('科目（可不选）',{exact:true}).count(),1);
   else assert.equal(await dialog.getByLabel('科目（可不选）',{exact:true}).count(),0,'work and life tasks do not ask for a subject');
   await dialog.getByRole('button',{name:'创建任务',exact:true}).click();await dialog.waitFor({state:'hidden'});
   await page.waitForFunction(title=>window.__ui.get().tasks.some(task=>task.title===title),title);
  }
  await create('工作周报','work');await create('生活采购','life');
  const created=await page.evaluate(()=>window.__ui.get().tasks.filter(task=>['工作周报','生活采购'].includes(task.title)).map(({title,category,subject})=>({title,category,subject})));
  assert.deepEqual(created,[{title:'工作周报',category:'work',subject:''},{title:'生活采购',category:'life',subject:''}]);
  assert.equal(await page.getByRole('button',{name:'旧未分类事项',exact:true}).count(),1);
  assert.equal(await page.getByRole('button',{name:'旧有科目任务',exact:true}).count(),1);
  await page.getByRole('button',{name:'旧未分类事项',exact:true}).click();
  const edit=page.getByRole('dialog',{name:'编辑任务',exact:true});
  assert.equal(await edit.getByLabel('任务类别',{exact:true}).inputValue(),'','old tasks without a subject remain unclassified');
  await edit.getByRole('button',{name:'取消',exact:true}).click();
  assert.deepEqual(errors,[]);await context.close();
 }
 console.log('PASS task category UI: new task defaults, work/life without subjects and legacy category display on desktop/mobile');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}})().catch(error=>{console.error(error);process.exitCode=1;});
