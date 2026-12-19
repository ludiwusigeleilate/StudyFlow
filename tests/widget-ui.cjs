'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist'),shots=path.resolve(__dirname,'../test-results/widget-transparent');
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://local').pathname;
 if(pathname==='/scene'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><title>StudyFlow 浮窗效果预览</title><style>*{box-sizing:border-box}body{margin:0;min-height:610px;padding:36px 30px;color:#294739;font-family:"Microsoft YaHei",sans-serif;background:radial-gradient(ellipse at 80% 115%,#8aab82 0,transparent 60%),radial-gradient(ellipse at -10% 100%,#b4c3a1 0,transparent 65%),linear-gradient(145deg,#edf0df,#ccd8c5)}h1{font-size:21px;font-weight:500;margin:0 0 6px}p{font-size:12px;margin:0 0 24px;color:#5e735e}.cards{display:flex;gap:16px}.cards>div{width:360px}small{display:block;padding:0 12px;font-size:11px;letter-spacing:1px;color:#4d6958}iframe{display:block;border:0;width:360px;height:440px;background:transparent}.collapsed{height:144px}</style><h1>StudyFlow · 轻一点的桌面</h1><p>背景透明，文字清晰。三种状态均由新版浮窗直接渲染，底图为演示壁纸。</p><div class="cards"><div><small>轻透卡片 · 留白周刊</small><iframe src="/widget.html?opacity=78"></iframe></div><div><small>全透明 · 吉卜力风格</small><iframe src="/widget.html?opacity=0&appearance=ghibli"></iframe></div><div><small>收起之后 · 只留倒计时</small><iframe class="collapsed" src="/widget.html?opacity=65&collapsed=1&appearance=ghibli"></iframe></div></div></html>');return;}
 const target=path.resolve(root,'.'+pathname);if(!target.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
 try{res.setHeader('Content-Type',({'.html':'text/html','.css':'text/css','.js':'text/javascript'})[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));}catch{res.writeHead(404);res.end();}
});
(async()=>{let browser;try{
 fs.mkdirSync(shots,{recursive:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
 const context=await browser.newContext({viewport:{width:360,height:440}});
 await context.addInitScript(()=>{
  const q=new URLSearchParams(location.search),saved=JSON.parse(localStorage.getItem('widget-prefs')||'{}');let render;
  const state={workspaceId:'fixture-account',theme:q.get('theme')||'light',appearance:q.get('appearance')||'journal',pinned:true,collapsed:q.has('collapsed'),backgroundOpacity:Number(q.get('opacity')??saved.backgroundOpacity??78),textTone:saved.textTone||'auto',appearanceOpen:false,days:54,examDate:'2026-12-20',day:'2026-10-27',todayTotal:5,completed:2,pendingTotal:11,tasks:[{id:1,title:'高数 · 极限与连续基础练习',subject:'数学',minutes:45,start:'08:30',due:'2026-10-27'},{id:2,title:'精读一篇英语阅读，记录错因',subject:'英语',minutes:30,start:'',due:'2026-10-27'},{id:3,title:'<script>不执行的任务标题</script>',subject:'408',minutes:40,start:'',due:'2026-10-26'}]};
  if(window.top!==window)state.tasks[2].title='数据结构 · 树与二叉树错题复盘';
  window.__widget={state,calls:[],failSave:false};
  window.__setEstimated=value=>{state.examDateEstimated=value;render(structuredClone(state));};
  window.studyflowWidget={load:async()=>({ok:true,summary:structuredClone(state)}),onUpdate:fn=>{render=fn;},action:async input=>{
   window.__widget.calls.push(input);
   if(input.type==='appearance'){
    if(window.__widget.failSave)return {ok:false,error:'模拟外观保存失败'};
    if(input.backgroundOpacity!==undefined)state.backgroundOpacity=input.backgroundOpacity;if(input.textTone)state.textTone=input.textTone;
    localStorage.setItem('widget-prefs',JSON.stringify({backgroundOpacity:state.backgroundOpacity,textTone:state.textTone}));
   }else if(input.type==='appearance-panel'){state.appearanceOpen=input.open;if(input.open)state.collapsed=false;}
   else if(input.type==='pin')state.pinned=!state.pinned;
   else if(input.type==='collapse'){state.collapsed=!state.collapsed;state.appearanceOpen=false;}
   render(structuredClone(state));return {ok:true};
  }};
 });
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));const base=`http://127.0.0.1:${server.address().port}`;
 await page.goto(base+'/widget.html');await page.getByRole('button',{name:'打开任务：高数 · 极限与连续基础练习',exact:true}).waitFor();
 await page.evaluate(()=>window.__setEstimated(true));assert.match(await page.locator('#exam-label').innerText(),/预计/);assert.match(await page.locator('#exam-date').innerText(),/预计/);
 await page.evaluate(()=>window.__setEstimated(false));assert.doesNotMatch(await page.locator('#exam-date').innerText(),/预计/);
 assert.equal(await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
 await page.getByRole('button',{name:'浮窗外观',exact:true}).click();
 await page.getByLabel('背景不透明度',{exact:false}).evaluate(el=>{el.value='17';el.dispatchEvent(new Event('input',{bubbles:true}));});
 assert.equal(await page.locator('body').evaluate(el=>el.style.getPropertyValue('--background-alpha')),'0.17');
 assert.equal(await page.evaluate(()=>window.__widget.calls.filter(c=>c.type==='appearance').length),0,'slider preview does not write preferences on every movement');
 await page.getByLabel('背景不透明度',{exact:false}).dispatchEvent('change');await page.reload();await page.waitForFunction(()=>document.body.style.getPropertyValue('--background-alpha')==='0.17');
 await page.getByRole('button',{name:'浮窗外观',exact:true}).click();await page.getByLabel('文字颜色',{exact:true}).selectOption('light');await page.getByRole('button',{name:'全透明',exact:true}).click();
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('#widget')).backgroundColor==='rgba(32, 39, 45, 0)');
 assert.equal(await page.locator('#widget').evaluate(el=>getComputedStyle(el).opacity),'1');assert.equal(await page.locator('#exam-days').evaluate(el=>getComputedStyle(el).opacity),'1');
 await page.evaluate(()=>window.__widget.failSave=true);await page.getByRole('button',{name:'轻透',exact:true}).click();await page.getByRole('status').getByText('模拟外观保存失败').waitFor();assert.equal(await page.locator('#background-opacity').inputValue(),'0','failed save rolls slider and surface back');
 await page.keyboard.press('Escape');assert(await page.locator('#appearance-panel').isHidden());
 await page.getByRole('button',{name:'打开任务：高数 · 极限与连续基础练习',exact:true}).click();assert.equal(await page.evaluate(()=>window.__widget.calls.at(-1).id),1);
 assert.equal(await page.locator('#progress-track').getAttribute('aria-valuenow'),'40');assert(await page.locator('#tasks').innerText().then(t=>t.includes('<script>不执行的任务标题</script>')));
 assert.equal(await page.locator('#tasks script').count(),0);assert(await page.locator('body').evaluate(el=>el.scrollWidth<=el.clientWidth));assert.deepEqual(errors,[]);
 await page.evaluate(()=>{localStorage.removeItem('widget-prefs');});await page.setViewportSize({width:1172,height:610});await page.goto(base+'/scene');await page.waitForFunction(()=>[...document.querySelectorAll('iframe')].every(frame=>frame.contentDocument.querySelector('#exam-days')?.textContent==='54'));
 await page.screenshot({path:path.join(shots,'desktop-preview.png')});await context.close();
 console.log('PASS widget UI: transparent surface, opaque text, live opacity/reload, text tone, honest save rollback, safe tasks, progress and visual preview');
}finally{await browser?.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);process.exitCode=1;});
