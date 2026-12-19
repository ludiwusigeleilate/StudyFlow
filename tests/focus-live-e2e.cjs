'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const net=require('node:net');
const os=require('node:os');
const path=require('node:path');
const {app,BrowserWindow}=require('electron');

const profile=fs.mkdtempSync(path.join(os.tmpdir(),'studyflow-focus-live-'));
const root=path.resolve(__dirname,'..');
let remotePort;
let browser;
let page;
let failed=false;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function freePort(){
  const server=net.createServer();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const port=server.address().port;
  await new Promise(resolve=>server.close(resolve));
  return port;
}

async function waitFor(predicate,label,timeout=15000){
  const until=Date.now()+timeout;
  while(Date.now()<until){
    const value=await predicate();
    if(value)return value;
    await sleep(100);
  }
  throw new Error(`等待超时：${label}`);
}

async function data(){
  const result=await page.evaluate(()=>window.studyflowDesktop.loadData());
  assert(result?.ok,`SQLite load failed: ${result?.error||'unknown error'}`);
  return result.data;
}

async function waitForData(predicate,label){
  return waitFor(async()=>{
    const snapshot=await data();
    return predicate(snapshot)?snapshot:null;
  },label);
}

async function createTask(title,minutes,{repeat='none',count=2,category='work'}={}){
  await page.keyboard.press('Control+n');
  const dialog=page.getByRole('dialog',{name:'创建任务'});
  await dialog.getByLabel('任务名称').fill(title);
  await dialog.getByLabel('任务类别').selectOption(category);
  await dialog.getByLabel('预计时长（分钟）').fill(String(minutes));
  if(repeat!=='none'){
    await dialog.getByLabel('重复方式').selectOption(repeat);
    await dialog.getByLabel(/生成次数/).fill(String(count));
  }
  await dialog.getByRole('button',{name:repeat==='none'?'创建任务':`创建 ${count} 项任务`,exact:true}).click();
  const snapshot=await waitForData(state=>state.tasks.filter(task=>task.title===title).length===(repeat==='none'?1:count),`task ${title} saved to SQLite`);
  return snapshot.tasks.filter(task=>task.title===title).sort((a,b)=>a.due.localeCompare(b.due));
}

async function focusTask(task,{mode='stopwatch',advanceMinutes}={}){
  const navigation=page.getByRole('navigation',{name:'学习空间'});
  await navigation.getByRole('button',{name:'专注计时',exact:true}).click();
  const selector=page.getByLabel('选择今天的任务');
  await selector.selectOption(String(task.id));
  if(mode==='task-countdown')await page.getByRole('button',{name:'任务时长',exact:true}).click();
  await page.evaluate(()=>{
    window.__liveFocusClock={wall:Date.now(),offset:0};
    Date.now=()=>window.__liveFocusClock.wall+window.__liveFocusClock.offset;
  });
  await page.getByRole('button',{name:'开始专注',exact:true}).click();
  await waitForData(state=>state.focusDraft?.status==='running',`focus started for ${task.title}`);
  if(mode==='task-countdown'){
    for(let elapsed=10;elapsed<=advanceMinutes*60;elapsed+=10){
      await page.evaluate(seconds=>{window.__liveFocusClock.offset=seconds*1000;},elapsed);
      await sleep(1000);
    }
    await waitForData(state=>state.tasks.find(item=>item.id===task.id)?.done===true&&state.focusDraft?.status==='idle',`${task.title} timer reaches zero and auto-finishes`);
  }else{
    await page.evaluate(minutes=>{
      window.__liveFocusClock.offset=minutes*60*1000;
      const pause=[...document.querySelectorAll('.focus-main-button')].find(button=>button.textContent.trim()==='暂停计时');
      if(!pause)throw Error('running focus pause control is missing');
      pause.click();
    },advanceMinutes);
    await waitForData(state=>state.focusDraft?.status==='paused',`${task.title} focus paused`);
  }
  await page.evaluate(()=>{delete window.__liveFocusClock;delete Date.now;});
  await page.reload();
  await page.locator('.content-container').waitFor();
  if(mode!=='task-countdown'){
    await waitForData(state=>state.focusDraft?.status==='paused',`${task.title} paused focus restored after reload`);
    await page.getByRole('button',{name:'结束并保存',exact:true}).click();
  }
  const saved=await waitForData(state=>state.focusDraft?.status==='idle'&&state.sessions.some(item=>item.taskId===task.id),`${task.title} session saved`);
  return saved;
}

