'use strict';
function localDay(now=new Date()){return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;}
function examDays(date,today){if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;const time=Date.parse(date+'T00:00:00Z');return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===date?Math.round((time-Date.parse(today+'T00:00:00Z'))/86400000):null;}
function widgetSummary(state,workspaceId,now=new Date()){
 const day=localDay(now),tasks=Array.isArray(state?.tasks)?state.tasks:[];
 const today=tasks.filter(t=>t.due===day),pending=tasks.filter(t=>!t.done&&t.due<=day).sort((a,b)=>(a.due===day?0:1)-(b.due===day?0:1)||({'高':0,'中':1,'低':2}[a.priority]??1)-({'高':0,'中':1,'低':2}[b.priority]??1));
 const examEnabled=state?.settings?.examToolsEnabled===true;
 return {workspaceId,day,appearance:state?.settings?.appearance==='ghibli'?'ghibli':'journal',theme:state?.theme==='dark'?'dark':'light',examDate:examEnabled?state?.examDate||'':'',examDateEstimated:examEnabled&&state?.examDateEstimated===true,days:examEnabled?examDays(state?.examDate,day):null,completed:today.filter(t=>t.done).length,todayTotal:today.length,pendingTotal:pending.length,tasks:pending.slice(0,8).map(t=>({id:t.id,title:String(t.title||'').slice(0,120),subject:String(t.subject||'').slice(0,32),due:t.due,minutes:t.minutes,start:typeof t.start==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t.start)?t.start:''}))};
}
function clampBounds(bounds,areas){
 const width=360,height=440;
 const area=areas.find(a=>bounds&&bounds.x<a.x+a.width&&bounds.x+width>a.x&&bounds.y<a.y+a.height&&bounds.y+100>a.y)||areas[0]||{x:0,y:0,width:1280,height:800};
 return {x:Math.round(Math.max(area.x,Math.min(area.x+Math.max(0,area.width-width),Number.isFinite(bounds?.x)?bounds.x:area.x+area.width-width-24))),y:Math.round(Math.max(area.y,Math.min(area.y+Math.max(0,area.height-height),Number.isFinite(bounds?.y)?bounds.y:area.y+24))),width,height};
}
module.exports={widgetSummary,clampBounds};
