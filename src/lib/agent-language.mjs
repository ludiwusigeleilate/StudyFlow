import {canonicalDate} from './growth-contract.mjs';
import {shiftDay} from './planner.mjs';

export const dateWord='(?:(?:\\d{4}[-年/.])?\\d{1,2}[-月/.]\\d{1,2}(?:日|号)?|(?:本|下|上|这)?(?:周|星期)[一二三四五六日天]|今天|今日|明天|后天|昨天|前天)';
const offsets={今天:0,今日:0,明天:1,后天:2,昨天:-1,前天:-2};
export function agentDate(word,today){
 if(Object.hasOwn(offsets,word))return shiftDay(today,offsets[word]);
 const weekday=word?.match(/^([本下上这]?)(?:周|星期)([一二三四五六日天])$/);
 if(weekday){
  const current=(new Date(today+'T12:00:00Z').getUTCDay()+6)%7;
  const target='一二三四五六日'.indexOf(weekday[2]==='天'?'日':weekday[2]);
  let offset=target-current+(weekday[1]==='下'?7:weekday[1]==='上'?-7:0);
  if(!weekday[1]&&offset<0)offset+=7;
  return shiftDay(today,offset);
 }
 const parts=word?.match(/^(?:(\d{4})[-年/.])?(\d{1,2})[-月/.](\d{1,2})(?:日|号)?$/);
 if(!parts)return null;
 const [,year,month,day]=parts;
 const date=`${year||today.slice(0,4)}-${month.padStart(2,'0')}-${day.padStart(2,'0')}`;
 return canonicalDate(date)?date:null;
}
export const numberWord='(?:\\d+(?:\\.\\d+)?|[零一二两三四五六七八九十百]+)';
export function agentNumber(value){
 if(value==='零')return 0;
 if(/^\d+(?:\.\d+)?$/.test(value))return Number(value);
 const digit=char=>char==='两'?2:'零一二三四五六七八九'.indexOf(char);
 const parts=value?.match(/^(?:([一二两三四五六七八九])百)?(零|(?:([一二两三四五六七八九])?十))?([一二两三四五六七八九])?$/);
 if(!parts||!value||(/^零/.test(value)))return NaN;
 const [,hundreds,tenPart,tens,units]=parts;
 return (hundreds?digit(hundreds)*100:0)+(tenPart?.endsWith('十')?(tens?digit(tens):1)*10:0)+(units?digit(units):0);
}
export const durationWord=`(?:半个?小时|${numberWord}\\s*(?:个?半小时|个?小时(?:\\s*${numberWord}\\s*分钟|半)?|分钟))`;
export function agentMinutes(value){
 const text=value?.replace(/\s/g,'');
 if(/^半个?小时$/.test(text))return 30;
 const half=text?.match(new RegExp(`^(${numberWord})(?:个?半小时|个?小时半)$`));
 if(half)return agentNumber(half[1])*60+30;
 const parts=text?.match(new RegExp(`^(?:(${numberWord})个?小时)?(?:(${numberWord})分钟)?$`));
 if(!parts||!text)return NaN;
 return (parts[1]?agentNumber(parts[1])*60:0)+(parts[2]?agentNumber(parts[2]):0);
}
