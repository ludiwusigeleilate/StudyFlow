import assert from 'node:assert/strict';
import { createTaskBatch, createTaskInstances, detectConflict, localDay, overlaps, repeatDates, shiftDay, suggestSchedule, suggestRecovery, validateTaskFields } from '../src/lib/planner.mjs';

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
assert.equal(recovery.assignments[0].due,'2026-10-13','recovery starts on the first available day');
assert.equal(recovery.assignments[1].due,'2026-10-13','legacy daily budget no longer spreads recovery tasks');
assert.equal(recovery.skipped.length,1,'fixed time blocks require manual changes');
assert.equal(JSON.stringify(missed),original,'preview must not mutate plans');
console.log('PASS PLANNER: recurring tasks, conflict checks, scheduling and overdue recovery');

// Rescheduling must preserve fixed slots and fail atomically on collisions.
const {rescheduleTasks}=await import('../src/lib/task-actions.mjs');
const source=[{id:101,title:'固定数学课',subject:'数学',minutes:60,priority:'中',due:'2026-10-12',done:false,start:'09:00',end:'10:00'}, {id:102,title:'英语课',subject:'英语',minutes:60,priority:'中',due:'2026-10-13',done:false,start:'09:30',end:'10:30'}, {id:103,title:'已完成',subject:'408',minutes:30,priority:'中',due:'2026-10-12',done:true,start:'',end:''}];
const before=JSON.stringify(source);
assert(rescheduleTasks(source,[101],'2026-10-13').error.includes('冲突'));
assert.equal(JSON.stringify(source),before,'failed move never mutates original tasks');
const moved=rescheduleTasks(source,[101,103],'2026-10-14');
assert.equal(moved.count,1);assert.equal(moved.tasks[0].start,'09:00');assert.equal(moved.tasks[2].due,'2026-10-12','completed history is not moved');
assert(rescheduleTasks(source,[101],'2026-02-30').error);
assert(rescheduleTasks(source,[101,102],'2026-10-15').error,'selected tasks must not collide with each other');
console.log('PASS task date changes: atomic conflicts, fixed-slot preservation, completed history and invalid dates');

// Multi-line creation must validate the entire batch before any write.
const batch=createTaskBatch([previous],[{...fields,title:'阅读'},{...fields,title:'练习'}]);
assert.equal(batch.error,'');
assert.equal(new Set(batch.created.map(t=>t.id)).size,2);
assert(batch.created.every(t=>t.id!==previous.id&&!t.done&&t.actual===0));
const invalidBatch=createTaskBatch([previous],[fields,{...fields,title:'字'.repeat(61)}]);
assert.equal(invalidBatch.created.length,0);
assert.match(invalidBatch.error,/第 2 项/);
assert.equal(createTaskBatch([],Array(31).fill(fields)).created.length,31,'larger plans are not cut off at thirty tasks');
assert(createTaskBatch([],Array(366).fill(fields)).error,'batch size remains bounded');
assert(createTaskBatch([previous],[fields,{...fields,start:'08:30',end:'09:30'}]).error);
console.log('PASS task batch: unique IDs, limits and atomic validation');

const detailTask=createTaskInstances([],{...fields,description:'第三章',checklist:[{id:'read',title:'阅读',done:false}]},'daily',2);
assert.equal(detailTask.error,'');
detailTask.created[0].checklist[0].done=true;
assert.equal(detailTask.created[1].checklist[0].done,false,'recurring task instances have independent step progress');
assert(validateTaskFields({...fields,checklist:[{id:'x',title:'甲'},{id:'x',title:'乙'}]}));
assert(validateTaskFields({...fields,description:'字'.repeat(4001)}));
assert.equal(validateTaskFields({...fields,category:'hobby'}),'请选择有效任务类别。');
assert.equal(validateTaskFields({...fields,category:'life'}),'');

assert.deepEqual(repeatDates('2026-12-19','weekdays',2),['2026-12-21','2026-12-22']);
assert.deepEqual(repeatDates('2026-12-20','weekdays',1),['2026-12-21']);
assert.throws(()=>repeatDates('2026-02-29','weekdays',3),/日期/);
