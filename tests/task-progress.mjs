import assert from 'node:assert/strict';
import {
  applyTaskFocusMinutes,
  removeTaskFocusMinutes,
  taskProgressMinutes,
  taskRemainingMinutes,
} from '../src/lib/task-progress.mjs';

const task = { id: 1, minutes: 150, actual: 0, done: false, status: 'pending' };

assert.equal(taskRemainingMinutes(task), 150);
assert.equal(taskRemainingMinutes({ ...task, actual: 40 }), 110);
assert.equal(taskRemainingMinutes({ ...task, actual: 40, remainingMinutes: 65 }), 65);
assert.equal(taskRemainingMinutes({ ...task, actual: 180 }), 0);

const afterForty = applyTaskFocusMinutes(task, 40);
assert.deepEqual(
  [afterForty.actual, afterForty.remainingMinutes, afterForty.done, afterForty.status],
  [40, 110, false, 'pending'],
);
assert.equal(taskProgressMinutes(task, 40), 40);
const tomorrowInstance = { id: 2, seriesId: 'daily-math', minutes: 150, actual: 0, done: false, status: 'pending' };
const todayInstance = { ...task, id: 1, seriesId: 'daily-math' };
const todayProgress = applyTaskFocusMinutes(todayInstance, 40);
assert.equal(todayProgress.remainingMinutes, 110);
assert.equal(taskRemainingMinutes(tomorrowInstance), 150, 'daily instances keep independent progress');

const completed = applyTaskFocusMinutes(afterForty, 110);
assert.deepEqual(
  [completed.actual, completed.remainingMinutes, completed.done, completed.status, completed.autoCompletedByFocus],
  [150, 0, true, 'done', true],
);

const overrun = applyTaskFocusMinutes(task, 180);
assert.deepEqual([overrun.actual, overrun.remainingMinutes], [180, 0]);
assert.equal(taskProgressMinutes(task, 180), 150);
assert.deepEqual(task, { id: 1, minutes: 150, actual: 0, done: false, status: 'pending' });
assert.throws(() => applyTaskFocusMinutes(task, -1), RangeError);
assert.throws(() => applyTaskFocusMinutes(task, 1.5), RangeError);

const editedRemaining = { ...task, remainingMinutes: 65, actual: 40 };
assert.deepEqual(
  removeTaskFocusMinutes(afterForty, { minutes: 40, taskProgressMinutes: 40 }),
  { ...task, actual: 0, remainingMinutes: 150 },
);
assert.deepEqual(
  removeTaskFocusMinutes({ ...task, actual: 180, remainingMinutes: 0, done: true, status: 'done', autoCompletedByFocus: true }, {
    minutes: 180,
    taskProgressMinutes: 150,
  }),
  { ...task, actual: 0, remainingMinutes: 150, done: false, status: 'pending' },
);
assert.deepEqual(
  removeTaskFocusMinutes({ ...editedRemaining, actual: 80, remainingMinutes: 25 }, { minutes: 40 }),
  { ...editedRemaining, actual: 40, remainingMinutes: 65 },
);
assert.equal(
  removeTaskFocusMinutes({ ...task, actual: 150, done: true, status: 'done' }, { minutes: 40, taskProgressMinutes: 40 }).done,
  true,
  'manual completion must not be undone',
);
console.log('PASS task progress, focus completion and rollback');

const {restoreSessionProgress}=await import('../src/lib/task-progress.mjs');
const completedTaskForUndo={id:1,title:'数学',minutes:45,actual:45,remainingMinutes:0,done:true,status:'done',autoCompletedByFocus:true};
const afterRemoval=removeTaskFocusMinutes(completedTaskForUndo,{minutes:15,taskProgressMinutes:15});
assert.deepEqual(restoreSessionProgress({...afterRemoval,title:'数学第一章'},completedTaskForUndo,afterRemoval),{...completedTaskForUndo,title:'数学第一章'});
assert.equal(restoreSessionProgress({...afterRemoval,actual:40},completedTaskForUndo,afterRemoval),null);
assert.equal(restoreSessionProgress({...afterRemoval,status:'paused'},completedTaskForUndo,afterRemoval),null);

