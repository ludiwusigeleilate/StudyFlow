import assert from 'node:assert/strict';
import {dayMinutes,isStudyDay,monthDates,periodStats,shiftMonth,studyStreak,planProgress,monthPlanProgress,yearPlanProgress} from '../src/lib/metrics.mjs';
const state={tasks:[{due:'2026-10-11',done:true},{due:'2026-10-12',done:false}],sessions:[{date:'2026-10-11',minutes:45,subject:'408'},{date:'2026-10-12',minutes:20,subject:'数学'}],checkins:['2026-10-10'],settings:{threshold:15}};
assert.equal(dayMinutes(state.sessions,'2026-10-11'),45);
assert.equal(isStudyDay(state,'2026-10-12'),true);
assert.equal(studyStreak(state,'2026-10-12'),3);
assert.equal(periodStats(state,['2026-10-11','2026-10-12']).percentage,50);
assert.equal(periodStats(state,['2026-10-11','2026-10-12']).total,65);
assert.equal(monthDates('2026-10').dates.length,31);
assert.equal(shiftMonth('2026-12',1),'2027-01');
const planned={...state,tasks:[
  {due:'2026-10-10',done:true,minutes:90},{due:'2026-10-11',done:false,minutes:60},{due:'2026-10-30',done:false,minutes:60},
  {due:'2026-11-02',done:true,minutes:120},{due:'2026-12-01',done:false,minutes:80},
]};
const month=monthPlanProgress(planned,'2026-10','2026-10-12');
assert.equal(month.scheduled,3);
assert.equal(month.due,2,'future pending excluded');
assert.equal(month.completed,1);
assert.equal(month.upcoming,1);
assert.equal(month.percentage,50);
assert.equal(month.dueMinutes,150);
assert.equal(month.completedMinutes,90);
assert.equal(month.plannedMinutes,210);
const year=yearPlanProgress(planned,2026,'2026-10-12');
assert.equal(year.months.length,12);
assert.equal(year.scheduled,5);
assert.equal(year.due,3,'completed early task included');
assert.equal(year.completed,2);
assert.equal(year.upcoming,2);
assert.equal(year.percentage,67);
assert.equal(year.dueMinutes,270);
assert.equal(year.completedMinutes,210);
assert.equal(year.months[11].percentage,null,'no denominator is not 100%');
assert.equal(planProgress([], '2026-10-12').percentage,null);
assert.equal(monthDates('2028-02').dates.length,29,'leap year');
console.log('PASS METRICS: daily activity, plan completion for natural month/year, future-task exclusion');

const crossMonth={...state,tasks:[{id:1,due:'2026-10-31',minutes:90,scheduleBlocks:[
 {date:'2026-11-01',start:'09:00',end:'09:30'},
 {date:'2026-10-31',start:'08:00',end:'09:00'}
]}]};
const progress=monthPlanProgress(crossMonth,'2026-10','2026-10-31');
assert.equal(progress.upcoming,1);
assert.equal(progress.dueMinutes,0,'multi-day work is due only after the final block date');
assert.equal(monthPlanProgress(crossMonth,'2026-10','2026-11-01').dueMinutes,90);
