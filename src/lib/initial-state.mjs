import {localDay} from './planner.mjs';
import {getSubjects} from './subjects.mjs';
export const BROWSER_STATE_KEY='studyflow-demo-v2';
export function initialState(raw=null,today=localDay()){
 const s=raw&&typeof raw==='object'?raw:{};
 return {...s,goals:Array.isArray(s.goals)?s.goals:[],exams:Array.isArray(s.exams)?s.exams:[],tasks:Array.isArray(s.tasks)?s.tasks:[],notes:Array.isArray(s.notes)?s.notes:[],sessions:Array.isArray(s.sessions)?s.sessions:[],checkins:Array.isArray(s.checkins)?s.checkins:[],subjects:getSubjects(s),settings:{reminderTime:'10:00',reminderEnabled:true,autoStart:false,threshold:15,...s.settings},profile:{nickname:'学习同学',examYear:new Date().getFullYear()+1,...s.profile},page:['home','plan','focus','notes','calendar','stats','ai','square','growth','account','settings'].includes(s.page)?s.page:'home',theme:s.theme==='dark'?'dark':'light',mode:s.mode==='fixed'?'fixed':'flex',filter:s.filter||'全部',selectedDate:s.selectedDate||today,examDate:s.examDate||'',calendarMonth:s.calendarMonth||today.slice(0,7),calendarDate:s.calendarDate||today,noteType:s.noteType||'all',noteQuery:s.noteQuery||'',statsRange:s.statsRange||'week',advice:s.advice||'',focusDraft:s.focusDraft||null,cloudConfig:s.cloudConfig||null};
}
