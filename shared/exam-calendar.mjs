// Fixed official endpoint only. No study data or credentials are sent.
export const OFFICIAL_CALENDAR_URL='https://yz.chsi.com.cn/yzwb/';
export const OFFICIAL_CALENDARS=[
  {year:2026,date:'2025-12-20',endDate:'2025-12-21',source:'https://www.moe.gov.cn/jyb_xwfb/gzdt_gzdt/s5987/202509/t20250924_1414763.html',checkedAt:'2026-10-28'},
  {year:2027,date:'2026-12-19',endDate:'2026-12-20',source:OFFICIAL_CALENDAR_URL,checkedAt:'2026-10-28'},
];
export function validCalendar(record){
  if(!record||record.estimated===true||!Number.isInteger(record.year)||record.year<2000||record.year>2100)return false;
  const valid=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
  return valid(record.date)&&valid(record.endDate)&&Number(record.date.slice(0,4))===record.year-1&&record.endDate>=record.date&&Date.parse(record.endDate)-Date.parse(record.date)<=3*86400000&&
    (record.source===OFFICIAL_CALENDAR_URL||OFFICIAL_CALENDARS.some(r=>r.source===record.source));
}
export function parseOfficialCalendar(html){
  if(typeof html!=='string'||html.length>2_000_000)return null;
  const clean=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,'');
  const year=Number(clean.match(/<h[12]\b[^>]*>\s*(20\d{2})年全国硕士研究生招生考试\s*<\/h[12]>/i)?.[1]);
  const text=clean.replace(/<[^>]*>/g,'').replace(/\s|&nbsp;|&#160;/g,'');
  const date=text.match(/初试时间为(20\d{2})年(\d{1,2})月(\d{1,2})日(?:至|—|－|-)(?:(\d{1,2})月)?(\d{1,2})日/);
  if(!year||!date)return null;
  const format=(month,day)=>`${date[1]}-${month.padStart(2,'0')}-${day.padStart(2,'0')}`;
  const record={year,date:format(date[2],date[3]),endDate:format(date[4]||date[2],date[5]),source:OFFICIAL_CALENDAR_URL,checkedAt:new Date().toISOString().slice(0,10)};
  return validCalendar(record)?record:null;
}
export async function fetchOfficialCalendar(fetchImpl=fetch){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
  try{
    const response=await fetchImpl(OFFICIAL_CALENDAR_URL,{signal:controller.signal,redirect:'error'});
    if(!response.ok)throw Error('network');
    const record=parseOfficialCalendar(await response.text());
    return record?{ok:true,record}:{ok:false,error:'官方页面暂未提供可核验的初试日期，保留本机已有的日期及其官方／预计标记。'};
  }catch{return {ok:false,error:'暂时无法获取官方公告，本机已有的日期仍可离线用于规划，请稍后刷新。'};}
  finally{clearTimeout(timer);}
}
