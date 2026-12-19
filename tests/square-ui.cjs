'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');
const {normalizeSquareCommand}=require('../electron/square-contract.cjs');
const root=path.resolve(__dirname,'../dist'),shots=path.resolve(__dirname,'../test-results/square');
(async()=>{
 const {PGlite}=await import('@electric-sql/pglite');const db=new PGlite();let browser,server,queue=Promise.resolve();
 try{
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth; CREATE TABLE auth.users(id varchar(64) PRIMARY KEY);INSERT INTO auth.users VALUES ('user123'),('peer123');
   CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE AS $$SELECT 'user123'::text$$;
   CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$SELECT 'authenticated'::text$$;`);
  await db.exec(fs.readFileSync(path.resolve(__dirname,'../cloud/studyflow_square.sql'),'utf8'));
  await db.query("INSERT INTO public.studyflow_square_posts(user_id,request_id,kind,body,nickname,metrics) VALUES ('peer123','10000000-0000-4000-8000-000000000001','progress',$1,'同行同学','{\"minutes\":45}')",['今天复习了线性代数，重新整理了容易混淆的概念。']);
  server=http.createServer(async(req,res)=>{
   if(req.url==='/__square'&&req.method==='POST'){
    try{let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>200000)throw Error('too large');}const packet=JSON.parse(raw);
     if(packet.expectedUserId!=='user123')throw Error('account changed');
     const task=queue.then(async()=>{const input=normalizeSquareCommand(packet.action,packet.input);return (await db.query('SELECT public.studyflow_square($1,$2::jsonb) AS result',[packet.action,JSON.stringify(input)])).rows[0].result;});queue=task.catch(()=>{});
     const value=await task;res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value));
    }catch(error){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:false,error:error.message}));}return;
   }
   const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname),target=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
   if(!target.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
   try{const body=fs.readFileSync(target);res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml'})[path.extname(target)]||'application/octet-stream');res.end(body);}catch{res.writeHead(404);res.end();}
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));fs.mkdirSync(shots,{recursive:true});browser=await chromium.launch({headless:true,args:['--no-sandbox'],executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
  const context=await browser.newContext({viewport:{width:1360,height:900},timezoneId:'Asia/Shanghai'});
  await context.addInitScript({content:`(${require('./ui-fixture.cjs').toString()})();const snapshot=window.__ui.get();snapshot.settings.onboardingDismissed=true;window.studyflowDesktop.saveData(snapshot);window.studyflowDesktop.square=async packet=>{if(window.__squareOffline)throw Error('模拟离线');const result=await (await fetch('/__square',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(packet)})).json();if(window.__loseSquareResponse&&packet.action==='publish'){window.__loseSquareResponse=false;throw Error('发布响应暂时丢失，请重试');}return result;};`});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.locator('.desktop-nav').getByRole('button',{name:'学习广场',exact:true}).click();await page.getByRole('heading',{name:'学习广场',exact:true}).waitFor();
  const peer=page.getByRole('article',{name:'同行同学的学习动态'});await peer.waitFor();
  await page.getByRole('button',{name:'分享进度',exact:true}).click();let dialog=page.getByRole('dialog',{name:'分享学习进度'});await dialog.waitFor();
  for(const option of await dialog.getByRole('checkbox').all())assert.equal(await option.isChecked(),false,'public data sharing starts disabled');
  await dialog.getByLabel('分享内容',{exact:true}).fill('完成了今天的复习，保留这次进步。');await dialog.getByLabel(/今日专注/).check();
  await dialog.getByLabel('分享内容',{exact:true}).evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',isComposing:true,bubbles:true})));assert(await dialog.isVisible(),'IME cancellation must retain the post draft');
  await page.keyboard.press('Control+k');assert.equal(await page.getByRole('dialog',{name:'搜索与快捷操作'}).count(),0,'search must not open behind the publishing modal');
  assert(!(await dialog.getByLabel('发布预览').innerText()).includes('fixture@example.org'));
  await page.evaluate(()=>window.__loseSquareResponse=true);await dialog.getByRole('button',{name:'确认发布',exact:true}).click();await dialog.getByRole('alert').waitFor();assert.equal(await dialog.getByLabel('分享内容',{exact:true}).inputValue(),'完成了今天的复习，保留这次进步。');
  await dialog.getByRole('button',{name:'确认发布',exact:true}).click();await dialog.waitFor({state:'hidden'});await page.getByText('完成了今天的复习，保留这次进步。',{exact:true}).waitFor();
  assert.equal((await db.query("SELECT count(*)::int n FROM public.studyflow_square_posts WHERE user_id='user123' AND kind='progress'")).rows[0].n,1);
  await page.getByRole('button',{name:'记录今日打卡',exact:true}).click();dialog=page.getByRole('dialog',{name:'公开今日打卡'});await dialog.getByRole('button',{name:'确认公开打卡',exact:true}).click();await page.getByRole('button',{name:'今日已公开打卡',exact:true}).waitFor();assert(await page.getByRole('button',{name:'今日已公开打卡',exact:true}).isDisabled());
  await peer.getByRole('button',{name:/^鼓励/}).click();await peer.getByRole('button',{name:/^已鼓励/}).waitFor();
  await peer.getByRole('button',{name:/^评论/}).click();await peer.getByLabel('写评论',{exact:true}).fill('<img src=x onerror="window.__xss=1">一起加油');await peer.getByRole('button',{name:'发布评论',exact:true}).click();await peer.getByText('<img src=x onerror="window.__xss=1">一起加油',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.__xss),undefined);
  await peer.getByRole('button',{name:'删除',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'确认删除',exact:true}).click();await peer.getByText('<img src=x onerror="window.__xss=1">一起加油',{exact:true}).waitFor({state:'hidden'});
  await peer.getByLabel('动态操作').click();await peer.getByRole('button',{name:'屏蔽这位同学',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'确认屏蔽',exact:true}).click();await peer.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'管理屏蔽名单',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'解除屏蔽',exact:true}).click();await page.getByRole('button',{name:'关闭广场弹窗',exact:true}).click();await peer.waitFor();
  for(const dark of [false,true]){
   await page.setViewportSize({width:1360,height:900});
   if(dark){await page.getByRole('button',{name:'个人菜单',exact:true}).click();await page.getByRole('button',{name:'外观与主题',exact:true}).click();await page.locator('.theme-control').click();await page.locator('.desktop-nav').getByRole('button',{name:'学习广场',exact:true}).click();await peer.waitFor();}
   for(const width of [1360,880,390,360,667]){
    const mobile=width<768;await page.setViewportSize({width,height:width===667?375:900});
    assert(await page.locator('.content-container').evaluate(el=>el.scrollWidth<=el.clientWidth+1),`feed no clipping ${dark}-${width}`);
    await page.screenshot({path:path.join(shots,`${dark?'dark':'light'}-${width}-feed.png`)});
    await page.getByRole('button',{name:'分享进度',exact:true}).click();dialog=page.getByRole('dialog');await dialog.getByLabel('分享内容',{exact:true}).fill('页面预览，尚未发布。');
    assert.equal(await page.locator('.square-modal').evaluate(el=>el.classList.contains('square-dark')),dark,'dialog follows the real saved theme');
    assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),`dialog no clipping ${dark}-${width}`);await page.screenshot({path:path.join(shots,`${dark?'dark':'light'}-${width}-composer.png`)});
    if(mobile)await page.evaluate(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})));else await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    if(mobile){assert(await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'学习',exact:true}).isVisible());assert(await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'小砚',exact:true}).isVisible());}
   }
  }
  await page.setViewportSize({width:390,height:900});
  await page.getByRole('navigation',{name:'手机学习导航'}).getByRole('button',{name:'学习',exact:true}).click();
  await page.getByRole('button',{name:'学习广场',exact:true}).click();
  await peer.waitFor();
  await page.setViewportSize({width:1360,height:900});await peer.getByLabel('动态操作').click();await peer.getByRole('button',{name:'举报内容',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'提交举报',exact:true}).click();await peer.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'我的发布',exact:true}).click();assert.equal(await page.getByRole('article',{name:'同行同学的学习动态'}).count(),0);
  await page.getByRole('button',{name:'分享进度',exact:true}).click();await page.getByLabel('分享内容',{exact:true}).fill('切换页面时取消的草稿');
  await page.keyboard.press('Escape');assert.equal(await page.getByRole('dialog').count(),0);
  assert.deepEqual(errors,[]);console.log('PASS square UI + PostgreSQL: publish preview, opt-in summary, lost-response retry without duplicates, daily check-in, encouragement, safe plain-text comments, delete, block/unblock, reports, shared desktop/mobile layouts and both themes');
 }finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await db.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
