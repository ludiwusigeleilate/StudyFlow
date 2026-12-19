import {OFFICIAL_CALENDARS,validCalendar} from '../../shared/exam-calendar.mjs';
const CACHE_KEY='studyflow-official-exam-calendar-v1';
export function saveExamCalendar(record){
 if(!validCalendar(record))return false;
 try{const cache=JSON.parse(localStorage.getItem(CACHE_KEY)||'{}');cache[record.year]=record;localStorage.setItem(CACHE_KEY,JSON.stringify(cache));return true;}catch{return false;}
}
export function resolveExamCalendar(year){
 year=Number(year);let cached;
 try{cached=JSON.parse(localStorage.getItem(CACHE_KEY)||'{}')[year];}catch{}
 const official=validCalendar(cached)&&cached.year===year?cached:OFFICIAL_CALENDARS.find(r=>r.year===year);
 if(official)return {...official,estimated:false};
 if(Number.isInteger(year)&&year>=2028&&year<=2100){
  // A chosen planning anchor, never a prediction of the official announcement.
  const first=new Date(Date.UTC(year-1,11,1)),day=1+(6-first.getUTCDay()+7)%7+21;
  const date=new Date(Date.UTC(year-1,11,day)),end=new Date(Date.UTC(year-1,11,day+1));
  return {year,date:date.toISOString().slice(0,10),endDate:end.toISOString().slice(0,10),estimated:true,source:'规划估算：初试年份12月第4个周末，非官方日期',checkedAt:''};
 }
 return {year,date:'',endDate:'',source:'',checkedAt:'',estimated:false};
}
export function daysUntilExam(date,today){
 const stamp=value=>{if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;const time=Date.parse(value+'T00:00:00Z');return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value?time:null;};
 const target=stamp(date),start=stamp(today);return target===null||start===null?null:Math.round((target-start)/86400000);
}
export function examText(days,estimated=false){return days===null?'官方考研日期待公布':estimated?(days===0?'预计考研日':days>0?`预计距考研 ${days} 天`:`参考日期已过 ${-days} 天`):days===0?'今天考研':days>0?`距考研 ${days} 天`:`考研已结束 ${-days} 天`;}
