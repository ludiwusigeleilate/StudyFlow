import {isTaskActive,taskScheduledDate,taskOccursOn} from '../lib/task-schedule.mjs';

export function widgetSummary(state,workspaceId,today){
 const examEnabled=state.settings?.examToolsEnabled===true;
 const current=[],past=[],upcoming=[];
 let pendingCount=0;
 for(const task of state.tasks){
  if(!isTaskActive(task))continue;
  const due=taskOccursOn(task,today)?today:taskScheduledDate(task);
  if(!due)continue;
  if(due<=today)pendingCount++;
  const bucket=due===today?current:due<today?past:upcoming;
  if(bucket.length<60)bucket.push({id:task.id,title:task.title,due});
  else if(bucket===upcoming){
   const last=bucket.reduce((i,t,j)=>t.due>bucket[i].due?j:i,0);
   if(due<bucket[last].due)bucket[last]={id:task.id,title:task.title,due};
  }
 }
 upcoming.sort((a,b)=>a.due.localeCompare(b.due));
 // Keep a few overdue entries visible, reserving space for offline date changes.
 const pendingTasks=[...current,...past.slice(0,4),...upcoming,...past.slice(4)].slice(0,60);
 return {workspaceId,today,examEnabled,examDate:examEnabled?state.examDate||'':'',examDateEstimated:examEnabled&&state.examDateEstimated===true,pendingCount,pendingTasks};
}

export async function requestHomeWidget(native){
 const fallback='返回手机桌面，长按空白处 → 小组件／桌面工具 → 研序（旧版名 StudyFlow）→ 学习任务。';
 try{
  const result=await native?.pinWidget();
  if(result?.requested)return {...result,ok:true,message:'已向系统请求添加。如果出现确认框，请在系统中确认；也可按下面的方法手动添加。',fallback};
  const message=result?.available===false?'系统没有识别到研序小组件。':
   result?.supported===false?'当前桌面不支持从应用内添加，请手动添加。':
   result?'桌面没有接受这次添加请求，请手动添加。':'当前环境只能从系统桌面手动添加。';
  return {...result,ok:false,message,fallback};
 }catch{return {ok:false,message:'系统未能发起添加请求，请手动添加。',fallback};}
}
