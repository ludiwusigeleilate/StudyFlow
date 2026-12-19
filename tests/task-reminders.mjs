import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {scheduledTaskReminders} from '../src/lib/task-reminders.mjs';
import {cleanTaskReminders,cleanAgentToolRuns} from '../src/lib/backup.mjs';
const require=createRequire(import.meta.url),{normalizeReminder,dueTaskReminders,shouldFireReminder}=require('../electron/reminder-core.cjs');
const input={enabled:true,time:'10:00',taskSchedule:[{id:1,title:'复习',due:'2026-11-04',start:'08:00'}],taskReminders:[{taskId:1,minutesBefore:15}]};
const early=new Date('2026-11-04T07:44:00'),at=new Date('2026-11-04T07:45:00');
assert.equal(scheduledTaskReminders(input,early)[0].id,3000);assert.equal(scheduledTaskReminders(input,at).length,0);
const normalized=normalizeReminder(input);assert.equal(normalized.taskSchedule[0].start,'08:00');assert.equal(dueTaskReminders(normalized,early).length,0);
const due=dueTaskReminders(normalized,at);assert.equal(due.length,1);assert.equal(dueTaskReminders({...normalized,taskReminderFired:[due[0].key]},at).length,0);
for(const changed of [{enabled:false},{taskSchedule:[]},{taskSchedule:[{...input.taskSchedule[0],done:true}]},{taskSchedule:[{...input.taskSchedule[0],start:'09:00'}]}]){assert.equal(dueTaskReminders({...normalized,...changed},at).length,0);}
assert.equal(shouldFireReminder(normalized,new Date('2026-11-04T10:00:00')),true);
assert.deepEqual(cleanTaskReminders([{taskId:1,minutesBefore:15,secret:'x'},{taskId:2,minutesBefore:-1}]),[{taskId:1,minutesBefore:15}]);
assert.deepEqual(cleanAgentToolRuns([{requestId:'r',idempotencyKey:'k',workspaceId:'w',name:'create_task',at:at.toISOString(),secret:'x'}]),[{requestId:'r',idempotencyKey:'k',workspaceId:'w',name:'create_task',at:at.toISOString()}]);
console.log('PASS task reminders: schedule, cancellation inputs, delivery dedup, daily reminder and backup whitelist');
const readRun={requestId:'read1',workspaceId:'w',name:'list_tasks',status:'success',at:at.toISOString(),args:{private:'text'},result:'private'};
const computeRun={requestId:'compute1',workspaceId:'w',name:'generate_review',status:'failed',at:at.toISOString(),error:'private'};
assert.deepEqual(cleanAgentToolRuns([readRun,computeRun]),[
 {requestId:'read1',status:'success',workspaceId:'w',name:'list_tasks',at:at.toISOString()},
 {requestId:'compute1',status:'failed',workspaceId:'w',name:'generate_review',at:at.toISOString()}
]);
assert.equal(cleanAgentToolRuns([{...readRun,status:'invented'},{...readRun,name:'arbitrary_tool'},{...readRun,idempotencyKey:'bad key'}]).length,0);

const {reminderSchedule}=await import('../src/lib/task-reminders.mjs');
const {dueTitles}=require('../electron/reminder-core.cjs');
const split={...input.taskSchedule[0],description:'私有笔记',scheduleBlocks:[
 {date:'2026-11-04',start:'08:00'},{date:'2026-11-05',start:'00:05'},{date:'2026-11-05',start:'19:00'}
]};
const payload={...input,taskSchedule:reminderSchedule([split,{...split,id:2,status:'paused'},{...split,id:3,done:true}])};
assert.equal(payload.taskSchedule.length,1);
assert(!JSON.stringify(payload).includes('私有笔记'));
const reminders=scheduledTaskReminders(payload,early);
assert.deepEqual(reminders.map(item=>item.id),[3000,3001,3002]);
const desktop=normalizeReminder(payload);
assert.deepEqual(dueTitles(desktop,new Date('2026-11-05T10:00:00')),['复习']);
assert.equal(reminders[1].at.getDate(),4);
assert.equal(reminders[1].at.getHours(),23);
for(const item of reminders)assert.deepEqual(dueTaskReminders(desktop,item.at),[{key:item.key,title:'复习'}]);
assert.equal(scheduledTaskReminders(payload,at).length,2);
assert.equal(scheduledTaskReminders({...payload,enabled:false},early).length,0);