async function run(){
  remotePort=await freePort();
  app.commandLine.appendSwitch('remote-debugging-port',String(remotePort));
  app.setPath('userData',profile);
  require(path.join(root,'electron','main.cjs'));
  await app.whenReady();
  await waitFor(()=>BrowserWindow.getAllWindows().find(window=>window.webContents.getURL().startsWith('file:')),'main app window',30000);
  const {chromium}=require('playwright');
  browser=await chromium.connectOverCDP(`http://127.0.0.1:${remotePort}`);
  page=browser.contexts().flatMap(context=>context.pages()).find(item=>item.url().startsWith('file:'));
  assert(page,'attached to the real Electron application window');
  page.setDefaultTimeout(10000);
  page.on('dialog',dialog=>{void dialog.accept();});
  await page.locator('.content-container').waitFor();
  await page.getByRole('navigation',{name:'学习空间'}).getByRole('button',{name:'今日总览',exact:true}).click();
  await page.getByRole('button',{name:'新建任务',exact:true}).waitFor();
  const initial=await data();
  assert.equal(initial.tasks.length,0,'isolated SQLite workspace starts empty');

  const repeated=await createTask('真实链路 · 每日任务',150,{repeat:'daily',count:2,category:'work'});
  assert.equal(repeated.length,2);
  assert.equal(repeated[0].category,'work');
  assert.equal(repeated[0].subject||'','');
  assert.notEqual(repeated[0].due,repeated[1].due,'daily instances use distinct dates');

  const afterForty=await focusTask(repeated[0],{advanceMinutes:40});
  let today=afterForty.tasks.find(task=>task.id===repeated[0].id);
  let tomorrow=afterForty.tasks.find(task=>task.id===repeated[1].id);
  assert.deepEqual([today.actual,today.remainingMinutes,today.done],[40,110,false],'40 actual minutes update only today instance');
  assert.deepEqual([tomorrow.actual,tomorrow.remainingMinutes??tomorrow.minutes-tomorrow.actual,tomorrow.done],[0,150,false],'tomorrow keeps its independent 150 minute allowance');
  const session=afterForty.sessions.find(item=>item.taskId===today.id);
  assert.equal(session.minutes,40);
  assert.equal(session.taskProgressMinutes,40);

  await page.getByRole('navigation',{name:'学习空间'}).getByRole('button',{name:'专注计时',exact:true}).click();
  const records=page.locator('.focus-records');
  await records.locator('summary').click();
  await page.getByRole('button',{name:`删除专注记录：${today.title}`,exact:true}).click();
  await waitForData(state=>!state.sessions.some(item=>item.id===session.id),'session deletion persisted');
  const rolledBack=await data();
  today=rolledBack.tasks.find(task=>task.id===today.id);
  assert.deepEqual([today.actual,today.remainingMinutes,today.done],[0,150,false],'deleting the real saved session restores remaining time');

  const dueToday=await createTask('真实链路 · 倒计时完成',5,{category:'life'});
  assert.equal(dueToday[0].category,'life');
  const completed=await focusTask(dueToday[0],{mode:'task-countdown',advanceMinutes:5});
  const exhausted=completed.tasks.find(task=>task.id===dueToday[0].id);
  assert.deepEqual([exhausted.actual,exhausted.remainingMinutes,exhausted.done,exhausted.status,exhausted.autoCompletedByFocus],[5,0,true,'done',true],'task-duration countdown auto-completes at zero');
  const completionSession=completed.sessions.find(item=>item.taskId===dueToday[0].id);
  assert.equal(completionSession.minutes,5);
  assert.equal(completionSession.taskProgressMinutes,5);

  console.log('PASS LIVE Electron + SQLite: work/life task creation, daily instance isolation, real IPC persistence, 40→110 minute deduction, session deletion rollback, and 5-minute task-countdown auto-completion');
}

run().catch(error=>{failed=true;console.error(error);}).finally(async()=>{
  try{browser?.disconnect();}catch{}
  try{
    const window=BrowserWindow.getAllWindows()[0];
    if(window&&!window.isDestroyed())await window.webContents.executeJavaScript('window.studyflowDesktop.quitReady()');
  }catch{}
  if(!app.isReady())app.quit();
  process.exitCode=failed?1:0;
  process.on('exit',()=>{try{fs.rmSync(profile,{recursive:true,force:true});}catch{}});
});
