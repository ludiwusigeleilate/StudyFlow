'use strict';
(()=>{
 const bridge=window.studyflowWidget;let state=null;
 const el=id=>document.getElementById(id);
 async function action(type,id){if(!bridge)return;const result=await bridge.action({type,id,workspaceId:state?.workspaceId});el('error').textContent=result?.ok?'':result?.error||'操作失败';}
 function render(s){
  state=s;document.body.classList.toggle('dark',s.theme==='dark');document.body.classList.toggle('collapsed',s.collapsed);el('pin').classList.toggle('active',s.pinned);el('pin').setAttribute('aria-pressed',String(s.pinned));el('collapse').textContent=s.collapsed?'+':'−';el('collapse').setAttribute('aria-label',s.collapsed?'展开浮窗':'折叠浮窗');
  el('exam-label').textContent=s.days===null?'设置考研日期':s.days===0?'今天考研':s.days<0?'考研已结束':'距离考研还有';el('exam-days').textContent=s.days===null?'—':s.days===0?'今天':Math.abs(s.days)+'天';el('exam-date').textContent=s.examDate||'点击选择你的考试日期';el('progress').textContent=s.completed+' / '+s.todayTotal+' 已完成';el('day').textContent=s.day;
  el('tasks').replaceChildren();
  for(const task of s.tasks){const button=document.createElement('button');button.className='task';const title=document.createElement('strong'),meta=document.createElement('small');title.textContent=task.title;meta.textContent=task.subject+' · '+task.minutes+' 分钟'+(task.due<s.day?' · 逾期':'');button.append(title,meta);button.addEventListener('click',()=>action('task',task.id));el('tasks').append(button);}
  if(!s.tasks.length){const p=document.createElement('p');p.className='empty';p.textContent='今日任务已完成';el('tasks').append(p);}
  el('more').textContent=s.pendingTotal>s.tasks.length?'另有 '+(s.pendingTotal-s.tasks.length)+' 项，打开工作台查看':'';
 }
 for(const name of ['pin','collapse','close','open'])el(name).addEventListener('click',()=>action(name));el('exam').addEventListener('click',()=>action('settings'));
 if(bridge){bridge.onUpdate(render);bridge.load().then(result=>{if(result?.ok)render(result.summary);});}else{el('error').textContent='浮窗仅在 StudyFlow 桌面版可用';}
})();
