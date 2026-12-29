'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist');
const server=http.createServer((req,res)=>{const target=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/^\/$/,'/index.html'));if(!target.startsWith(root+path.sep)){res.writeHead(403).end();return;}try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'})[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));}catch{res.writeHead(404).end();}});
(async()=>{let browser;try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
 for(const width of [1440,390]){
  const context=await browser.newContext({viewport:{width,height:1000},isMobile:width<600,hasTouch:width<600});await context.addInitScript(require('./ui-fixture.cjs'));
  await context.addInitScript(()=>{const state=window.__ui.get();state.page='settings';state.notes=[{id:21,type:'note',title:'长难句的主干与修饰成分',chapter:'阅读理解',knowledgePoint:'定语从句',subject:'英语',content:'先圈出谓语，再定位从句的起止位置。',updated:'2026-12-22'},{id:22,type:'note',title:'二叉树的三种遍历',chapter:'树与二叉树',knowledgePoint:'中序遍历',subject:'408',content:'先访问左子树，再访问根节点，最后访问右子树。',updated:'2026-12-21'}];state.settings={...state.settings,examToolsEnabled:false,onboardingDismissed:true};window.studyflowDesktop.saveData(state);if(innerWidth<600)window.studyflowDesktop.platform='mobile';});
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));await page.goto(`http://127.0.0.1:${server.address().port}/`);if(width<600)await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'我的',exact:true}).click();
  const nav=page.getByRole('navigation',{name:width<600?'手机学习导航':'学习空间'});
  const go=name=>nav.getByRole('button',{name,exact:true}).click();
  if(width<600){
    await go('学习');
    await page.locator('.learning-hub').getByRole('button',{name:'错题与笔记'}).click();
  }else await go('错题与笔记');
  await page.evaluate(()=>{window.__ui.freeConfigured=true;window.studyflowDesktop.askAI=async input=>{
    window.__ui.noteImages=input.images.length;
    return {ok:true,answer:'{"title":"多项式求导漏掉线性项","subject":"数学","chapter":"导数与微分","knowledgePoint":"多项式求导"}\n题目原文\nf(x) = x² + 3x\n正确答案：2x + 3'};
  }});
  await page.getByRole('button',{name:'图片 / AI 整理'}).click();
  const editor=page.getByRole('dialog',{name:'新建学习记录'});
  const image=await page.evaluate(()=>{const c=document.createElement('canvas');const x=c.getContext('2d');x.font='18px Microsoft YaHei';x.fillText('求导  f(x) = x² + 3x',12,32);x.fillText('我的答案：2x',12,75);x.fillStyle='#b44d24';x.fillText('正确答案：2x + 3',12,116);return c.toDataURL().split(',')[1];});
  await editor.getByLabel('上传错题或笔记图片').setInputFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});
  await editor.getByRole('button',{name:'整理内容'}).click();
  await editor.getByRole('textbox',{name:'章节',exact:true}).waitFor();
  assert.equal(await editor.getByRole('textbox',{name:'章节',exact:true}).inputValue(),'导数与微分');
  assert.equal(await page.evaluate(()=>window.__ui.noteImages),1);
  await editor.getByRole('combobox',{name:'教材',exact:true}).fill('高等数学');
  await editor.getByRole('textbox',{name:'章节',exact:true}).fill('第二章 导数与微分');
  await editor.getByRole('button',{name:'保存到错题本'}).click();
  await page.waitForFunction(()=>window.__ui.get().notes.some(n=>n.chapter==='第二章 导数与微分'&&n.knowledgePoint==='多项式求导'&&n.attachments.length===1&&n.content.startsWith('题目原文')));
  await editor.getByRole('button',{name:'关闭',exact:true}).click();
  if(width<600)await page.locator('.shelf-toggle').click();
  for(const label of ['数学','高等数学','第二章 导数与微分','多项式求导'])await page.locator('.shelf').getByRole('button',{name:label,exact:true}).click();
  assert.equal(await page.locator('.knowledge-card').count(),1);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(width<600)await page.locator('.shelf-toggle').click();
  await page.getByRole('button',{name:'所有记录'}).click();
  await page.locator('.knowledge-card').nth(2).waitFor();
  await page.getByRole('button',{name:'多项式求导漏掉线性项',exact:true}).click();
  await page.evaluate(()=>{window.studyflowDesktop.askAI=async input=>({ok:true,answer:input.purpose==='note_practice'?JSON.stringify({question:'计算导数：4x² + 7x',solution:'8x + 7'}):''})});
  await page.locator('.practice-sheet summary').click();
  await page.getByText('生成同类题',{exact:true}).click();
  await page.getByText('计算导数：4x² + 7x',{exact:true}).waitFor();
  assert.equal(await page.getByText('8x + 7',{exact:true}).count(),0);
  await page.getByRole('button',{name:'查看解析'}).click();
  await page.getByText('8x + 7',{exact:true}).waitFor();
  await page.getByRole('button',{name:'关闭记录'}).click();
  if(process.env.NOTE_PREVIEW)await page.waitForTimeout(3200);
  if(process.env.NOTE_PREVIEW)await page.screenshot({path:'folio-'+width+'.png'});

  await page.evaluate(()=>{window.studyflowDesktop.askAI=async input=>({ok:true,answer:input.question.includes('学习笔记')?'{"title":"极限的定义","subject":"数学","chapter":"第一章 函数与极限","knowledgePoint":"数列极限"}\n核心概念\n数列极限的定义':'类型错误'});});
  await page.getByRole('button',{name:'图片 / AI 整理'}).click();
  await editor.getByLabel('整理类型').selectOption('note');
  await editor.getByLabel('粘贴题目或学习内容').fill('数列极限的定义');
  await editor.getByRole('button',{name:'整理内容'}).click();
  await editor.getByRole('button',{name:'保存到学习笔记'}).click();
  await page.waitForFunction(()=>window.__ui.get().notes.some(n=>n.type==='note'&&n.chapter==='第一章 函数与极限'&&n.knowledgePoint==='数列极限'));
  await editor.getByRole('button',{name:'关闭',exact:true}).click();
  await page.getByLabel('搜索学习记录').fill('第一章');
  assert.equal(await page.locator('.knowledge-card').count(),1);
  assert.deepEqual(errors,[]);await context.close();
 }
 console.log('PASS note library: picture, AI categories, correction and filters');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}})().catch(error=>{console.error(error);process.exitCode=1;});
