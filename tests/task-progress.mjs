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
