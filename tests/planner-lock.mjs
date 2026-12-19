import assert from 'node:assert/strict';
import {taskDetails} from '../src/lib/task-details.mjs';
import {isTaskProtected} from '../src/lib/schedule-capacity.mjs';
import {rescheduleTasks} from '../src/lib/task-actions.mjs';
const task={id:1,title:'锁定数学',subject:'数学',minutes:30,due:'2026-11-05',priority:'中',locked:true};
assert.equal(taskDetails(task).locked,true);assert(isTaskProtected({sessions:[]},task));assert(rescheduleTasks([task],[1],'2026-11-06').error);assert.equal(taskDetails({...task,locked:false}).locked,undefined);
console.log('PASS planner explicit lock preservation and protected moves');
