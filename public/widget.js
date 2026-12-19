'use strict';
(()=>{
 const bridge=window.studyflowWidget;let state=null;
 const el=id=>document.getElementById(id);
 function previewOpacity(value){
  document.body.style.setProperty('--background-alpha',String(value/100));
  document.body.classList.toggle('transparent',value===0);
  el('opacity-value').value=value+'%';
 }
 async function action(type,fields={}){
  if(!bridge)return;
  try{const result=await bridge.action({type,...fields,workspaceId:state?.workspaceId});
   el('error').textContent=result?.ok?'':result?.error||'操作失败';
   if(!result?.ok&&state)render(state);
  }catch{el('error').textContent='操作未完成，请重新打开浮窗';if(state)render(state);}
 }
 function render(s){
  state=s;document.body.classList.toggle('dark',s.theme==='dark');document.body.classList.toggle('collapsed',!!s.collapsed);
  document.body.dataset.appearance=s.appearance==='ghibli'?'ghibli':'journal';document.body.dataset.textTone=s.textTone||'auto';
  previewOpacity(Number.isFinite(s.backgroundOpacity)?s.backgroundOpacity:78);el('background-opacity').value=String(s.backgroundOpacity??78);el('text-tone').value=s.textTone||'auto';
  el('appearance-panel').hidden=!s.appearanceOpen;el('appearance').setAttribute('aria-expanded',String(!!s.appearanceOpen));
  for(const button of document.querySelectorAll('[data-opacity]'))button.classList.toggle('active',Number(button.dataset.opacity)===s.backgroundOpacity);
  el('pin').classList.toggle('active',s.pinned);el('pin').setAttribute('aria-pressed',String(s.pinned));el('pin').title=s.pinned?'取消置顶':'置顶';
  el('collapse').firstElementChild.textContent=s.collapsed?'+':'−';el('collapse').title=s.collapsed?'展开':'折叠';el('collapse').setAttribute('aria-label',s.collapsed?'展开浮窗':'折叠浮窗');
  el('exam-label').textContent=s.days===null?'官方日期待公布':s.days===0?'今天考研':s.days<0?'考研已过去':'距离考研还有';el('exam-days').textContent=s.days===null?'—':s.days===0?'今天':String(Math.abs(s.days));el('exam-unit').textContent=s.days===null||s.days===0?'':'天';el('exam-date').textContent=(s.examDateEstimated?'预计 · ':'')+(s.examDate||'点击选择考研年份');if(s.examDateEstimated)el('exam-label').textContent=s.days===0?'预计考研日':s.days<0?'参考日期已过':'预计距离考研';
  el('progress').textContent=s.completed+' / '+s.todayTotal+' 已完成';const percent=s.todayTotal?Math.max(0,Math.min(100,Math.round(s.completed/s.todayTotal*100))):0;el('progress-fill').style.width=percent+'%';el('progress-track').setAttribute('aria-valuenow',String(percent));el('pending-count').textContent=s.pendingTotal?s.pendingTotal+' 项待处理':'轻松一点';
  const date=new Date(s.day+'T12:00:00');el('day').textContent=Number.isFinite(date.getTime())?(date.getMonth()+1)+'月'+date.getDate()+'日 · 周'+['日','一','二','三','四','五','六'][date.getDay()]:s.day;
  el('tasks').replaceChildren();
  for(const task of s.tasks){
   const button=document.createElement('button');button.className='task';button.setAttribute('aria-label','打开任务：'+task.title);
   const dot=document.createElement('span'),copy=document.createElement('span'),title=document.createElement('strong'),meta=document.createElement('small'),arrow=document.createElement('span');dot.className='task-marker';dot.setAttribute('aria-hidden','true');copy.className='task-copy';title.textContent=task.title;
   meta.textContent=[task.start,task.subject,task.minutes?task.minutes+' 分钟':''].filter(Boolean).join(' · ');
   if(task.due<s.day){const overdue=document.createElement('span');overdue.className='overdue';overdue.textContent=' · 逾期';meta.append(overdue);}
   arrow.className='task-arrow';arrow.textContent='›';arrow.setAttribute('aria-hidden','true');copy.append(title,meta);button.append(dot,copy,arrow);button.addEventListener('click',()=>action('task',{id:task.id}));el('tasks').append(button);
  }
  if(!s.tasks.length){const p=document.createElement('p');p.className='empty';p.textContent=s.todayTotal?'今日任务已完成，给自己一点休息。':'今天还没有安排任务，慢慢开始也很好。';el('tasks').append(p);}
  el('more').textContent=s.pendingTotal>s.tasks.length?'另有 '+(s.pendingTotal-s.tasks.length)+' 项，在工作台继续查看':'';
 }
 for(const name of ['pin','collapse','close','open'])el(name).addEventListener('click',()=>action(name));el('exam').addEventListener('click',()=>action('settings'));
 el('appearance').addEventListener('click',()=>action('appearance-panel',{open:!state?.appearanceOpen}));el('appearance-close').addEventListener('click',()=>action('appearance-panel',{open:false}));
 el('background-opacity').addEventListener('input',event=>previewOpacity(Number(event.target.value)));el('background-opacity').addEventListener('change',event=>action('appearance',{backgroundOpacity:Number(event.target.value)}));
 el('text-tone').addEventListener('change',event=>action('appearance',{textTone:event.target.value}));
 for(const button of document.querySelectorAll('[data-opacity]'))button.addEventListener('click',()=>action('appearance',{backgroundOpacity:Number(button.dataset.opacity)}));
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&state?.appearanceOpen)action('appearance-panel',{open:false});});
 document.addEventListener('pointerdown',event=>{if(state?.appearanceOpen&&!event.target.closest('#appearance-panel,#appearance'))action('appearance-panel',{open:false});});
 if(bridge){bridge.onUpdate(render);bridge.load().then(result=>{if(result?.ok)render(result.summary);}).catch(()=>{el('error').textContent='无法读取浮窗，请重新打开';});}else el('error').textContent='浮窗仅在 StudyFlow 桌面版可用';
})();
