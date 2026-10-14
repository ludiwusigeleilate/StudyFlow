export function daysUntilExam(date,today){
 const stamp=value=>{if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;const time=Date.parse(value+'T00:00:00Z');return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value?time:null;};
 const target=stamp(date),start=stamp(today);return target===null||start===null?null:Math.round((target-start)/86400000);
}
export function examText(days){return days===null?'设置考研日期':days===0?'今天考研':days>0?`距考研 ${days} 天`:`考研已结束 ${-days} 天`;}