// Both clients can be offline for a study session. Use the same progress functions as the timer.
import {mergeStudySnapshots as desktopMerge} from '../electron/sync-merge.cjs';
import {mergeStudySnapshots as mobileMerge} from '../src/mobile/sync-merge.mjs';
import {rebaseStudyState} from '../src/lib/rebase.mjs';
const previous={habits:[{id:1,title:'阅读'}],habitLogs:[],settings:{learningProfile:{goal:'旧目标'}}};
const rebased=rebaseStudyState(previous,{...previous,habits:[...previous.habits,{id:2}]},
  {habits:[],habitLogs:[{id:3}],settings:{}});
assert.deepEqual(rebased.habits,[{id:2}]);
assert.deepEqual(rebased.habitLogs,[{id:3}]);
assert(!Object.hasOwn(rebased.settings,'learningProfile'));
const start={tasks:[todayInstance,tomorrowInstance],sessions:[]};
function record(snapshot,id,minutes){
  const [current,next]=snapshot.tasks;
  const session={id,taskId:current.id,minutes,taskProgressMinutes:taskProgressMinutes(current,minutes)};
  return {tasks:[applyTaskFocusMinutes(current,minutes),next],sessions:[...snapshot.sessions,session]};
}
const historical={tasks:[{...todayInstance,actual:15}],sessions:[{id:700,taskId:1,minutes:25}]};
const afterDelete={tasks:[removeTaskFocusMinutes(historical.tasks[0],historical.sessions[0])],sessions:[]};
for(const [base,a,b] of [[historical,historical,historical],[afterDelete,historical,afterDelete],[afterDelete,afterDelete,historical],[null,historical,null]]){
  assert.equal(desktopMerge(base,a,b).snapshot.tasks[0].actual,15,'legacy totals survive one-sided changes and first upload');
  if(base)assert.equal(rebaseStudyState(base,a,b).tasks[0].actual,15);
}
const common=record(start,100,40);
const left=record(common,101,20),right=record(common,102,15);
const deleted={tasks:[removeTaskFocusMinutes(common.tasks[0],common.sessions[0]),tomorrowInstance],sessions:[]};
for(const merge of [desktopMerge,mobileMerge]){
  for(const [base,a,b,actual,remaining] of [
    [start,common,record(start,103,25),65,85],
    [common,left,right,75,75],
    [common,deleted,right,15,135],
    [common,left,left,60,90],
    [start,record(start,104,80),record(start,105,70),150,0],
    [start,record(start,106,95),record(start,107,95),190,0],
  ]){
    for(const [first,second] of [[a,b],[b,a]]){
      const {conflicts,snapshot}=merge(base,first,second);
      assert.deepEqual(conflicts,[],'separate timer sessions require no manual merge');
      const [merged,tomorrow]=snapshot.tasks;
      assert.deepEqual([merged.actual,merged.remainingMinutes,merged.done],[actual,remaining,!remaining]);
      assert.deepEqual(tomorrow,tomorrowInstance);
      if(!remaining)assert.deepEqual([merged.status,merged.autoCompletedByFocus],['done',true]);
      assert.deepEqual(merge(snapshot,snapshot,snapshot).snapshot.tasks,snapshot.tasks);
      assert.deepEqual(rebaseStudyState(base,first,second).tasks,snapshot.tasks);
    }
  }
  const changed=structuredClone(left);
  changed.tasks[0].remainingMinutes=50;
  assert.deepEqual(merge(common,changed,right).conflicts.map(c=>c.key),['tasks:1:remainingMinutes']);
  assert.equal(merge(common,changed,right,{resolutions:{'tasks:1:remainingMinutes':'local'}}).snapshot.tasks[0].remainingMinutes,50);
  const manualBase={...common,tasks:[{...common.tasks[0],remainingMinutes:65},tomorrowInstance]};
  const edited=merge(manualBase,record(manualBase,108,30),record(manualBase,109,20));
  assert.equal(edited.snapshot.tasks[0].remainingMinutes,15,'keep earlier manual remaining estimate');
  const paused=record(start,110,80);
  paused.tasks[0].status='paused';
  const preserved=merge(start,paused,record(start,111,70)).snapshot.tasks[0];
  assert.deepEqual([preserved.status,preserved.done],['paused',false]);
}
console.log('PASS concurrent focus: unequal sessions, earlier credit, delete plus add, manual overrides, auto-completion and replay');
