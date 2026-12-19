'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist'),shots=path.resolve(__dirname,'../test-results/notes');
const legacy='## 链表边界\n\n先**检查空指针**，再遍历。保留 a_b、x**2 和 a * b。\n\n1. 判断 head 是否为空\n2. 检查 next\n\n| 情况 | 处理 |\n| --- | --- |\n| 空表 | 直接返回 |\n\n```cpp\nif (head == nullptr) return; // **literal**\n```';
const answer='✅ ## 核心结论\n\n先**判空**，再遍历。保留 x**2 和 a_b。\n\n### 解题思路\n\n1. 检查边界条件\n2. 验证空链表和单节点\n\n<script>window.__formatXss=true</script>\n\n```html\n<img src=x onerror="window.__formatXss=true">\n```';
const server=http.createServer((req,res)=>{const target=path.resolve(root,'.'+(new URL(req.url,'http://localhost').pathname==='/'?'/index.html':new URL(req.url,'http://localhost').pathname));if(!target.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'})[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));}catch{res.writeHead(404);res.end();}});
(async()=>{let browser;try{
 fs.mkdirSync(shots,{recursive:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));browser=await chromium.launch({headless:true,args:['--no-sandbox'],executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
 for(const mobile of [false,true])for(const theme of ['light','dark']){
  const context=await browser.newContext({viewport:mobile?{width:360,height:800}:{width:1360,height:900},isMobile:mobile,hasTouch:mobile,timezoneId:'Asia/Shanghai'});
  await context.addInitScript({content:`(${require('./ui-fixture.cjs').toString()})();
    const load=window.studyflowDesktop.loadData;window.studyflowDesktop.loadData=async()=>{const r=await load();r.data.page='ai';r.data.settings.onboardingVersion=2;r.data.theme=${JSON.stringify(theme)};r.data.notes.find(n=>n.id===100).content=${JSON.stringify(legacy)};return r;};
    ${mobile?"window.studyflowDesktop.platform='mobile';":''}
    window.__ui.freeConfigured=true;window.studyflowDesktop.askAI=async input=>{window.__ui.aiInput=input;return {ok:true,answer:${JSON.stringify(answer)}};};`});
  const page=await context.newPage(),errors=[];page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const nav=async name=>{if(mobile){const tabs=page.getByRole('navigation',{name:'手机学习导航'});if(name==='错题与笔记'){await tabs.getByRole('button',{name:'学习',exact:true}).click();await page.locator('.learning-hub').getByRole('button',{name:'错题与笔记',exact:true}).click();}else await tabs.getByRole('button',{name:'小砚',exact:true}).click();}else await page.locator('.desktop-nav').getByRole('button',{name,exact:true}).click();};
  const fits=async locator=>assert(await locator.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'document fits container');
  if(mobile)await nav('小砚');await page.getByRole('heading',{name:'小砚',exact:true}).waitFor();await page.getByLabel('学习问题').fill('如何检查链表边界');await page.getByRole('button',{name:/^发送/}).click();
  const doc=page.locator('.ai-answer-document');await doc.getByRole('heading',{name:'核心结论',exact:true}).waitFor();assert.equal(await doc.locator('strong').innerText(),'判空');
  const visible=await doc.innerText();assert(!visible.includes('##'));assert(!visible.includes('**判空**'));assert(!visible.includes('✅'));assert(visible.includes('x**2'));assert(visible.includes('a_b'));
  assert.equal(await page.evaluate(()=>window.__ui.aiInput.answerTemplate),'auto');assert.equal(await page.evaluate(()=>window.__ui.aiInput.purpose),'assistant');
  assert.equal(await doc.locator('script,img').count(),0,'model HTML stays text');assert.equal(await page.evaluate(()=>window.__formatXss),undefined);await fits(doc);await fits(page.locator('.content-container'));
  await doc.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(shots,`${mobile?'mobile':'desktop'}-${theme}-answer.png`)});
  await page.getByRole('button',{name:'保存为笔记',exact:true}).click();let editor=page.getByRole('dialog',{name:'新建学习记录'});
  const savedText=await editor.getByLabel('正文',{exact:true}).inputValue();assert(savedText.includes('核心结论：'));assert(!savedText.includes('**判空**'));assert(!savedText.includes('✅'));
  await editor.getByRole('button',{name:'预览',exact:true}).click();await editor.locator('.note-document-preview').getByRole('heading',{name:'核心结论',exact:true}).waitFor();await fits(editor);
  await editor.getByRole('button',{name:'保存记录',exact:true}).click();await page.waitForFunction(()=>window.__ui.get().notes.some(n=>n.title==='如何检查链表边界'));
  await nav('错题与笔记');await page.getByRole('button',{name:'如何检查链表边界',exact:true}).click();let reader=page.getByRole('dialog',{name:'如何检查链表边界'});
  await reader.getByRole('heading',{name:'核心结论',exact:true}).waitFor();assert.equal(await reader.locator('.reader-tags').innerText(),'学习助手');await page.getByRole('button',{name:'关闭记录',exact:true}).click();
  await page.getByRole('button',{name:'空链表判定',exact:true}).click();reader=page.getByRole('dialog',{name:'空链表判定'});await reader.getByRole('heading',{name:'链表边界',exact:true}).waitFor();assert.equal(await reader.locator('table').count(),1);assert.equal(await reader.locator('pre').count(),1);await fits(reader);await fits(reader.locator('.study-document'));
  assert.equal(await page.evaluate(()=>window.__ui.get().notes.find(n=>n.id===100).content),legacy,'old note content is never rewritten');
  await page.screenshot({path:path.join(shots,`${mobile?'mobile':'desktop'}-${theme}-reader.png`)});
  await reader.getByRole('button',{name:'编辑记录',exact:true}).click();editor=page.getByRole('dialog',{name:'编辑学习记录'});
  await editor.getByLabel('笔记模板').selectOption('reflection');await editor.getByLabel('正文',{exact:true}).evaluate(el=>{el.focus();el.setSelectionRange(el.value.length,el.value.length);});await editor.getByRole('button',{name:'插入模板',exact:true}).click();
  const combined=await editor.getByLabel('正文',{exact:true}).inputValue();assert(combined.startsWith(legacy));assert(combined.includes('今日完成：'));
  await editor.getByRole('button',{name:'预览',exact:true}).click();await editor.getByRole('heading',{name:'今日完成',exact:true}).waitFor();await fits(editor);await editor.locator('.note-document-preview').evaluate(el=>el.scrollIntoView());await page.screenshot({path:path.join(shots,`${mobile?'mobile':'desktop'}-${theme}-preview.png`)});
  await editor.getByRole('button',{name:'取消',exact:true}).click();assert.equal(await page.evaluate(()=>window.__ui.get().notes.find(n=>n.id===100).content),legacy,'cancel leaves original note unchanged');
  await page.getByRole('button',{name:'空链表判定',exact:true}).click();await page.getByRole('button',{name:'编辑记录',exact:true}).click();editor=page.getByRole('dialog',{name:'编辑学习记录'});
  await editor.getByLabel('正文',{exact:true}).fill('字'.repeat(50000));await editor.getByRole('button',{name:'插入模板',exact:true}).click();await editor.getByRole('alert').filter({hasText:'50000'}).waitFor();assert.equal((await editor.getByLabel('正文',{exact:true}).inputValue()).length,50000);await editor.getByRole('button',{name:'取消',exact:true}).click();
  await page.reload();await nav('错题与笔记');await page.getByRole('button',{name:'如何检查链表边界',exact:true}).click();reader=page.getByRole('dialog',{name:'如何检查链表边界'});await reader.getByRole('heading',{name:'核心结论',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ui.get().notes.find(n=>n.title==='如何检查链表边界').content),savedText,'AI formatting survives restart');assert.equal(await reader.locator('script,img').count(),0);assert.deepEqual(errors,[]);await context.close();
 }
 console.log('PASS document UI: desktop/mobile and both themes, clean formatted rendering, HTML inertness, editable preview, safe template insertion, 50k guard, legacy preservation and AI note restart');
}finally{await browser?.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);process.exitCode=1;});
