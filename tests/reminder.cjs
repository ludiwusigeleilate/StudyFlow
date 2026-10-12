'use strict';
const assert = require('node:assert/strict');
const {
  DEFAULT, validTime, normalizeReminder, localDateKey, shouldFireReminder, reminderText, dueTitles,
} = require('../electron/reminder-core.cjs');

assert.equal(validTime('10:00'), true);
assert.equal(validTime('25:00'), false);
assert.equal(validTime('10:99'), false);
assert.equal(validTime('9:00'), false);

const normalized = normalizeReminder({
  enabled: false,
  time: '25:77',
  taskTitles: ['复习数据结构', 7, '背单词'],
  autoStart: true,
  taskSchedule: [{due:'2026-10-11',title:'计算机网络'}, {due:'2026-10-12',title:'链表刷题'}, {due:'bad',title:'不可用'}],
});
assert.equal(normalized.enabled, false);
assert.equal(normalized.time, '10:00');
assert.deepEqual(normalized.taskTitles, ['复习数据结构', '背单词']);
assert.equal(normalized.autoStart, true);
assert.equal(normalized.taskSchedule.length, 2);

const day = new Date(2026, 9, 11, 10, 0, 15);
assert.equal(localDateKey(day), '2026-10-11');
assert.equal(shouldFireReminder(DEFAULT, day), true);
assert.equal(shouldFireReminder({ ...DEFAULT, enabled: false }, day), false);
assert.equal(shouldFireReminder({ ...DEFAULT, lastFiredDate: '2026-10-11' }, day), false);
assert.equal(shouldFireReminder(DEFAULT, new Date(2026, 9, 11, 10, 1)), false);

assert.match(reminderText(['数学一', '英语阅读', '408', '政治']), /4 项待完成/);
assert.match(reminderText([]), /没有待完成任务/);
assert.deepEqual(dueTitles(normalized,day),['计算机网络']);
assert.deepEqual(dueTitles(normalized,new Date(2026,9,12,10,0)),['链表刷题']);

console.log('PASS desktop reminder: settings validation, 10:00 schedule, idempotency and task summary');
