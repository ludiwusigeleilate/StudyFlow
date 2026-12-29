import assert from 'node:assert/strict';
import { createTaskInstances, detectConflict, localDay, overlaps, repeatDates, shiftDay, suggestSchedule, suggestRecovery, validateTaskFields } from '../src/lib/planner.mjs';

const day = '2026-10-12';
const fields = { title: '算法与数据结构', subject: '408', priority: '高', due: day, minutes: 60, start: '', end: '' };
assert.equal(shiftDay('2028-02-28', 1), '2028-02-29','leap year is handled');
assert.equal(shiftDay('2028-12-31', 1), '2029-01-01','new year is handled');
assert.equal(localDay(new Date(2026,9,11)), '2026-10-11');
assert.deepEqual(repeatDates('2026-10-12','weekly',3), ['2026-10-12','2026-10-19','2026-10-26']);
assert.deepEqual(repeatDates('2026-10-16','weekdays',3), ['2026-10-16','2026-10-19','2026-10-20']);
assert.equal(validateTaskFields({ ...fields, title:'' }), '任务名称需填写，最多 60 字。');
assert.equal(validateTaskFields({ ...fields, minutes:601 }), '预计时长需为 5–600 分钟。');
assert.equal(validateTaskFields({ ...fields, due:'2026-13-44' }), '请选择有效日期。');
const daily = createTaskInstances([], fields, 'daily', 5);
assert.equal(daily.error, '');
assert.equal(daily.created.length, 5);
assert.equal(new Set(daily.created.map(t=>t.id)).size,5);
assert.equal(daily.created[4].due,'2026-10-16');
assert.deepEqual(daily.created.map(t=>t.done),[false,false,false,false,false]);
const previous={...fields,id:45,start:'08:00',end:'09:00'};
assert.equal(detectConflict({...fields,start:'08:45',end:'09:45'},[previous]).id,45);
assert.equal(overlaps(previous,{start:'09:00',end:'10:00'}),false,'back-to-back schedules do not overlap');
const withConflict=createTaskInstances([previous],{...fields,start:'08:30',end:'09:30'},'none',1);
assert.match(withConflict.error,/冲突/);
assert.equal(withConflict.created.length,0,'rejected batch creates nothing');
const fixed= { ...previous,title:'原有固定任务' };
const tasks=[fixed,{...fields,id:46,minutes:90,priority:'高'},{...fields,id:47,minutes:45,priority:'中'},{...fields,id:48,minutes:60,priority:'低',done:true}];
const snapshot=JSON.stringify(tasks);
const result=suggestSchedule(tasks,day);
assert.equal(result.assignments.length,2);
assert.equal(result.assignments[0].id,46,'high priority schedules first');
for(const assignment of result.assignments){
  assert.equal(detectConflict(assignment,[fixed]),null,'existing schedule is respected');
  for(const other of result.assignments) if(other.id!==assignment.id) assert.equal(overlaps(assignment,other),false,'new slots do not overlap');
}
assert.equal(JSON.stringify(tasks),snapshot,'preview does not mutate tasks');
const overflow=suggestSchedule([{...fields,id:9,minutes:600}],day);
assert.equal(overflow.unscheduled.length,1,'tasks longer than a window remain flexible');
const missed=[
  {...fields,id:1,due:'2026-10-09',priority:'高',minutes:240,done:false},
  {...fields,id:2,due:'2026-10-10',priority:'中',minutes:240,done:false},
  {...fields,id:3,due:'2026-10-10',start:'10:00',end:'11:00',minutes:60,done:false},
  {...fields,id:4,due:'2026-10-11',done:true},
  {...fields,id:5,due:'2026-10-13',minutes:200,done:false},
  {...fields,id:6,due:day,done:false},
];
const original=JSON.stringify(missed);
const recovery=suggestRecovery(missed,day);
assert.equal(recovery.backlog,3,'only overdue unfinished tasks are candidates');
assert.equal(recovery.assignments.length,2);
assert.equal(recovery.assignments[0].due,'2026-10-14','existing next-day capacity respected');
assert.equal(recovery.assignments[1].due,'2026-10-15','daily budget respected');
assert.equal(recovery.skipped.length,1,'fixed time blocks require manual changes');
assert.equal(JSON.stringify(missed),original,'preview must not mutate plans');
for (const weekend of ['2026-10-17', '2026-10-18']) {
  assert.deepEqual(repeatDates(weekend, 'weekdays', 2), ['2026-10-19', '2026-10-20']);
}
assert.throws(() => repeatDates('9999-12-31', 'daily', 2), /范围/);
assert.match(validateTaskFields({ ...fields, due: '2026-02-29' }), /日期/);
const clash = createTaskInstances([{...previous, due: '2026-10-20'}],
  { ...previous, due: '2026-10-17' }, 'weekdays', 3);
assert.equal(clash.created.length, 0, 'a conflict on a later date rejects the entire batch');
assert.match(clash.error, /2026-10-20/);
console.log('PASS PLANNER: recurring tasks, conflict checks, scheduling and overdue recovery');
