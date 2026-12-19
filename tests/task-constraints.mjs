import assert from 'node:assert/strict';
import {taskConstraintError,dependencyError} from '../src/lib/task-constraints.mjs';
const a={id:1,title:'基础',due:'2026-11-05',start:'09:00',end:'10:00'},b={id:2,title:'练习',due:a.due,start:'10:10',end:'11:00',dependsOn:[1]};
assert.equal(taskConstraintError(b,[a,b]),'');assert(taskConstraintError({...b,start:'08:00'},[a,b]));assert(dependencyError({...a,dependsOn:[2]},[a,b]));assert(taskConstraintError({...b,deadline:'2026-11-04'},[a,b]));
console.log('PASS task constraints: dependency order, cycle, missing predecessor and deadline');

const {createTaskInstances}=await import('../src/lib/planner.mjs');
const {suggestOverdueRecovery}=await import('../src/lib/overdue-recovery.mjs');
const fields={title:'截止测试',subject:'数学',minutes:60,remainingMinutes:60,priority:'中',due:'2026-11-03',deadline:'2026-11-03'};
assert(createTaskInstances([],fields,'daily',2).error);
const now=new Date('2026-11-05T07:00:00'),state={tasks:[{...fields,id:1}],sessions:[],settings:{dailyBudget:240}};
assert.equal(suggestOverdueRecovery(state,{ids:[1],mode:'reschedule',date:'2026-11-05'},now).changes.length,0);
state.tasks[0].deadline='2026-11-10';
const split=suggestOverdueRecovery(state,{ids:[1],mode:'shrink',date:'2026-11-05',sessionMinutes:30},now);
assert.equal(split.changes[0].after.remainingMinutes+split.added[0].remainingMinutes,60);
console.log('PASS repeated deadline and split remaining-work conservation');
