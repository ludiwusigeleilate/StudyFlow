import {canonicalDate} from './growth-contract.mjs';
import {localDay} from './planner.mjs';
import {getSubjects} from './subjects.mjs';
import {normalizeAppearance} from './appearance.mjs';
export const BROWSER_STATE_KEY='studyflow-demo-v2';
export function initialState(raw=null,today=localDay()){
 const s=raw&&typeof raw==='object'?raw:{};
 return {...s,goals:Array.isArray(s.goals)?s.goals:[],exams:Array.isArray(s.exams)?s.exams:[],events:Array.isArray(s.events)?s.events:[],tasks:Array.isArray(s.tasks)?s.tasks:[],notes:Array.isArray(s.notes)?s.notes:[],sessions:Array.isArray(s.sessions)?s.sessions:[],checkins:Array.isArray(s.checkins)?s.checkins:[],habits:Array.isArray(s.habits)?s.habits:[],habitLogs:Array.isArray(s.habitLogs)?s.habitLogs:[],subjects:getSubjects(s),settings:{reminderTime:'10:00',reminderEnabled:true,autoStart:false,threshold:15,examToolsEnabled:false,...s.settings,appearance:normalizeAppearance(s.settings?.appearance)},profile:{nickname:'学习同学',examYear:new Date().getFullYear()+1,...s.profile},page:['home','today','plan','focus','notes','calendar','stats','ai','square','growth','account','settings','learning'].includes(s.page)?s.page:'home',theme:s.theme==='dark'?'dark':'light',mode:s.mode==='fixed'?'fixed':'flex',filter:s.filter||'全部',selectedDate:canonicalDate(s.selectedDate)?s.selectedDate:today,examDate:s.examDate||'',calendarMonth:canonicalDate(s.calendarMonth+'-01')?s.calendarMonth:today.slice(0,7),calendarDate:canonicalDate(s.calendarDate)?s.calendarDate:today,noteType:s.noteType||'all',noteQuery:s.noteQuery||'',statsRange:s.statsRange||'week',advice:s.advice||'',focusDraft:s.focusDraft||null,cloudConfig:s.cloudConfig||null};
}
