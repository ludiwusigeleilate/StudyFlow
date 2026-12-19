import {planningRules} from './ai-planner.mjs';
import {subjectsInLearningRequest} from './learning-profile.mjs';
import {agentDate,dateWord} from './agent-language.mjs';
import {localDay,shiftDay,toClock} from './planner.mjs';
import {DEFAULT_WINDOWS} from './schedule-capacity.mjs';

const defaultWindows=DEFAULT_WINDOWS.map(([start,end])=>({start:toClock(start),end:toClock(end)}));

function requestedMinutes(value){
 const text=value.replace(/\s+/g,'');
 if(text==='半小时'||text==='半个小时')return 30;
 const unit=text.match(/小时|钟头|分钟|分/),number=text.replace(/小时|钟头|分钟|分/g,'');
 const chinese={零:0,〇:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9};
 let amount=Number(number);
 if(!Number.isFinite(amount)){
  const ten=number.indexOf('十');
  amount=ten<0?(chinese[number]??NaN):(ten===0?10:(chinese[number.slice(0,ten)]||1)*10+(chinese[number.slice(ten+1)]||0));
 }
 if(!Number.isFinite(amount))return null;
 const minutes=amount*(unit?.[0]?.startsWith('分')?1:unit?60:1);
 return Number.isInteger(minutes)&&minutes>=0&&minutes<=1440?minutes:null;
}

function requestedDailyLimits(text,days){
 const duration='(半小时|半个小时|\\d+(?:\\.\\d+)?\\s*(?:分钟|分|小时|钟头)|[零〇一二两三四五六七八九十]+\\s*(?:分钟|分|小时|钟头))';
 const limits={};
 const daily=text.match(new RegExp(`(?:每天|每日)\\s*(?:最多|不超过|控制在|限定为)\\s*${duration}`));
 const base=daily?requestedMinutes(daily[1]):null;
 const weekdayMinutes=new Map();
 for(const match of text.matchAll(new RegExp(`(?:周|星期)([一二三四五六日天])\\s*(?:最多|不超过|控制在|限定为)\\s*${duration}`,'g'))){
  const weekday='日一二三四五六'.indexOf(match[1]==='天'?'日':match[1]);
  const minutes=requestedMinutes(match[2]);
  if(minutes!==null)weekdayMinutes.set(weekday,minutes);
 }
 if(base===null&&!weekdayMinutes.size)return null;
 for(const date of days){
  const weekday=new Date(`${date}T12:00:00Z`).getUTCDay();
  const minutes=weekdayMinutes.has(weekday)?weekdayMinutes.get(weekday):base;
  if(minutes!==null)limits[date]=minutes;
 }
 return limits;
}

export function agentPlanInput(action,state,now=new Date(),request=''){
 if(action.type!=='create_plan')throw Error('不支持的智能体工具');
 const days='日一二三四五六';
 const text=request.normalize('NFKC'),today=localDay(now);
 const nextWeek=/(?:下周|下一周|下星期)(?![一二三四五六日天]|开始|起)/.test(text)&&!new RegExp(`${dateWord}\\s*(?:到|至|—|~)\\s*${dateWord}`).test(text);
 const monday=shiftDay(today,7-(now.getDay()+6)%7);
 const startDate=nextWeek?monday:action.startDate,endDate=nextWeek?shiftDay(monday,6):action.endDate;
 if(action.weekdays!==undefined&&!Array.isArray(action.weekdays))throw Error('学习日格式无效');
 const requestedSubjects=subjectsInLearningRequest(state,request);
 const input={goal:action.goal,progress:'',startDate,endDate,budget:1440,weekdays:action.weekdays??[0,1,2,3,4,5,6],
  subjects:requestedSubjects.length?requestedSubjects:action.subjects,restDates:action.restDates,
  windows:defaultWindows,useTimetable:true,includeTitles:false,allowPartial:true};
 const rules=planningRules({...input,restDates:undefined},now,state);
 if(action.restDates!==undefined&&!Array.isArray(action.restDates))throw Error('休息日格式无效');
 const restDates=new Set((action.restDates||[]).filter(date=>!nextWeek||rules.days.includes(date)));
 const dailyLimits=requestedDailyLimits(text,rules.days);
 if(dailyLimits)input.dailyLimits=dailyLimits;
 for(const [,day,rest] of text.matchAll(new RegExp(`(${dateWord})\\s*(不安排(?:任何任务|学习)?|不学习|不上任务|休息)(?=\\s*(?:[,，。；;！!]|$))`,'g'))){
  const weekday=day.match(/^(?:周|星期)([一二三四五六日天])$/);
  const dates=weekday?rules.days.filter(date=>new Date(date+'T12:00:00Z').getUTCDay()===days.indexOf(weekday[1]==='天'?'日':weekday[1])):[agentDate(day,today)];
  for(const date of dates.filter(date=>rules.days.includes(date))){
   if(rest)restDates.add(date);
  }
 }
 input.restDates=[...restDates].sort();
 if(action.goalId!==undefined){
  if(!Number.isSafeInteger(action.goalId)||action.goalId<=0)throw Error('关联目标无效');
  input.goalId=action.goalId;
 }
 planningRules(input,now,state);
 return input;
}
