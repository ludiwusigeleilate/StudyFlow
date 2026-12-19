import {resolveExamCalendar} from './exam.mjs';
import guide from '../../shared/kaoyan-guide.json' with {type:'json'};
import {localDay} from './planner.mjs';
import {getSubjects} from './subjects.mjs';
export {guide as KAOYAN_GUIDE};
export const isPreparationRequest=request=>new RegExp(guide.intentPattern).test(request)&&!new RegExp(guide.actionIntentPattern).test(request)&&!(new RegExp(guide.intentExclusionPattern).test(request)&&!/(规划|复习|阶段|计划)/.test(request));
export function buildExamPreparation(state={},now=new Date(),subjects=getSubjects(state)){
  const today=localDay(now),value=state.examDate;
  let examDate=null;
  if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)){
    const parsed=new Date(value+'T00:00:00Z');
    if(Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value)examDate=value;
  }
  const daysUntilExam=examDate?Math.round((Date.parse(examDate)-Date.parse(today))/86400000):null;
  const stage=daysUntilExam===null?'阶段待确认':daysUntilExam<0?'考试日期待更新':daysUntilExam>180?'基础与知识框架':daysUntilExam>90?'专题强化':daysUntilExam>30?'真题与综合训练':'考前巩固';
  const calendar=resolveExamCalendar(state.profile?.examYear),matched=!!examDate&&calendar.date===examDate,dateEstimated=matched&&calendar.estimated;
  return {today,examDate,dateEstimated,dateSource:matched?(dateEstimated?calendar.source:'研招网／教育部官方公告'):'日期待核验',daysUntilExam,stage,stageBasis:`${dateEstimated?'按预计考试日期粗略规划，官方公布后可复盘调整；':''}按剩余天数粗略建议，实际基础与进度优先；不是官方阶段划分`,subjects};
}
