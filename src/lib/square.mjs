import {dayMinutes} from './metrics.mjs';
// Public sharing uses China Standard Time on every device, matching the server.
export function squareDay(now=new Date()){
 return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
export function squareMetrics(state,day=squareDay()){
 return {minutes:Math.min(1440,Math.floor(dayMinutes(state.sessions||[],day))),completed:Math.min(9999,(state.tasks||[]).filter(t=>t.due===day&&t.done).length)};
}
export function publicShare(state,{kind,body,nickname,shareAvatar=false,shareMinutes=false,shareCompleted=false,requestId},day=squareDay()){
 const summary=squareMetrics(state,day),metrics={};
 if(shareMinutes)metrics.minutes=summary.minutes;
 if(shareCompleted)metrics.completed=summary.completed;
 return {requestId,kind,body,nickname,avatar:shareAvatar?(state.profile?.avatar||''):'',metrics};
}
