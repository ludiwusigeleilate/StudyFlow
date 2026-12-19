import {dailyTaskRequest} from './agent-skills.mjs';
import {agentDate,agentMinutes,agentNumber,dateWord,durationWord,numberWord} from './agent-language.mjs';
import {assistantAvailability,assistantReview,buildAssistantContext,matchDatedMove} from './assistant-context.mjs';
import {localDay,shiftDay} from './planner.mjs';
import {isTaskActive,taskOccursOn,taskStatus} from './task-schedule.mjs';
import {computeTool} from './agent-compute.mjs';
import {remainingWork,suggestAdaptivePlan} from './learning.mjs';
import {previewAssistantActions} from './assistant-actions.mjs';

const quoted=/^(?:「([^」]+)」|“([^”]+)”|"([^"]+)")$/;
const periods={上午:'morning',下午:'afternoon',晚上:'evening'};
const moveRevisionPattern=new RegExp(
 `^(?:把)?(?:(?:只(?:移动?|挪动?|调整|改)?\\s*)?第(${numberWord})[项条个])?(?:[,， ]*(?:改到|改成|换到|放到|安排在)?\\s*(${dateWord})?\\s*(上午|下午|晚上)?)?[。！!]?$`
);
export function reviseLocalMove(input,move,today){
 if(!move)return null;
 const text=String(input||'').normalize('NFKC').trim()
  .replace(/今晚|明晚|后晚/g,word=>({今晚:'今天晚上',明晚:'明天晚上',后晚:'后天晚上'})[word]);
 const match=text.match(moveRevisionPattern);
 if(!match)return null;
 const [,ordinal,day,period]=match;
 if(!ordinal&&!day&&!period)return null;
 const ids=ordinal?[move.candidateIds[agentNumber(ordinal)-1]].filter(id=>id!==undefined):move.ids;
 if(!ids.length)return {error:ordinal?'当前候选没有这一项，请核对列表中的顺序。':'请先选择要调整的任务。'};
 const date=day?agentDate(day,today):move.date;
 if(!date||date<today)return {error:'请选择今天或之后的有效日期。'};
 let dateMap=move.dateMap?.map(item=>({...item}));
 if(dateMap&&day){
  if(ordinal)dateMap=dateMap.map(item=>ids.includes(item.id)?{...item,date}:item);
  else{const first=[...dateMap].sort((a,b)=>a.date.localeCompare(b.date))[0]?.date,delta=first?Math.round((Date.parse(`${date}T12:00:00Z`)-Date.parse(`${first}T12:00:00Z`))/86400000):0;dateMap=dateMap.map(item=>({...item,date:shiftDay(item.date,delta)}));}
 }
 return {...move,ids,date,...(dateMap?{dateMap}:{}),...(period?{period:periods[period],timeWindow:undefined}:{})};
}
const normalizeTitle=value=>value.normalize('NFKC').trim().replace(/\s+/g,' ');
const chineseDigits='零〇一二两三四五六七八九';
function datePartNumber(value){return /^\d+$/.test(value)?Number(value):agentNumber(value);}
function parseLocalMonthDay(value,year,inheritedMonth){
 const match=value.match(/^(?:(\d{4}|[零〇一二两三四五六七八九十百]+)年)?([\d零〇一二两三四五六七八九十]+)月([\d零〇一二两三四五六七八九十]+)(?:日|号)?$/);
 if(match){const y=match[1]?datePartNumber(match[1]):year,m=datePartNumber(match[2]),d=datePartNumber(match[3]);const date=`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;return canonicalLocalDate(date)?date:null;}
 const short=value.match(/^([\d零〇一二两三四五六七八九十]+)(?:日|号)$/);
 if(!short||!inheritedMonth)return null;const d=datePartNumber(short[1]),m=datePartNumber(inheritedMonth),date=`${year}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;return canonicalLocalDate(date)?date:null;
}
function canonicalLocalDate(value){const date=new Date(`${value}T00:00:00Z`);return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;}
function localDateRangeMove(state,text,now){
 const year=Number(localDay(now).slice(0,4)),month='[\\d零〇一二两三四五六七八九十]+',day='[\\d零〇一二两三四五六七八九十]+(?:日|号)?';
 const normalized=text.replace(/(\d{4})\.(\d{1,2})\.(\d{1,2})/g,'$1年$2月$3').replace(/(?<![\d.])(\d{1,2})\.(\d{1,2})(?![\d.])/g,'$1月$2');
 const first=`((?:\\d{4}|[零〇一二两三四五六七八九十百]+)年)?(${month})月(${day})`,second=`(?:(${month})月)?(${day})`,range=`^(?:把|将)?\\s*${first}\\s*(?:到|至)\\s*${second}\\s*(?:的)?[,，、 ]*(?:未完成的|没完成的|没做完的)?(?:学习)?任务`;
 const target=`((?:\\d{4}|[零〇一二两三四五六七八九十百]+)年)?(${month})月(${day})`;
 const explicit=new RegExp(`${range}[,，、 ]*(?:改到|移到|挪到|顺延到|推迟到|延到|安排到|放到)\\s*${target}(?:\\s*(?:之后|以后|起|开始))?[。！! ]*$`);
 const flexible=new RegExp(`${range}[,，、 ]*(?:(?:改到|移到|挪到|顺延到|推迟到|延到|安排到|放到)\\s*)?(?:最近(?:的)?(?:空闲|空档|可用时间)|(?:有空|空闲|空档|可用)(?:的时候|时段|时间)?)(?:里面|中)?[。！! ]*$`);
 let match=normalized.match(explicit),targetParts;
 if(match)targetParts=match.slice(6,9);else match=normalized.match(flexible);
 if(!match)return null;
 const [,sourceYear,sourceMonth,sourceStartDay,sourceEndMonth,sourceEndDay]=match;
 const start=parseLocalMonthDay(`${sourceYear||''}${sourceMonth}月${sourceStartDay}`,year,sourceMonth);
 const end=sourceEndMonth?parseLocalMonthDay(`${sourceEndMonth}月${sourceEndDay}`,year,sourceEndMonth):parseLocalMonthDay(sourceEndDay,year,sourceMonth);
 const explicitTarget=targetParts?parseLocalMonthDay(`${targetParts[0]||''}${targetParts[1]}月${targetParts[2]}`,year,targetParts[1]):null;
 if(!start||!end||start>end||targetParts&&!explicitTarget)return {kind:'error',message:'请核对原日期范围和目标起始日期。'};
 const today=localDay(now),firstTarget=explicitTarget|| (end<today?today:shiftDay(end,1));
 if(firstTarget<today)return {kind:'error',message:'目标日期已过去，请选择今天或之后的日期。'};
 const days=[];for(let date=start;date<=end&&days.length<=365;date=shiftDay(date,1))days.push(date);
 if(!days.length||days.length>365)return {kind:'error',message:'一次最多处理连续一年的日期范围，请缩小范围。'};
 const byId=new Map();
 for(const date of days)for(const task of state.tasks.filter(item=>taskOccursOn(item,date)&&isTaskActive(item)))if(!byId.has(task.id))byId.set(task.id,{task,sourceDate:date});
 const records=[...byId.values()].sort((a,b)=>a.sourceDate.localeCompare(b.sourceDate)||a.task.id-b.task.id);
 if(!records.length)return {kind:'error',message:`${start} 至 ${end} 没有可改期的待办任务。`};
 if(records.length>365)return {kind:'error',message:`找到 ${records.length} 项待办，超过单次预览容量；请缩小日期范围。`};
 const groups=[];for(const item of records){const group=groups.at(-1);if(!group||group[0].sourceDate!==item.sourceDate)groups.push([item]);else group.push(item);}
 const dateMap=[];let cursor=firstTarget;
 for(const group of groups){for(const {task} of group){
  if(task.locked||task.actual>0||task.checklist?.some(item=>item.done)||(state.sessions||[]).some(session=>session.taskId===task.id)||(state.focusDraft?.taskId===task.id&&state.focusDraft.status!=='idle'))return {kind:'error',message:`「${task.title}」已有学习记录或正在专注，不能直接移动；请先保留记录并单独安排剩余学习。`};
  const deadline=[task.deadline,state.settings?.examToolsEnabled?state.examDate:'',state.goals?.find(goal=>goal.id===task.goalId)?.deadline].filter(Boolean).sort()[0];
  let placed=false;
  for(let offset=0;offset<366;offset++){
   const date=shiftDay(cursor,offset);if(deadline&&date>deadline)break;
   const candidateMap=[...dateMap,{id:task.id,date}];
   try{previewAssistantActions(state,{reply:'排入最近空闲时间',actions:[{type:'move_tasks',ids:candidateMap.map(item=>item.id),dateMap:candidateMap}]},now);dateMap.push({id:task.id,date});cursor=date;placed=true;break;}catch{}
  }
  if(!placed)return {kind:'error',message:`「${task.title}」在可用课表、已有安排和截止日期内找不到空档。你可以放宽日期范围、调整任务时长，或告诉我更偏好的时段。`};
 }cursor=shiftDay(cursor,1);}
 return {kind:'move',move:{ids:dateMap.map(item=>item.id),candidateIds:dateMap.map(item=>item.id),dateMap,sourceRange:{start,end},date:firstTarget,original:text}};
}
const unquote=value=>{const clean=value.trim(),match=clean.match(quoted);return (match?.slice(1).find(Boolean)||clean).trim();};
const statusLabels={done:'已完成',paused:'暂停',skipped:'跳过',pending:'待完成'};
const statusWords={完成:'done',已完成:'done',暂停:'paused',跳过:'skipped',恢复:'pending',待完成:'pending',未完成:'pending'};
const polite='(?:(?:请)?帮我|请)?\\s*';
const target='((?:「[^」\\n]+」|“[^”\\n]+”|"[^"\\n]+"|[^「」“”",，;；。!?？\\n]){1,100}?)';
const datedTarget=new RegExp(`^(${dateWord})\\s*的\\s*(.+)$`);
function findTask(state,value,today){
 const raw=value.trim();
 const find=(title,date)=>{
  const wanted=normalizeTitle(unquote(title)),eligible=state.tasks.filter(task=>!date||taskOccursOn(task,date));
  const exact=eligible.filter(task=>normalizeTitle(task.title)===wanted);
  return exact.length?exact:eligible.filter(task=>normalizeTitle(task.title).includes(wanted)||wanted.includes(normalizeTitle(task.title)));
 };
 let matches=find(raw),source;
 const selector=raw.replace(/^任务[:：]?\s*/,'');
 const dated=!matches.length&&selector.match(datedTarget);
 if(dated){
  source=agentDate(dated[1],today);
  if(!source)return {kind:'error',message:'原任务日期无效，请核对日期。'};
  matches=find(dated[2],source);
 }else if(!matches.length&&selector!==raw){
  matches=find(selector);
 }
 if(matches.length>1)return {kind:'error',message:`找到 ${matches.length} 个同名任务。可以在名称前加上原日期，例如「明天的${matches[0].title}」；同一天也有同名任务时，请到计划页选择。`};
 if(matches.length===1)return {task:matches[0],source};
 return dated||quoted.test(selector)?{kind:'error',message:'没有找到符合名称和日期的任务，请核对后再试。'}:null;
}
function taskAction(state,title,today,name,args,description){
 const result=findTask(state,title,today);
 return result?.task?{kind:'tool',name,args:{taskId:result.task.id,...args},content:`${result.task.title} · ${description}`}:result;
}

export function localAgentAction(state,input,{route,readContext=true,hasImages=false,now=new Date()}={}){
 if(hasImages)return null;
 const original=String(input||'').normalize('NFKC').trim();
 const text=original.replace(/^\/(?:任务|task|偏好|preference|改期|reschedule|专注|focus|检查|check)\s+/i,'')
  .replace(/^(?:麻烦你?|能不能|可不可以|我想(?:要)?|请问|帮忙)?\s*(?:请)?(?:帮我|替我)?\s*/,'')
  .replace(/(?:挪到|顺延到|延到|推到|改期至|延后至)/g,'移到')
  .replace(/\s*[。！!]+$/,'');
 if(!text||/^(?:请(?:帮我)?|帮我)?\s*(?:如果|假设|举例|请问|怎么|如何|为什么|不要|别|先别|能不能不)/.test(text))return null;
 const today=localDay(now);
 const repeatGroup=text.match(new RegExp(`连续\\s*(${numberWord})\\s*天(?:的|[，, ]*)\\s*(${numberWord})\\s*(?:项|个)(?:长期|每日|重复|学习)*任务(?:\\s*[:：]\\s*(.+))?$`));
 if(repeatGroup){
  const [,days,items,details]=repeatGroup;
  const count=agentNumber(days),size=agentNumber(items);
  if(!Number.isInteger(count)||count<2||!Number.isInteger(size)||size<2||size>10||count*size>365){
   return {kind:'error',message:'请指定 2–10 个系列，每个至少重复两天，合计最多 365 项。'};
  }
  const start=text.match(new RegExp(`(${dateWord})\\s*(?:起|开始)`))?.[1];
  const due=start?agentDate(start,today):today;
  if(!due||due<today)return {kind:'error',message:'重复任务的开始日期需为今天或之后。'};
  const rows=details?.split(/[、，,；;]/).map(item=>{
   const match=item.trim().match(new RegExp(`^(.+?)\\s*(${durationWord})$`));
   return {title:match?.[1].trim()||item.trim(),minutes:match?agentMinutes(match[2]):null};
  })||[];
  if(rows.length>size)return {kind:'error',message:`你列出了 ${rows.length} 项任务，但要求创建 ${size} 个系列，请核对数量。`};
  return {kind:'repeat-group',due,count,rows:Array.from({length:size},(_,index)=>rows[index]||{title:'',minutes:null})};
 }
 const daily=dailyTaskRequest(original,today);
 if(daily)return {kind:'editor',preset:daily};
 const buffer=text.match(/^(?:请|帮我|请帮我)?(?:把)?(?:我的)?计划缓冲\s*(?:改为|改到|调整为|调到|设为|设置为)\s*(\d{1,3})\s*%$/);
 if(buffer)return {kind:'preference',key:'planningBufferPercent',value:Number(buffer[1])};

 const single=text.match(new RegExp(`^(?:(${dateWord})\\s*)?(?:新建|添加|创建|新增|加|安排)\\s*(?:一个|一项|个)?\\s*(?:(${dateWord})\\s*的\\s*)?(?:学习任务|任务|待办)\\s*(?:[:：，,]\\s*|\\s+)${target}(?:[,，、 ]+(${durationWord}))?$`));
 if(single){
  const [,before,after,name,amount]=single,date=before||after;
  const title=unquote(name),due=date?agentDate(date,today):today,minutes=agentMinutes(amount);
  if(title&&title.length<=62&&(quoted.test(name.trim())||!new RegExp(`${dateWord}|每天|每日|连续|分别|然后|同时|提醒|\\d[:：]\\d|\\d点|${durationWord}`).test(title))){
   if(before&&after&&due!==agentDate(after,today))return {kind:'error',message:'你给了两个不同的日期，请确认任务安排在哪一天。'};
   if(!due||due<today)return {kind:'error',message:'请选择今天或之后的有效日期。'};
   if(amount&&(!Number.isInteger(minutes)||minutes<5||minutes>600))return {kind:'error',message:'任务时长请输入 5 到 600 分钟之间的整数。'};
   return {kind:'editor',preset:{title,due,repeat:'none',count:1,...(amount?{minutes}:{})}};
  }
 }
 if(/(?:新建|添加|创建|新增|安排|加).{0,12}(?:任务|待办)/.test(text)&&/^(?:新建|添加|创建|新增|安排|加)/.test(text)&&!/[：:,，]\s*\S/.test(text))return {kind:'clarify',prefix:'新建任务：',message:'你想创建什么任务？告诉我任务名称即可，也可以一起补充日期和时长。'};
 if(!readContext)return null;
 const rangeMove=localDateRangeMove(state,text,now);
 if(rangeMove)return rangeMove;
 if(/(?:还剩|剩余|没做完|未完成).*(?:多少|哪些|什么)|(?:多少|哪些)任务.*(?:没做完|未完成|要完成)/.test(text)){
  const remaining=remainingWork(state).tasks.filter(task=>!task.done),minutes=remaining.reduce((sum,task)=>sum+task.remaining,0);
  const rows=remaining.slice(0,12).map(task=>`${task.title}（约 ${task.remaining} 分钟）`);
  return {kind:'read',service:'本机统计',content:remaining.length?`还有 ${remaining.length} 项未完成任务，预计约 ${minutes} 分钟。\n\n${rows.join('\n')}${remaining.length>rows.length?'\n其余任务可在计划页查看。':''}`:'当前没有未完成任务。'};
 }
 if(/(?:检查|看看|分析|评估).*(?:计划风险|安排风险|任务冲突|时间冲突|安排是否合理|排得下)|(?:任务冲突|时间冲突|计划风险)/.test(text)){
  const learning=buildAssistantContext(state,text,{includeContext:true},now);
  if(learning){
   const conflicts=computeTool('detect_schedule_conflicts',{},learning,now).items;
   const risk=computeTool('analyze_plan_risk',{},learning,now);
   return {kind:'read',service:'本机检查',content:conflicts.length?`发现 ${conflicts.length} 项需要处理的问题：\n\n${conflicts.slice(0,10).map(item=>item.reason+(item.date?` · ${item.date}`:'' )).join('\n')}\n\n当前计划风险：${({steady:'平稳',pace:'进度偏慢',capacity:'容量不足',backlog:'有逾期积压',insufficient:'学习记录不足',expired:'目标日期已过'})[risk.risk]||risk.risk}。${risk.suggestions?.[0]||''}`:`本机检查未发现已读取范围内的时间冲突。当前风险：${({steady:'平稳',pace:'进度偏慢',capacity:'容量不足',backlog:'有逾期积压',insufficient:'学习记录不足',expired:'目标日期已过'})[risk.risk]||risk.risk}。${risk.explanation}`};
  }
 }
 if(/(?:自动|重新|自适应|帮我).*(?:排|安排|重排)|(?:积压|逾期).*(?:安排|重排|排一下)/.test(text)){
  const plan=suggestAdaptivePlan(state,today,{horizon:/下周|未来七天|接下来七天/.test(text)?7:7,now});
  if(!plan.assignments.length)return {kind:'read',service:'本机排程',content:plan.skipped.length?`本机排程没有可移动任务：\n\n${plan.skipped.slice(0,8).map(task=>`${task.title}：${task.reason}`).join('\n')}`:'当前任务已经符合可用时间，无需重排。'};
  return {kind:'move',move:{ids:plan.assignments.map(item=>item.id),dateMap:plan.assignments.map(item=>({id:item.id,date:item.due})),reasons:plan.assignments,original:text}};
 }
 const list=text.match(new RegExp(`^(?:看看|查看|列出)?\\s*(${dateWord})\\s*(?:还有|有|的)?(?:哪些|什么)?(?:未完成的|待完成的|待办)?(?:学习)?(?:任务|待办)(?:还有哪些|有哪些|是什么|呢)?[?？]?$`))||text.match(new RegExp(`^(?:看看|查看|列出)?\\s*(${dateWord})(?:的)?(?:学习)?(?:任务|待办)\\s*(?:有哪些|是什么|要做什么|要学什么|呢)?[?？]?$`));
 if(list){
  const date=agentDate(list[1],today);
  if(!date)return {kind:'error',message:'日期无效，请核对后再试。'};
  const tasks=state.tasks.filter(task=>taskOccursOn(task,date)&&(!/未完成|待完成|待办/.test(text)||taskStatus(task)==='pending'));
  const rows=tasks.slice(0,12).map(task=>`${task.title}（${statusLabels[taskStatus(task)]}）`);
  return {kind:'read',service:'本机任务',content:rows.length?`${date} 有 ${tasks.length} 项符合条件的任务。\n\n${rows.join('\n')}${tasks.length>rows.length?'\n其余任务可在计划页查看。':''}`:`${date} 没有符合条件的任务。`};
 }
 const directStatus=text.match(new RegExp(`^${polite}(完成|做完|弄完|暂停|跳过|恢复)\\s*[:：]?\\s*${target}$`));
 const reverseStatus=text.match(new RegExp(`^${target}\\s*(?:任务)?\\s*(?:已完成|完成了|做完了|弄完了|标记完成)$`));
 const markedStatus=text.match(new RegExp(`^${polite}把\\s*${target}\\s*(?:标记为?|设为|改为|标为)\\s*(已完成|完成|暂停|跳过|待完成|未完成)$`));
 const status=directStatus||reverseStatus&&[reverseStatus[0],'完成',reverseStatus[1]]||markedStatus&&[markedStatus[0],markedStatus[2],markedStatus[1]];
 if(status){
  const [,word,title]=status;
  const normalizedStatus=['完成','做完','弄完','已完成','完成了','做完了','弄完了','标记完成'].includes(word)?'完成':word;
  const action=taskAction(state,title,today,'update_task_status',{status:statusWords[normalizedStatus]},statusLabels[statusWords[normalizedStatus]]);
  if(action)return action;
 }
 const duration=text.match(new RegExp(`^(?:把)?\\s*${target}\\s*(?:的时长)?\\s*(?:改成|改为|调整为|调到|设为|改到)\\s*(${durationWord})$`))||text.match(new RegExp(`^${target}\\s*的时长\\s*(?:调整为|改为|设为|改成)\\s*(${durationWord})$`));
 if(duration){
  const [,title,amount]=duration,minutes=agentMinutes(amount);
  const action=taskAction(state,title,today,'update_task',{values:{minutes}},`时长改为 ${minutes} 分钟`);
  if(action)return action.kind==='tool'&&!Number.isInteger(minutes)?{kind:'error',message:'请输入能换算成整数分钟的时长。'}:action;
 }
 const reminder=text.match(new RegExp(`^${polite}在\\s*${target}\\s*(?:开始)?前\\s*(${durationWord})\\s*提醒我$`));
 if(reminder){
  const minutesBefore=agentMinutes(reminder[2]);
  const action=taskAction(state,reminder[1],today,'create_reminder',{minutesBefore},`开始前 ${minutesBefore} 分钟提醒`);
  if(action)return action.kind==='tool'&&!Number.isInteger(minutesBefore)?{kind:'error',message:'请输入能换算成整数分钟的提前时间。'}:action;
 }
 const focus=text.match(new RegExp(`^${polite}开始\\s*${target}\\s*的?专注(?:计时)?$`));
 if(focus){
  const action=taskAction(state,focus[1],today,'start_study_session',{},'开始专注');
  if(action)return action;
 }
 if(/^(?:请|帮我|请帮我)?\s*(?:结束|停止)(?:当前|本次|这次)专注(?:计时)?$/.test(text)){
  const active=state.focusDraft;
  return active?.taskId&&active.status!=='idle'
   ?{kind:'tool',name:'finish_study_session',args:{taskId:active.taskId},content:'结束本次专注并保存记录'}
   :{kind:'error',message:'没有进行中的任务专注。'};
 }
 const namedMove=text.match(new RegExp(`^(?:把|将)?\\s*${target}\\s*(?:任务)?\\s*(?:移到|挪到|改期到|推迟到|延到|改到|调到|安排到|放到)\\s*(${dateWord})(?:\\s*(上午|下午|晚上))?$`));
 if(namedMove){
  const [,title,day,period]=namedMove,result=findTask(state,title,today);
  if(result?.kind==='error')return result;
  if(result?.task){
   const date=agentDate(day,today);
   if(!date||date<today)return {kind:'error',message:'请选择今天或之后的有效日期。'};
   return {kind:'move',move:{ids:[result.task.id],source:result.source,date,period:({上午:'morning',下午:'afternoon',晚上:'evening'})[period]||''}};
  }
 }
 const split=text.match(/^(.*?)[,，；;]\s*(只.*)$/);
 const [,initial,revision]=split||[null,text];
 const move=matchDatedMove(state,initial,now);
 if(move&&revision){
  if(move.error)return {kind:'move',move};
  const updated=reviseLocalMove(revision,{...move,candidateIds:move.ids},today);
  return updated?{kind:'move',move:{...updated,selected:true}}:null;
 }
 if(move)return {kind:'move',move};
 if(route?.skill?.id==='check'){
  const availability=assistantAvailability(state,text,now);
  if(availability)return {kind:'availability',availability};
 }
 if(route?.skill?.id==='review'&&!/解读|解释|转成|变成/.test(original)){
  const report=assistantReview(state,route.request,now);
  if(report)return {kind:'review',report};
 }
 return null;
}
