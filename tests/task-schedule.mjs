import assert from 'node:assert/strict';
import {previewAssistantActions} from '../src/lib/assistant-actions.mjs';
import {normalizeTaskSchedule,scheduleError,isTaskActive,taskOccursOn,taskScheduledDate,taskTimingState} from '../src/lib/task-schedule.mjs';
import {detectConflict,createTaskInstances} from '../src/lib/planner.mjs';
import {validateScheduleCapacity,dayCapacity} from '../src/lib/schedule-capacity.mjs';
const task={id:1,title:'复习',subject:'408',priority:'中',minutes:60,due:'2030-01-01',scheduleBlocks:[{id:'a',date:'2030-01-01',start:'09:00',end:'09:30'},{id:'b',date:'2030-01-02',start:'10:00',end:'10:30'}]};
assert.equal(taskOccursOn(task,'2030-01-02'),true);
assert.equal(taskTimingState(task,'2030-01-01'),'today','today includes work scheduled today even if the final block is later');
assert.equal(taskTimingState(task,'2030-01-03'),'overdue');
assert.equal(normalizeTaskSchedule(task).minutes,60);
assert.equal(isTaskActive({...task,status:'paused'}),false);
assert.equal(taskTimingState({...task,due:'2029-12-31'},'2029-12-31'),'upcoming','a task with a future scheduled session is upcoming even when its legacy due is stale');
assert.equal(taskScheduledDate({...task,scheduleBlocks:[...task.scheduleBlocks].reverse()}),'2030-01-02','scheduled date uses the latest block, independent of array order');
assert.equal(taskTimingState({due:'2029-12-31'},'2030-01-01'),'overdue');
assert.equal(taskTimingState({due:'2030-01-01'},'2030-01-01'),'today');
assert.equal(taskTimingState({due:'2030-01-02'},'2030-01-01'),'upcoming');
assert.equal(taskTimingState({due:'2030-01-01',status:'paused'},'2030-01-02'),'paused');
assert.equal(taskTimingState({due:'2030-01-01',done:true},'2030-01-02'),'completed');
assert.equal(taskTimingState({},'2030-01-01'),'undated');
assert.equal(detectConflict({due:'2030-01-02',start:'10:10',end:'11:00'},[task])?.id,1);
assert.equal(dayCapacity({tasks:[task],sessions:[],settings:{}},'2030-01-02',{},new Date('2029-01-01')).load,30);
assert.equal(dayCapacity({tasks:[{...task,status:'skipped'}],sessions:[],settings:{}},'2030-01-02',{},new Date('2029-01-01')).load,0);
assert.ok(scheduleError({...task,scheduleBlocks:[task.scheduleBlocks[0],{id:'c',date:'2030-01-01',start:'09:15',end:'10:00'}]}));
assert.equal(createTaskInstances([],task).created[0]?.scheduleBlocks.length,2);


assert.equal(validateScheduleCapacity({tasks:[],sessions:[],settings:{dailyBudget:25}},task),'','legacy daily cap does not reject a task inside available timetable slots');
assert.match(validateScheduleCapacity({tasks:[],sessions:[],settings:{studyTimetable:{windows:[{id:'busy',label:'固定占用',kind:'busy',weekdays:[3],start:'10:00',end:'11:00'}]}}},task),/固定占用/);



const state={tasks:[task],sessions:[],goals:[],settings:{dailyBudget:360}};
const moved=previewAssistantActions(state,{reply:'调整',actions:[{type:'move_tasks',ids:[1],date:'2030-01-03'}]},new Date('2029-01-01'));
assert.equal(moved.changes[0].after.scheduleBlocks[1].date,'2030-01-04');
assert.equal(moved.changes[0].after.scheduleBlocks[1].start,'10:00');
assert.throws(()=>previewAssistantActions({...state,tasks:[{...task,status:'paused'}]},{reply:'调整',actions:[{type:'move_tasks',ids:[1],date:'2030-01-03'}]},new Date('2029-01-01')),/暂停|跳过/);

const {planProgress}=await import('../src/lib/metrics.mjs');
const {createBackup,parseBackup}=await import('../src/lib/backup.mjs');
const {taskConstraintError}=await import('../src/lib/task-constraints.mjs');
assert.deepEqual(planProgress([task,{...task,id:2,status:'paused'},{...task,id:3,status:'skipped'},{...task,id:4,done:true}],'2030-01-03'),{paused:1,skipped:1,scheduled:2,due:2,completed:1,pending:1,upcoming:0,percentage:50});
assert.ok(scheduleError({...task,deadline:'2030-01-01'}));
assert.ok(taskConstraintError({...task,id:2,dependsOn:[1],scheduleBlocks:[{id:'later',date:'2030-01-02',start:'10:00',end:'11:00'}]},[task]));
assert.equal(taskConstraintError({...task,id:2,dependsOn:[1],scheduleBlocks:[{id:'later',date:'2030-01-02',start:'10:30',end:'11:00'}]},[task]),'');
const restored=parseBackup(createBackup({...state,notes:[],checkins:[],tasks:[{...task,status:'paused'}]}));
assert.deepEqual(restored.tasks[0].scheduleBlocks,task.scheduleBlocks);
assert.equal(restored.tasks[0].status,'paused');
assert.equal(detectConflict({...task,status:'paused'},[task]),null);
assert.throws(()=>previewAssistantActions(state,{reply:'重排',actions:[{type:'replan',ids:[1],startDate:'2030-01-03',endDate:'2030-01-03'}]},new Date('2029-01-01')),/无法放入/);
console.log('PASS task schedule: multi-day blocks, all-block conflicts/dependencies/deadlines, capacity, suspension, assistant moves and backup retention');
