#!/usr/bin/env node
// StudyFlow 小砚 · 口语回归集确定性运行器。
//
// 重要边界（与真实模型选工具分开报告）：
// - 本文件里的“模型”只有 fixture 中手写的 `simulatedModel.answers`（模拟模型选工具，非真实模型）。
//   运行器不读 .env、不调用真实模型、不访问网络，也没有任何关键词路由/自然语言解析。
// - 模型答案之后的所有环节都是真实程序：buildAssistantQuestion → LangGraph
//   (查询循环/校验反馈/待确认中断/过期检查) → previewAgentSchedule / previewWriteTool
//   → applyAssistantActions / applyWriteTool → undoAssistantActions / undoWriteTool。
// - 阶段 5 走真实纯函数链路（buildRollingPlan / applyRollingPlan / undoRollingPlan），
//   不经过模型，也不代表 StudyAI 页面已接入滚动规划入口。
// - 尚未实现/尚未集成的协议（当前只有阶段 4 的“同步差异重预览”）在 fixture 上标
//   pending / requires；它们只做只读“现状探测”，单独计入待实现，不冒充通过，也不触发
//   非零退出。只有已启用断言失败才 exitCode=1。
//
// 运行：node tests/agent-speech-regressions.mjs

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { initialState } from '../src/lib/initial-state.mjs';
import { createStudyAgentGraph } from '../src/lib/agent-graph.mjs';
import { createAgentCheckpointSaver } from '../src/lib/agent-checkpoint.mjs';
import * as assistantActions from '../src/lib/assistant-actions.mjs';
import { previewWriteTool, applyWriteTool, undoWriteTool } from '../src/lib/agent-write-tools.mjs';
import { runAgentTool } from '../src/lib/agent-tools.mjs';
import { validateWriteToolScope } from '../src/lib/agent-tool-scope.mjs';
import { scheduleVersion } from '../src/lib/plan-history.mjs';
import { localDay } from '../src/lib/planner.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DATASET_PATH = resolve(HERE, 'agent-speech-regressions.json');
const DATASET = JSON.parse(readFileSync(DATASET_PATH, 'utf8'));
let rollingPlan = null;
try { rollingPlan = await import('../src/lib/agent-rolling-plan.mjs'); } catch { rollingPlan = null; }
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sortedIds = values => [...values].sort((a, b) => a - b);
const lines = [];
const say = text => { lines.push(text); };
const pass = text => say('  ✓ ' + text);
const info = text => say('    ' + text);

// ── 能力开关 ────────────────────────────────────────────────────────────────
// 已落地能力用真实行为探测；未集成能力保持 false，对应 fixture 计入“待实现/待集成”。
// 集成后把 implemented 改为 true（或改为函数探测），并更新 fixture 的 pending / expected。
const CAPABILITIES = {
  'phase1.draft-revise': {
    label: '阶段 1 草稿续改（draft.mode=revise / retain）与 selector 排除项',
    implemented: () => typeof assistantActions.revalidateAssistantProposal === 'function'
      && typeof assistantActions.selectorMatchesTask === 'function',
    reason: '缺少 revalidateAssistantProposal / selectorMatchesTask；草稿续改与排除项尚未落地',
  },
  'phase2.conflict-alternatives': {
    label: '阶段 2 冲突解释与同日/次日候选时段（含点选重算）',
    implemented: () => typeof assistantActions.selectScheduleConflictCandidate === 'function' && typeof assistantActions.revalidateAssistantProposal === 'function',
    reason: '缺少 selectScheduleConflictCandidate；预览尚未返回冲突来源、候选时段与缺口',
  },
  'phase3.compose-same-id': {
    label: '阶段 3 同一 ID 多动作按最终差异合成',
    implemented: () => {
      try {
        const sample = initialState({ tasks: [{ id: 1, title: '数学', subject: '数学', due: '2026-11-04', minutes: 60, priority: '高', start: '08:00', end: '09:00', done: false }] }, '2026-11-03');
        const preview = assistantActions.previewAssistantActions(sample, { reply: '', actions: [{ type: 'move_tasks', ids: [1], date: '2026-11-05' }, { type: 'edit_times', ids: [1], mode: 'set', start: '09:00', end: '10:00' }] }, new Date(2026, 10, 3, 10, 0, 0));
        return preview.changes?.length === 1 && preview.changes[0].after.due === '2026-11-05' && preview.changes[0].after.start === '09:00';
      } catch { return false; }
    },
    reason: '同一 ID 在动作间/动作内仍被拒绝，或未按最终差异合成',
  },
  'phase3.swap-slots': {
    label: '阶段 3 同批换位不误报中间态冲突',
    implemented: () => {
      try {
        const sample = initialState({ tasks: [
          { id: 1, title: '数学', subject: '数学', due: '2026-11-04', minutes: 60, priority: '高', start: '08:00', end: '09:00', done: false },
          { id: 2, title: '英语', subject: '英语', due: '2026-11-04', minutes: 60, priority: '中', start: '19:00', end: '20:00', done: false },
        ] }, '2026-11-03');
        const preview = assistantActions.previewAssistantActions(sample, { reply: '', actions: [{ type: 'edit_times', ids: [1], mode: 'set', start: '19:00', end: '20:00' }, { type: 'edit_times', ids: [2], mode: 'set', start: '08:00', end: '09:00' }] }, new Date(2026, 10, 3, 10, 0, 0));
        return preview.changes?.length === 2 && !(preview.conflicts || []).length;
      } catch { return false; }
    },
    reason: '同批换位仍因中间态旧时段误报冲突',
  },
  'phase4.sync-diff-repreview': {
    label: '阶段 4 同步期间变化时展示差异并重算预览',
    implemented: true,
  },
  'phase5.rolling-plan': {
    label: '阶段 5 个性化滚动规划（剩余 110 / 次日 150 / 样本不足沿用）',
    implemented: () => !!(rollingPlan && typeof rollingPlan.buildRollingPlan === 'function' && typeof rollingPlan.applyRollingPlan === 'function' && typeof rollingPlan.undoRollingPlan === 'function'),
    reason: 'src/lib/agent-rolling-plan.mjs 尚未落地 buildRollingPlan/applyRollingPlan/undoRollingPlan 真实纯函数链路',
  },
};
function capability(name) {
  const cap = CAPABILITIES[name];
  if (!cap) return { implemented: false, label: name, reason: `未登记能力：${name}` };
  let implemented = false;
  try { implemented = typeof cap.implemented === 'function' ? cap.implemented() : !!cap.implemented; } catch { implemented = false; }
  return { implemented, label: cap.label, reason: cap.reason };
}

// ── 数据集自检：数量、字段、覆盖矩阵、必需示例 ─────────────────────────────
function validateDataset() {
  const meta = DATASET.meta || {};
  assert(Array.isArray(DATASET.phases) && DATASET.phases.length === 5, '数据集必须按阶段 1..5 分组');
  const ids = new Set();
  const counts = {};
  const coverage = {};
  const allRecords = [];
  for (const group of DATASET.phases) {
    const { phase, records } = group;
    assert(Number.isInteger(phase) && phase >= 1 && phase <= 5, '阶段号无效');
    assert(Array.isArray(records) && records.length >= 5, `阶段 ${phase} 至少需要 5 条口语回归`);
    counts[phase] = records.length;
    coverage[phase] = new Set();
    for (const record of records) {
      assert.equal(record.phase, phase, `${record.id}: phase 字段与分组不一致`);
      for (const key of ['id', 'phase', 'title', 'covers', 'today', 'fixture', 'history', 'request', 'expected']) {
        assert(Object.hasOwn(record, key), `${record.id}: 缺少字段 ${key}`);
      }
      assert(!ids.has(record.id), `重复的回归 ID：${record.id}`);
      ids.add(record.id);
      assert(Array.isArray(record.covers) && record.covers.length, `${record.id}: covers 不能为空`);
      for (const tag of record.covers) coverage[phase].add(tag);
      assert(typeof record.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(record.today), `${record.id}: today 必须为 YYYY-MM-DD`);
      assert(record.fixture && typeof record.fixture.ref === 'string' && record.fixture.description, `${record.id}: fixture 需要 ref 与 description`);
      assert(DATASET.fixtures?.[record.fixture.ref], `${record.id}: fixture ${record.fixture.ref} 不存在`);
      assert(Array.isArray(record.history), `${record.id}: history 必须为数组`);
      assert(typeof record.request === 'string' && record.request.trim(), `${record.id}: request 不能为空`);
      for (const field of ['toolSequence', 'taskIds', 'dateTime', 'followUp', 'previewOnly', 'readOnly', 'notes']) {
        assert(Object.hasOwn(record.expected || {}, field), `${record.id}: expected 缺少 ${field}`);
      }
      assert(typeof record.expected.notes === 'string' && record.expected.notes.trim(), `${record.id}: expected.notes 不能为空`);
      assert(Array.isArray(record.expected.toolSequence), `${record.id}: expected.toolSequence 必须为数组`);
      assert(Array.isArray(record.expected.taskIds), `${record.id}: expected.taskIds 必须为数组`);
      const turns = Array.isArray(record.turns) && record.turns.length ? record.turns : null;
      if (record.kind === 'rolling-plan') {
        assert(record.plan && typeof record.plan === 'object' && !Array.isArray(record.plan), `${record.id}: rolling-plan 记录需要 plan 选项（startDate/days）`);
        assert(record.checks && typeof record.checks === 'object', `${record.id}: rolling-plan 记录需要 checks`);
        assert.deepEqual(record.expected.toolSequence, ['buildRollingPlan'], `${record.id}: 阶段 5 真实纯函数链路为 buildRollingPlan，不经过模型选工具`);
        assert(!Object.hasOwn(record, 'simulatedModel'), `${record.id}: 阶段 5 纯函数链路不使用模拟模型答案（默认不调用模型）`);
      } else if (turns) {
        assert.equal(turns[0].request, record.request, `${record.id}: 顶层 request 应等于首轮 request`);
        if (turns[0].history !== undefined) assert(same(turns[0].history, record.history), `${record.id}: 顶层 history 应等于首轮 history`);
        for (const turn of turns) {
          if (turn.request !== undefined) {
            assert(typeof turn.request === 'string' && turn.request.trim(), `${record.id}: turn request 为空`);
            assert(turn.simulatedModel && Array.isArray(turn.simulatedModel.answers) && turn.simulatedModel.answers.length, `${record.id}: 每轮请求都要有 simulatedModel.answers`);
            assert(/模拟模型选工具/.test(turn.simulatedModel.label || ''), `${record.id}: simulatedModel 必须标明“模拟模型选工具”`);
          }
        }
        // toolSequence 必须与手写模拟答案一致（只是模拟模型选择，不代表真实模型准确率）。
        const sequence = turns.flatMap(turn => (turn.simulatedModel?.answers || []).flatMap(answer => (answer.actions || []).map(action => action.type === 'tool' ? action.tool : action.type === 'query' ? action.tool : action.type)));
        assert.deepEqual(record.expected.toolSequence, sequence, `${record.id}: expected.toolSequence 应等于模拟答案中选择的工具序列`);
      } else {
        assert(record.simulatedModel && Array.isArray(record.simulatedModel.answers) && record.simulatedModel.answers.length, `${record.id}: 单轮记录需要 simulatedModel.answers`);
        assert(/模拟模型选工具/.test(record.simulatedModel.label || ''), `${record.id}: simulatedModel 必须标明“模拟模型选工具”`);
        const sequence = record.simulatedModel.answers.flatMap(answer => (answer.actions || []).map(action => action.type === 'tool' ? action.tool : action.type === 'query' ? action.tool : action.type));
        assert.deepEqual(record.expected.toolSequence, sequence, `${record.id}: expected.toolSequence 应等于模拟答案中选择的工具序列`);
      }
      allRecords.push(record);
    }
    for (const tag of meta.coverageTags || []) assert(coverage[phase].has(tag), `阶段 ${phase} 缺少口语覆盖类型：${tag}`);
  }
  for (const required of meta.requiredExamples || []) {
    const record = allRecords.find(item => item.id === required.recordId);
    assert(record, `必需示例 ${required.key} 引用的记录 ${required.recordId} 不存在`);
    const text = [record.request, ...(record.turns || []).map(turn => turn.request || '')].join('\n');
    for (const phrase of required.mustContain || []) assert(text.includes(phrase), `必需示例 ${required.key} 缺少口语：“${phrase}”`);
    if (required.fixtureRef) assert.equal(record.fixture.ref, required.fixtureRef, `必需示例 ${required.key} 应使用 fixture ${required.fixtureRef}`);
  }
  return { counts, coverage, total: ids.size, allRecords };
}

// ── 与 src/pages/StudyAI.vue 同形的最小多轮流程适配 ─────────────────────────
// 只重建“把 pendingDraft/references 交给模型、持久化草稿、确认/撤销”的流程；
// 模型答案由 fixture 固定，其余全部是真函数。
function parseToday(today) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today);
  assert(match, `无效 today：${today}`);
  const now = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 10, 0, 0);
  assert.equal(localDay(now), today, `today 应按设备本地日期解析：${today}`);
  return now;
}
function fixtureState(record) {
  const definition = DATASET.fixtures[record.fixture.ref];
  return initialState(clone(definition.state || {}), record.today);
}
function pendingDraftPublic(draft) {
  const proposal = draft.proposal;
  const summary = task => ({ id: task.id, title: task.title, category: task.category || 'learning', subject: task.subject, due: task.due, minutes: task.minutes, start: task.start || '', end: task.end || '', status: task.status || 'pending' });
  if (proposal.request) {
    return {
      kind: 'tool', name: proposal.request.name, args: proposal.request.args,
      changes: (proposal.changes || []).map(change => ({ id: change.id, title: change.after?.title || change.before?.title, before: change.before && summary(change.before), after: change.after && summary(change.after) })),
    };
  }
  return {
    kind: 'schedule', actions: proposal.actions,
    changes: (proposal.changes || []).map(change => ({
      id: change.id, title: change.before?.title, subject: change.before?.subject || change.after?.subject,
      before: { due: change.before?.due, start: change.before?.start || '', end: change.before?.end || '', minutes: change.before?.minutes },
      after: { due: change.after?.due, start: change.after?.start || '', end: change.after?.end || '', minutes: change.after?.minutes },
    })),
    ...(proposal.timetable ? { timetable: { before: proposal.timetable.before, after: proposal.timetable.after } } : {}),
  };
}
function pendingDraftInternal(draft) {
  const proposal = draft.proposal;
  if (proposal.request) return { kind: 'tool', name: proposal.request.name, args: proposal.request.args, changes: proposal.changes || [] };
  return { kind: 'schedule', actions: proposal.actions || [], changes: proposal.changes || [], timetable: proposal.timetable || null };
}
function slimTask(item) {
  if (!item || typeof item !== 'object') return item;
  return Object.fromEntries(['id', 'taskId', 'title', 'subject', 'due', 'start', 'end', 'minutes', 'date', 'timingState', 'status', 'done'].filter(key => item[key] !== undefined).map(key => [key, item[key]]));
}
function lastQueryReference(queries, requestText) {
  // 与 StudyAI.vue 的 queryReference 同目的：给模型一个“上次查询快照”，区别于待确认草稿和已执行批次。
  const tools = queries.map(({ tool, args, result }) => {
    const base = { tool, args: args || {}, ok: result?.ok === true };
    if (!result?.ok) return { ...base, error: String(result?.error || '').slice(0, 300) };
    const data = result.data || {};
    if (Array.isArray(data.items)) return { ...base, matchedCount: data.matchedCount ?? data.items.length, items: data.items.slice(0, 200).map(slimTask) };
    if (Array.isArray(data.tasks)) return { ...base, matchedCount: data.matchedCount ?? data.tasks.length, items: data.tasks.slice(0, 200).map(slimTask) };
    if (Array.isArray(data.days)) return { ...base, days: data.days.slice(0, 14).map(day => ({ date: day.date, remaining: day.remaining, enabled: day.enabled })) };
    return base;
  });
  return { request: String(requestText || '').slice(0, 500), tools };
}
function lastExecutedReference(proposal) {
  // 与 StudyAI.vue 的 executedReference 同目的：确认后批次快照，不是待确认草稿。
  const changes = (proposal.changes || []).map(change => ({
    id: change.id, title: change.after?.title || change.before?.title,
    before: change.before && { due: change.before.due, start: change.before.start || '', end: change.before.end || '', minutes: change.before.minutes },
    after: change.after && { due: change.after.due, start: change.after.start || '', end: change.after.end || '', minutes: change.after.minutes },
  }));
  return { kind: proposal.request ? 'tool' : 'schedule', changes, ...(proposal.timetable ? { timetableChanged: true } : {}), ...(proposal.request ? { tool: proposal.request.name } : {}) };
}
const stripAudit = settings => {
  const clean = clone(settings || {});
  delete clean.agentToolRuns;
  delete clean.planHistory;
  return clean;
};
function assertTaskFields(tasks, expectedTasks, label) {
  const map = new Map(tasks.map(task => [task.id, task]));
  for (const [key, fields] of Object.entries(expectedTasks || {})) {
    const task = map.get(Number(key));
    assert(task, `${label}: 任务 ${key} 不存在`);
    for (const [field, value] of Object.entries(fields)) {
      assert.deepEqual(task[field], value, `${label}: 任务 ${key}.${field} 期望 ${JSON.stringify(value)}，实际 ${JSON.stringify(task[field])}`);
    }
  }
}
function assertQueries(expectedQueries, turn, label) {
  for (const wanted of expectedQueries) {
    const matches = turn.queries.filter(item => item.tool === wanted.tool && (!wanted.args || same(item.args, wanted.args)));
    assert(matches.length, `${label}: 未发现查询 ${wanted.tool} ${JSON.stringify(wanted.args || {})}`);
    const result = wanted.occurrence === 'first' ? matches[0] : matches.at(-1);
    assert.equal(result.result.ok, true, `${label}: 查询 ${wanted.tool} 应成功，实际 ${JSON.stringify(result.result.error || '')}`);
    const data = result.result.data || {};
    if (wanted.matchedCount !== undefined) assert.equal(data.matchedCount, wanted.matchedCount, `${label}: 查询 ${wanted.tool} matchedCount 应为 ${wanted.matchedCount}，实际 ${data.matchedCount}`);
    if (wanted.itemIds) assert.deepEqual(sortedIds((data.items || []).map(item => item.id)), sortedIds(wanted.itemIds), `${label}: 查询 ${wanted.tool} 命中任务 ID 不符`);
    if (wanted.items) {
      const map = new Map((data.items || []).map(item => [item.taskId, item]));
      for (const wantedItem of wanted.items) {
        const item = map.get(wantedItem.taskId);
        assert(item, `${label}: 查询 ${wanted.tool} 未返回任务 ${wantedItem.taskId}`);
        for (const [field, value] of Object.entries(wantedItem)) assert.deepEqual(item[field], value, `${label}: 任务 ${wantedItem.taskId}.${field} 期望 ${JSON.stringify(value)}，实际 ${JSON.stringify(item[field])}`);
      }
    }
  }
}

function assertContainsAll(values, expected, label) {
  const list = (values || []).map(String);
  for (const part of expected || []) assert(list.some(item => item.includes(part)), `${label}: 应包含“${part}”，实际 ${JSON.stringify(list).slice(0, 300)}`);
}

// 阶段 5：真实纯函数链路（buildRollingPlan / applyRollingPlan / undoRollingPlan）。
// 不经过模型，也不调用真实模型；fixture 的 checks 描述“复盘并安排未来七天”的期望。
async function runRollingPlanRecord(record) {
  assert(rollingPlan && typeof rollingPlan.buildRollingPlan === 'function' && typeof rollingPlan.applyRollingPlan === 'function' && typeof rollingPlan.undoRollingPlan === 'function',
    `${record.id}: src/lib/agent-rolling-plan.mjs 尚未提供 buildRollingPlan/applyRollingPlan/undoRollingPlan 真实纯函数链路`);
  const now = parseToday(record.today);
  const state = fixtureState(record);
  const original = clone(state);
  const checks = record.checks || {};
  const notes = [];
  let plan;
  try {
    plan = rollingPlan.buildRollingPlan(state, { ...(record.plan || {}), now });
  } catch (error) {
    throw Error(`buildRollingPlan 失败：${error.message}`);
  }
  assert(same(state, original), `${record.id}: buildRollingPlan 不得修改传入状态（只读取、只生成建议）`);
  if (checks.range) assert.deepEqual(plan.range, checks.range, `${record.id}: 规划范围不符`);
  if (checks.summaryIncludes) assertContainsAll([plan.summary || ''], checks.summaryIncludes, `${record.id}: plan.summary`);
  if (checks.assumptionsInclude) assertContainsAll(plan.assumptions, checks.assumptionsInclude, `${record.id}: plan.assumptions`);
  if (checks.sampleNotesInclude) assertContainsAll(plan.sampleNotes, checks.sampleNotesInclude, `${record.id}: plan.sampleNotes`);
  if (checks.reviewCounts) for (const [field, value] of Object.entries(checks.reviewCounts)) assert.equal(plan.review?.counts?.[field], value, `${record.id}: plan.review.counts.${field} 应为 ${value}，实际 ${plan.review?.counts?.[field]}`);
  if (checks.changeIds) assert.deepEqual(sortedIds((plan.changes || []).map(change => change.taskId)), sortedIds(checks.changeIds), `${record.id}: plan.changes 任务 ID 不符`);
  if (checks.exactChangeCount !== undefined) assert.equal(plan.changes.length, checks.exactChangeCount, `${record.id}: plan.changes 数量应为 ${checks.exactChangeCount}`);
  for (const wanted of checks.changes || []) {
    const change = (plan.changes || []).find(item => item.taskId === wanted.taskId);
    assert(change, `${record.id}: plan.changes 中没有任务 ${wanted.taskId}`);
    for (const [field, value] of Object.entries(wanted.before || {})) assert.deepEqual(change.before?.[field], value, `${record.id}: 任务 ${wanted.taskId}.before.${field} 期望 ${JSON.stringify(value)}，实际 ${JSON.stringify(change.before?.[field])}`);
    for (const [field, value] of Object.entries(wanted.after || {})) assert.deepEqual(change.after?.[field], value, `${record.id}: 任务 ${wanted.taskId}.after.${field} 期望 ${JSON.stringify(value)}，实际 ${JSON.stringify(change.after?.[field])}`);
    for (const key of wanted.absentAfterKeys || []) assert(!Object.hasOwn(change.after || {}, key), `${record.id}: 任务 ${wanted.taskId}.after 不应写入 ${key}`);
    for (const [field, values] of Object.entries(wanted.forbiddenAfterValues || {})) assert(!values.includes(change.after?.[field]), `${record.id}: 任务 ${wanted.taskId}.after.${field} 不得为 ${JSON.stringify(values)}，实际 ${JSON.stringify(change.after?.[field])}`);
    for (const field of ['from', 'due', 'fixed', 'changed', 'remainingMinutes']) if (wanted[field] !== undefined) assert.deepEqual(change[field], wanted[field], `${record.id}: 任务 ${wanted.taskId}.${field} 期望 ${JSON.stringify(wanted[field])}，实际 ${JSON.stringify(change[field])}`);
    for (const [field, value] of Object.entries(wanted.slot || {})) assert.deepEqual(change.slot?.[field], value, `${record.id}: 任务 ${wanted.taskId}.slot.${field} 期望 ${JSON.stringify(value)}，实际 ${JSON.stringify(change.slot?.[field])}`);
    for (const [field, value] of Object.entries(wanted.estimate || {})) assert.deepEqual(change.estimate?.[field], value, `${record.id}: 任务 ${wanted.taskId}.estimate.${field} 期望 ${JSON.stringify(value)}，实际 ${JSON.stringify(change.estimate?.[field])}`);
    for (const [field, value] of Object.entries(wanted.preserved || {})) assert.deepEqual(change.preserved?.[field], value, `${record.id}: 任务 ${wanted.taskId}.preserved.${field} 期望 ${JSON.stringify(value)}，实际 ${JSON.stringify(change.preserved?.[field])}`);
    if (wanted.reasonIncludes) assertContainsAll([change.reason || ''], wanted.reasonIncludes, `${record.id}: 任务 ${wanted.taskId}.reason`);
  }
  for (const wanted of checks.skipped || []) {
    const skipped = (plan.skipped || []).find(item => item.taskId === wanted.taskId);
    assert(skipped, `${record.id}: plan.skipped 中没有任务 ${wanted.taskId}`);
    if (wanted.code) assert.equal(skipped.code, wanted.code, `${record.id}: 跳过任务 ${wanted.taskId} 的 code 应为 ${wanted.code}，实际 ${skipped.code}`);
    if (wanted.reasonIncludes) assertContainsAll([skipped.reason || ''], wanted.reasonIncludes, `${record.id}: 跳过任务 ${wanted.taskId}.reason`);
  }
  notes.push(`真实纯函数 buildRollingPlan：范围 ${plan.range.startDate} 至 ${plan.range.endDate}（${plan.range.days} 天），建议 ${plan.changes.length} 项、跳过 ${plan.skipped.length} 项，未写入`);
  let applied = null;
  let undone = null;
  if (checks.apply) {
    applied = rollingPlan.applyRollingPlan(state, plan, { now });
    assert(same(state, original), `${record.id}: applyRollingPlan 不得修改入参状态`);
    if (checks.afterApply) {
      const map = new Map(applied.tasks.map(task => [task.id, task]));
      for (const [key, fields] of Object.entries(checks.afterApply.tasks || {})) {
        const task = map.get(Number(key));
        assert(task, `${record.id}: 应用后任务 ${key} 不存在`);
        for (const [field, value] of Object.entries(fields)) assert.deepEqual(task[field], value, `${record.id}: 应用后任务 ${key}.${field} 期望 ${JSON.stringify(value)}，实际 ${JSON.stringify(task[field])}`);
      }
      for (const [key, keys] of Object.entries(checks.afterApply.absentKeys || {})) {
        const task = map.get(Number(key));
        assert(task, `${record.id}: 应用后任务 ${key} 不存在`);
        for (const field of keys) assert(!Object.hasOwn(task, field), `${record.id}: 应用后任务 ${key} 不应写入 ${field}`);
      }
      for (const id of checks.afterApply.fixedTaskIds || []) {
        assert.deepEqual(map.get(id), original.tasks.find(task => task.id === id), `${record.id}: 固定任务 ${id} 应用后必须保持原样`);
      }
    }
    if (checks.sessionsPreserved !== false) assert.deepEqual(applied.sessions, original.sessions, `${record.id}: 既有专注历史必须原样保留`);
    notes.push(`真实 applyRollingPlan：已在 runner 模拟“用户确认”后整体应用（入参未变；专注记录保留）`);
    if (checks.undo) {
      undone = rollingPlan.undoRollingPlan(applied, plan);
      if (checks.undo.restored !== undefined) assert.equal(undone.restored, checks.undo.restored, `${record.id}: 撤销应恢复 ${checks.undo.restored} 项，实际 ${undone.restored}`);
      if (checks.undo.kept !== undefined) assert.equal(undone.kept, checks.undo.kept, `${record.id}: 撤销应保留 ${checks.undo.kept} 项，实际 ${undone.kept}`);
      assert(same(undone.tasks, original.tasks), `${record.id}: 撤销后任务应恢复初始状态`);
      notes.push(`真实 undoRollingPlan：恢复 ${undone.restored} 项、保留 ${undone.kept} 项，任务回到初始状态`);
    }
  }
  if (record.expected.finalPreviewCount !== undefined) assert.equal(plan.changes.length, record.expected.finalPreviewCount, `${record.id}: 最终预览数量应为 ${record.expected.finalPreviewCount}`);
  if (record.expected.finalPreviewIds) assert.deepEqual(sortedIds(plan.changes.map(change => change.taskId)), sortedIds(record.expected.finalPreviewIds), `${record.id}: 最终预览 ID 不符`);
  if (record.expected.undoRestored !== undefined) {
    assert(undone, `${record.id}: expected.undoRestored 需要 checks.apply + checks.undo`);
    assert.equal(undone.restored, record.expected.undoRestored, `${record.id}: 撤销恢复数应为 ${record.expected.undoRestored}`);
  }
  return { modelCalls: 0, notes };
}

async function runRecord(record) {
  if (record.kind === 'rolling-plan') return runRollingPlanRecord(record);
  const now = parseToday(record.today);
  const definition = DATASET.fixtures[record.fixture.ref];
  const persistent = (record.turns || []).some(turn => turn.restart || turn.externalChange) || !!record.externalChange;
  const ctx = {
    record, now, today: record.today,
    workspaceId: `speech-${record.id}`,
    state: fixtureState(record),
    original: null,
    draft: null, lastPreview: null, lastConfirmedProposal: null, lastUndo: null,
    undoStack: [], historyMessages: (record.history || []).map(message => ({ role: message.role, content: String(message.content || ''), actionStatus: '' })),
    conversationRefs: { lastQuery: null, lastExecuted: null },
    runs: new Map(), modelCalls: 0, modelCallLog: [], feedbacks: [], queryResults: [], commits: 0,
    requestSeq: 0, currentThreadId: null, lastTurnRunId: null, currentTurn: null,
  };
  ctx.original = clone(ctx.state);
  if (record.externalChange) applyExternalChange(ctx, record.externalChange);

  // 存档只在 restart/外部变更场景启用；其余用默认 MemorySaver。
  const storage = new Map();
  const workspacePrefix = ctx.workspaceId + ':';
  const storageApi = {
    get: threadId => storage.get(workspacePrefix + threadId) || null,
    put: (threadId, value) => { storage.set(workspacePrefix + threadId, value); },
    list: () => [...storage.entries()].filter(([key]) => key.startsWith(workspacePrefix)).map(([key, value]) => ({ threadId: key.slice(workspacePrefix.length), ...value })),
    delete: threadId => { storage.delete(workspacePrefix + threadId); },
  };
  function createGraph() {
    const dependencies = {
      loadContext: async (_request, graphState) => ctx.runs.get(graphState.runId)?.learning ?? null,
      askModel: async ({ runId, feedback }) => {
        const turn = ctx.runs.get(runId);
        assert(turn, `未登记的 runId：${runId}`);
        const answer = turn.answers[Math.min(turn.answerIndex, turn.answers.length - 1)];
        turn.answerIndex++;
        ctx.modelCalls++;
        ctx.modelCallLog.push({ runId, call: turn.answerIndex, feedback: feedback || '' });
        if (feedback) ctx.feedbacks.push({ runId, feedback });
        return { ok: true, answer: typeof answer === 'string' ? answer : JSON.stringify(answer) };
      },
      parseAnswer: assistantActions.parseAssistantAnswer,
      runReadTool: async (action, _context, graphState) => {
        const runId = graphState?.runId || ctx.lastTurnRunId;
        const turn = ctx.runs.get(runId);
        const result = runAgentTool(action.tool, action.args || {}, turn?.learning, { now: ctx.now });
        ctx.queryResults.push({ runId, tool: action.tool, args: action.args || {}, result });
        return result;
      },
      buildProposal: async (parsed, graphState) => {
        const turn = ctx.runs.get(graphState.runId);
        assert(turn, `未登记的 runId：${graphState.runId}`);
        const action = parsed.actions?.[0];
        if (action?.type === 'tool') {
          validateWriteToolScope(action, turn.learning);
          const requestId = `req-${++ctx.requestSeq}`;
          const idempotencyKey = `idem-${ctx.requestSeq}`;
          const preview = previewWriteTool(ctx.state, { name: action.tool, args: action.args || {}, requestId, idempotencyKey, workspaceId: ctx.workspaceId }, { workspaceId: ctx.workspaceId, now: ctx.now });
          turn.reply = parsed.reply;
          turn.toolPreview = preview;
          return preview;
        }
        if (action?.type === 'create_plan') throw new Error('create_plan 不在本确定性运行器范围（阶段 5 滚动规划另见 pending 项）');
        if (action?.type === 'organize_notes') throw new Error('organize_notes 不在本确定性运行器范围');
        const preview = assistantActions.previewAgentSchedule(ctx.state, parsed, turn.learning, ctx.now, { pendingDraft: turn.pendingDraft });
        turn.reply = parsed.reply;
        turn.schedulePreview = preview;
        return preview;
      },
      readCurrentVersion: async () => scheduleVersion(ctx.state),
      commit: async (proposal) => {
        // 只通过真实 apply 函数写入，且先算出全部 updates 再整体替换 ctx.state（失败零写入）。
        if (proposal?.request) {
          const result = applyWriteTool(ctx.state, proposal, { workspaceId: ctx.workspaceId, requestId: proposal.request.requestId, confirmed: true, now: ctx.now });
          ctx.state = { ...ctx.state, ...result.updates };
          ctx.commits++;
          ctx.undoStack.push({ kind: 'tool', proposal });
          ctx.lastConfirmedProposal = proposal;
          return { message: `已确认保存工具修改（${proposal.request.name}）` };
        }
        const updates = assistantActions.applyAssistantActions(ctx.state, proposal, ctx.now);
        ctx.state = { ...ctx.state, ...updates };
        ctx.commits++;
        ctx.undoStack.push({ kind: 'schedule', proposal });
        ctx.lastConfirmedProposal = proposal;
        return { message: `已应用 ${proposal.changes?.length || 0} 项任务调整${proposal.timetable ? '和课表更新' : ''}` };
      },
    };
    if (persistent) return createStudyAgentGraph(dependencies, { checkpointer: createAgentCheckpointSaver({ storage: storageApi, workspaceId: ctx.workspaceId, now: () => ctx.now.getTime() }) });
    return createStudyAgentGraph(dependencies);
  }
  ctx.graph = createGraph();
  ctx.createGraph = () => { ctx.graph = createGraph(); return ctx.graph; };

  const turns = Array.isArray(record.turns) && record.turns.length ? record.turns : [
    { request: record.request, simulatedModel: record.simulatedModel, expected: record.expected },
    ...(record.confirm ? [{ confirm: true, expected: { outcome: 'confirmed', commitIncrement: 1, ...(record.afterConfirm ? { afterConfirm: record.afterConfirm } : {}) } }] : []),
    ...(record.undo ? [{ undo: true, expected: { outcome: 'undone', tasksMatchOriginal: true, ...(record.undoExpected || {}) } }] : []),
  ];

  const notes = [];
  let turnIndex = 0;
  for (const step of turns) {
    turnIndex++;
    const label = `${record.id} · 步骤 ${turnIndex}`;
    if (step.externalChange) applyExternalChange(ctx, step.externalChange);
    if (step.confirm) {
      assert(ctx.draft, `${label}: 没有待确认草稿可确认`);
      const threadId = ctx.draft.threadId;
      const stateBefore = clone(ctx.state);
      const commitsBefore = ctx.commits;
      const undoBefore = ctx.undoStack.length;
      if(step.expected?.outcome==='stale_diff_repreview'){
        const fresh=assistantActions.revalidateAssistantProposal(ctx.state,ctx.draft.proposal,ctx.now);
        assert.equal(fresh.changes[0].after.start,'09:10');
        assert.equal(fresh.changes[0].after.end,'10:10');
        assert.equal(ctx.commits,commitsBefore);
        assert(same(ctx.state,stateBefore));
        await ctx.graph.updateState(ctx.graph.configFor(threadId),{proposal:fresh,baselineVersion:scheduleVersion(ctx.state)});
        ctx.draft={...ctx.draft,proposal:fresh};
        continue;
      }
      let res;
      try { res = await ctx.graph.approve(threadId); } catch (error) { res = { error: error.message, phase: 'failed' }; }
      const exp = step.expected || {};
      const stale = res.error || res.phase === 'stale' || res.phase === 'failed';
      if (stale) {
        assert(exp.outcome === 'stale' || exp.outcome === 'failed', `${label}: 确认意外失败：${res.error || res.phase}`);
        if (exp.errorIncludes) assert(String(res.error || '').includes(exp.errorIncludes), `${label}: 错误应包含“${exp.errorIncludes}”，实际：${res.error || '(无)'}`);
        if (exp.outcome === 'stale') {
          assert.equal(ctx.commits, commitsBefore, `${label}: 过期预览不得写入`);
          assert(same(ctx.state, stateBefore), `${label}: 过期确认不得改变任务/课表`);
        }
        if (exp.outcome === 'failed') {
          assert.equal(ctx.commits, commitsBefore, `${label}: 确认失败不得写入`);
          assert(same(ctx.state, stateBefore), `${label}: 确认失败不得改变任务/课表`);
        }
        const failedDraft = ctx.draft;
        if (failedDraft?.historyIndex !== undefined) ctx.historyMessages[failedDraft.historyIndex].actionStatus = '已取消，未应用';
        ctx.draft = null;
        if (exp.draftCleared !== false) assert.equal(ctx.draft, null, `${label}: 过期/失败后草稿应失效`);
        await ctx.graph.clear(threadId).catch(() => {});
        const applied = { outcome: exp.outcome || 'stale', error: String(res.error || ''), commits: ctx.commits, tasks: ctx.state.tasks.length };
        notes.push(`${label}: ${applied.outcome}${applied.error ? '（' + applied.error + '）' : ''}，提交 ${applied.commits} 次，任务 ${applied.tasks} 项`);
        if (exp.afterConfirm) assertAppliedFields(exp.afterConfirm, ctx, label);
        continue;
      }
      // 成功确认：claims/写入核对。
      assert.equal(ctx.commits, commitsBefore + 1, `${label}: 一次确认应只提交一次`);
      assert.equal(ctx.undoStack.length, undoBefore + 1, `${label}: 应生成一个可撤销批次`);
      const draftRecord = ctx.draft;
      if (draftRecord?.historyIndex !== undefined) ctx.historyMessages[draftRecord.historyIndex].actionStatus = '已确认应用';
      ctx.draft = null;
      ctx.conversationRefs = { lastQuery: null, lastExecuted: lastExecutedReference(ctx.lastConfirmedProposal) };
      await ctx.graph.clear(threadId).catch(() => {});
      if (exp.commitIncrement !== undefined) assert.equal(exp.commitIncrement, 1, `${label}: 成功确认 commitIncrement 应为 1`);
      assertAppliedFields(exp, ctx, label);
      notes.push(`${label}: 已确认，提交 ${ctx.commits} 次，任务 ${ctx.state.tasks.length} 项`);
      continue;
    }
    if (step.selectCandidate) {
      // 阶段 2 候选点选：与 StudyAI.vue 的 chooseConflictCandidate 同流程——
      // 真实 selectScheduleConflictCandidate 重新核对，并同步更新图检查点里的 proposal。
      const label = `${record.id} · 步骤 ${turnIndex}`;
      assert(ctx.draft, `${label}: 没有带冲突的待确认草稿`);
      const current = ctx.draft.proposal;
      assert(Array.isArray(current.conflicts) && current.conflicts.length, `${label}: 当前预览没有待选冲突`);
      const conflictIndex = step.selectCandidate.conflictIndex ?? 0;
      const conflict = current.conflicts[conflictIndex];
      assert(conflict, `${label}: 冲突索引 ${conflictIndex} 不存在`);
      const candidate = step.selectCandidate.candidate ?? conflict.candidates?.[step.selectCandidate.candidateIndex ?? 0];
      assert(candidate, `${label}: 候选时段不存在`);
      const stateBefore = clone(ctx.state);
      const selected = assistantActions.selectScheduleConflictCandidate(ctx.state, current, conflictIndex, candidate, ctx.now);
      assert(same(ctx.state, stateBefore), `${label}: 点选候选不得直接写入任务`);
      ctx.draft = { ...ctx.draft, proposal: selected };
      ctx.lastPreview = selected;
      if (ctx.draft.threadId) await ctx.graph.updateState(ctx.graph.configFor(ctx.draft.threadId), { proposal: selected });
      const pseudo = { preview: selected, beforeState: stateBefore, reply: selected.reply, res: { phase: 'awaiting_confirmation' } };
      assertPreview(step.expected?.preview || {}, ctx, pseudo, label);
      if (step.expected?.replyIncludes) for (const part of step.expected.replyIncludes) assert(String(selected.reply || '').includes(part), `${label}: 答复应包含“${part}”，实际：${String(selected.reply || '').slice(0, 160)}`);
      if (step.expected?.conflicts) assertConflicts(step.expected.conflicts, selected, label);
      notes.push(`${label}: 点选冲突 ${conflictIndex + 1} 的候选 ${candidate.date} ${candidate.start}–${candidate.end} → 重新核对 ${selected.changes?.length || 0} 项，未写入`);
      continue;
    }
    if (step.undo) {
      assert(ctx.undoStack.length, `${label}: 没有可撤销的助手调整`);
      const entry = ctx.undoStack.pop();
      let result;
      if (entry.kind === 'tool') result = undoWriteTool(ctx.state, entry.proposal, { now: ctx.now });
      else result = assistantActions.undoAssistantActions(ctx.state, entry.proposal);
      if (result.updates && Object.keys(result.updates).length) ctx.state = { ...ctx.state, ...result.updates };
      ctx.lastUndo = { restored: result.restored, kept: result.kept, kind: entry.kind };
      ctx.conversationRefs = { lastQuery: null, lastExecuted: null };
      const exp = step.expected || {};
      if (exp.restored !== undefined) assert.equal(result.restored, exp.restored, `${label}: 撤销应恢复 ${exp.restored} 项，实际 ${result.restored}`);
      if (exp.kept !== undefined) assert.equal(result.kept, exp.kept, `${label}: 撤销应保留 ${exp.kept} 项，实际 ${result.kept}`);
      if (exp.tasksMatchOriginal !== false) assert(same(ctx.state.tasks, ctx.original.tasks), `${label}: 撤销后任务应与初始状态完全一致`);
      if (exp.tasks) assertTaskFields(ctx.state.tasks, exp.tasks, label);
      assert(same(stripAudit(ctx.state.settings), stripAudit(ctx.original.settings)), `${label}: 撤销后课表/设置应恢复（忽略审计记录）`);
      const lastMessage = [...ctx.historyMessages].reverse().find(message => message.role === 'assistant' && message.actionStatus === '已确认应用');
      if (lastMessage) lastMessage.actionStatus = '已撤销';
      notes.push(`${label}: 已撤销，恢复 ${result.restored} 项，保留 ${result.kept} 项`);
      continue;
    }
    if (step.restart) {
      const threadId = ctx.currentThreadId;
      assert(threadId, `${label}: 没有可恢复的待确认线程`);
      const exp = step.expected || {};
      const oldPending = await ctx.graph.listPending();
      assert.equal(oldPending.length, exp.pendingCount ?? 1, `${label}: 重启前应只有当前一条待确认检查点，实际 ${oldPending.length}`);
      const before = clone(ctx.draft.proposal);
      ctx.createGraph();
      const snapshot = await ctx.graph.getState(ctx.graph.configFor(threadId));
      assert.equal(snapshot.values?.phase, 'awaiting_confirmation', `${label}: 重启后应从检查点恢复到待确认`);
      const restored = snapshot.values.proposal;
      assert(restored && Array.isArray(restored.changes), `${label}: 重启后检查点缺少 proposal.changes`);
      assert.deepEqual(restored.changes.map(change => change.id), before.changes.map(change => change.id), `${label}: 重启后预览任务 ID 应与重启前一致`);
      assert(same(restored.changes.map(change => change.after), before.changes.map(change => change.after)), `${label}: 重启后预览新值应与重启前一致`);
      assert(same(ctx.state, ctx.original), `${label}: 重启恢复不得写入任何任务`);
      if (exp.previewCount !== undefined) assert.equal(restored.changes.length, exp.previewCount, `${label}: 重启后预览数量不符`);
      if (exp.previewIds) assert.deepEqual(sortedIds(restored.changes.map(change => change.id)), sortedIds(exp.previewIds), `${label}: 重启后预览 ID 不符`);
      notes.push(`${label}: 检查点恢复 ${restored.changes.length} 项预览（未写入）`);
      continue;
    }
    // 请求步骤
    const request = step.request;
    assert(typeof request === 'string' && request.trim(), `${label}: request 为空`);
    const model = step.simulatedModel;
    assert(model && Array.isArray(model.answers) && model.answers.length, `${label}: 缺少 simulatedModel.answers`);
    assert(/模拟模型选工具/.test(model.label || ''), `${label}: 必须明确标注“模拟模型选工具（非真实模型）”`);
    if (Array.isArray(step.history)) ctx.historyMessages = step.history.map(message => ({ role: message.role, content: String(message.content || ''), actionStatus: '' }));
    const history = ctx.historyMessages.map(message => message.role === 'user' ? { role: 'user', content: message.content } : { role: 'assistant', content: message.content + (message.actionStatus ? `\n[调整状态：${message.actionStatus}]` : '') });
    const publicDraft = ctx.draft ? pendingDraftPublic(ctx.draft) : null;
    const internalDraft = ctx.draft ? pendingDraftInternal(ctx.draft) : null;
    const references = {};
    if (publicDraft) references.pendingDraft = publicDraft;
    if (ctx.conversationRefs.lastQuery) references.lastQuery = clone(ctx.conversationRefs.lastQuery);
    if (ctx.conversationRefs.lastExecuted) references.lastExecuted = clone(ctx.conversationRefs.lastExecuted);
    const scopedRequest = ctx.draft
      ? (`当前有一份待确认草稿。请判断本轮是修改草稿还是提出新问题；修改时只改变明确指定的内容并重新列出完整预览，提出新问题时直接回答并保留原草稿。原需求：${String(ctx.draft.original || '').slice(0, 500)}\n本轮消息：${request}`).slice(0, 8000)
      : request;
    const questionData = JSON.parse(assistantActions.buildAssistantQuestion(ctx.state, scopedRequest, { includeContext: true, history, hasImages: false, references: Object.keys(references).length ? references : null }, ctx.now));
    if (publicDraft) questionData.pendingDraft = publicDraft;
    const runId = `${record.id}-turn-${turnIndex}`;
    const turn = {
      runId, request, scopedRequest, learning: questionData.learning, pendingDraft: internalDraft,
      answers: model.answers, answerIndex: 0, reply: null, preview: null, queries: [], references: Object.keys(references), modelCalls: 0, feedbacks: [],
    };
    ctx.runs.set(runId, turn);
    ctx.lastTurnRunId = runId;
    ctx.currentThreadId = runId;
    const stateBefore = clone(ctx.state);
    const commitsBefore = ctx.commits;
    const draftBefore = ctx.draft ? clone(ctx.draft.proposal) : null;
    turn.beforeState = stateBefore;
    turn.beforeDraft = draftBefore;
    let res;
    try {
      res = await ctx.graph.invoke({ runId, request: scopedRequest, history: questionData.history, skill: '', baselineVersion: scheduleVersion(ctx.state), profileVersion: '' }, ctx.graph.configFor(runId));
    } catch (error) {
      res = { error: error.message, phase: 'failed' };
    }
    const proposal = res.phase === 'awaiting_confirmation' ? res.proposal : null;
    const reply = proposal?.reply ?? res.result?.reply ?? turn.reply ?? '';
    turn.res = res;
    turn.preview = proposal;
    turn.reply = reply;
    turn.queries = ctx.queryResults.filter(query => query.runId === runId);
    turn.modelCalls = ctx.modelCallLog.filter(call => call.runId === runId).length;
    turn.feedbacks = ctx.feedbacks.filter(item => item.runId === runId).map(item => item.feedback);
    turn.afterDraft = ctx.draft ? clone(ctx.draft.proposal) : null;
    // 任何请求步骤在确认前都不得改变任务、课表或设置（预览/查询/失败/追问）。
    assert(same(ctx.state, stateBefore), `${label}: 确认前不得写入学习数据`);
    assert.equal(ctx.commits, commitsBefore, `${label}: 确认前不得提交保存`);
    if (proposal) {
      if (ctx.draft && ctx.draft.threadId !== runId) {
        if (ctx.draft.historyIndex !== undefined) ctx.historyMessages[ctx.draft.historyIndex].actionStatus = '已被新预览替换';
        await ctx.graph.reject(ctx.draft.threadId).catch(() => {});
      }
      ctx.lastPreview = proposal;
      ctx.lastTurnRunId = runId;
    }
    if (turn.queries.length) ctx.conversationRefs = { ...ctx.conversationRefs, lastQuery: lastQueryReference(turn.queries, scopedRequest) };
    ctx.historyMessages.push({ role: 'user', content: request, actionStatus: '' });
    if (proposal || reply || res.phase === 'finished') {
      ctx.historyMessages.push({ role: 'assistant', content: reply, actionStatus: proposal ? '尚未应用' : '' });
      if (proposal) ctx.draft = { proposal, original: ctx.draft?.original || request, threadId: runId, historyIndex: ctx.historyMessages.length - 1 };
    }
    // 校验本轮预期
    assertRequestExpectation(step.expected || {}, ctx, turn, label);
    const summary = proposal
      ? (proposal.conflicts?.length ? `冲突 ${proposal.conflicts.length} 项、${proposal.changes.length} 项变更（待选候选/未写入）` : `预览 ${proposal.changes.length} 项，未写入`)
      : res.phase === 'finished' ? '只读回答，未写入' : `未生成预览（${res.phase}${res.error ? '：' + res.error : ''}）`;
    notes.push(`${label}: ${summary}${turn.modelCalls > 1 ? `，模型重试 ${turn.modelCalls} 次` : ''}`);
  }

  assertSummary(record.expected, ctx, record);
  return { ctx, notes };
}

function applyExternalChange(ctx, change) {
  // 模拟“另一个窗口/同步”在本机确认前修改了日程。仅用于阶段 4 过期预览/差异场景。
  if (Array.isArray(change.addTasks)) ctx.state = { ...ctx.state, tasks: [...ctx.state.tasks, ...clone(change.addTasks)] };
  if (change.updateTasks && typeof change.updateTasks === 'object') {
    ctx.state = { ...ctx.state, tasks: ctx.state.tasks.map(task => change.updateTasks[task.id] ? { ...task, ...clone(change.updateTasks[task.id]) } : task) };
  }
  if (change.timetable) ctx.state = { ...ctx.state, settings: { ...ctx.state.settings, studyTimetable: clone(change.timetable) } };
}

function assertConflicts(exp, proposal, label) {
  const conflicts = proposal.conflicts || [];
  if (exp.count !== undefined) assert.equal(conflicts.length, exp.count, `${label}: 冲突数量应为 ${exp.count}，实际 ${conflicts.length}`);
  for (const wanted of exp.items || []) {
    const conflict = conflicts[wanted.index ?? 0];
    assert(conflict, `${label}: 缺少冲突条目 ${wanted.index ?? 0}`);
    for (const field of ['taskId', 'title', 'code', 'allowNextDay', 'blockId']) if (wanted[field] !== undefined) assert.deepEqual(conflict[field], wanted[field], `${label}: 冲突.${field} 期望 ${JSON.stringify(wanted[field])}，实际 ${JSON.stringify(conflict[field])}`);
    if (wanted.reasonIncludes) for (const part of wanted.reasonIncludes) assert(String(conflict.reason || '').includes(part), `${label}: 冲突原因应包含“${part}”，实际：${conflict.reason}`);
    for (const field of ['original', 'requested']) if (wanted[field]) for (const [key, value] of Object.entries(wanted[field])) assert.deepEqual(conflict[field]?.[key], value, `${label}: 冲突.${field}.${key} 期望 ${JSON.stringify(value)}，实际 ${JSON.stringify(conflict[field]?.[key])}`);
    if (wanted.sources) {
      assert(Array.isArray(conflict.sources), `${label}: 冲突缺少 sources`);
      for (const [index, source] of wanted.sources.entries()) {
        const actual = conflict.sources[index];
        assert(actual, `${label}: 缺少第 ${index + 1} 个冲突来源`);
        for (const [key, value] of Object.entries(source)) {
          if (key === 'reasonIncludes') continue;
          assert.deepEqual(actual[key], value, `${label}: 冲突来源 ${index + 1}.${key} 期望 ${JSON.stringify(value)}，实际 ${JSON.stringify(actual[key])}`);
        }
        if (source.reasonIncludes) for (const part of source.reasonIncludes) assert(String(actual.reason || '').includes(part), `${label}: 冲突来源原因应包含“${part}”`);
      }
    }
    if (wanted.candidateCount !== undefined) assert.equal((conflict.candidates || []).length, wanted.candidateCount, `${label}: 候选数量应为 ${wanted.candidateCount}，实际 ${(conflict.candidates || []).length}`);
    if (wanted.candidates) {
      for (const [index, candidate] of wanted.candidates.entries()) {
        const actual = conflict.candidates?.[index];
        assert(actual, `${label}: 缺少第 ${index + 1} 个候选时段`);
        for (const [key, value] of Object.entries(candidate)) assert.deepEqual(actual[key], value, `${label}: 候选 ${index + 1}.${key} 期望 ${JSON.stringify(value)}，实际 ${JSON.stringify(actual[key])}`);
      }
    }
    if (wanted.shortage === null) assert.equal(conflict.shortage, null, `${label}: 不应有 shortage`);
    if (wanted.shortage && typeof wanted.shortage === 'object') {
      assert(conflict.shortage && typeof conflict.shortage === 'object', `${label}: 应给出 shortage 缺口说明`);
      for (const [key, value] of Object.entries(wanted.shortage)) {
        if (key === 'reasonIncludes') continue;
        assert.deepEqual(conflict.shortage[key], value, `${label}: shortage.${key} 期望 ${JSON.stringify(value)}，实际 ${JSON.stringify(conflict.shortage[key])}`);
      }
      if (wanted.shortage.reasonIncludes) for (const part of wanted.shortage.reasonIncludes) assert(String(conflict.shortage.reason || '').includes(part), `${label}: shortage.reason 应包含“${part}”，实际：${conflict.shortage.reason}`);
    }
  }
}

function assertPreview(exp, ctx, turn, label) {
  const proposal = turn.preview;
  assert(proposal, `${label}: 预期生成待确认预览，实际 phase=${turn.res?.phase}${turn.res?.error ? '，错误：' + turn.res.error : ''}`);
  const changes = proposal.changes || [];
  if (exp.count !== undefined) assert.equal(changes.length, exp.count, `${label}: 预览数量应为 ${exp.count}，实际 ${changes.length}`);
  if (exp.ids) assert.deepEqual(sortedIds(changes.map(change => change.id)), sortedIds(exp.ids), `${label}: 预览任务 ID 不符`);
  if (exp.tool !== undefined) assert.equal(proposal.request?.name, exp.tool, `${label}: 应为工具 ${exp.tool} 的预览，实际 ${proposal.request?.name || '(无)'}`);
  if (exp.toolArgs) for (const [field, value] of Object.entries(exp.toolArgs)) assert.deepEqual(proposal.request?.args?.[field], value, `${label}: 工具参数 ${field} 不符`);
  if (exp.actionTypes) assert.deepEqual((proposal.actions || []).map(action => action.type), exp.actionTypes, `${label}: 预览 action 类型不符`);
  if (exp.actionCount !== undefined) assert.equal((proposal.actions || []).length, exp.actionCount, `${label}: 预览 action 数量应为 ${exp.actionCount}`);
  if (exp.changes) {
    for (const wanted of exp.changes) {
      const change = changes.find(item => item.id === wanted.id);
      assert(change, `${label}: 预览中没有任务 ${wanted.id} 的调整`);
      for (const field of ['due', 'start', 'end', 'minutes']) {
        if (Object.hasOwn(wanted, field)) assert.equal(change.after[field], wanted[field], `${label}: 任务 ${wanted.id}.${field} 应为 ${JSON.stringify(wanted[field])}，实际 ${JSON.stringify(change.after[field])}`);
      }
      const beforeTask = turn.beforeState.tasks.find(task => task.id === wanted.id);
      assert(beforeTask, `${label}: 任务 ${wanted.id} 不在本轮前状态`);
      assert.deepEqual(change.before, beforeTask, `${label}: change.before 必须是本轮前真实任务（对比原始数据，而非上一版预览）`);
    }
    if (exp.onlyListed !== false) assert.equal(changes.length, exp.changes.length, `${label}: 实际变更项数 ${changes.length} 与逐项断言 ${exp.changes.length} 不一致（防止多改/漏改）`);
  }
  if (exp.dueRange) {
    const dues = changes.map(change => change.after.due).filter(Boolean).sort();
    assert.equal(dues[0], exp.dueRange.first, `${label}: 预览最早日期应为 ${exp.dueRange.first}`);
    assert.equal(dues.at(-1), exp.dueRange.last, `${label}: 预览最晚日期应为 ${exp.dueRange.last}`);
  }
  if (exp.tasksPerDue !== undefined) {
    const groups = new Map();
    for (const change of changes) groups.set(change.after.due, (groups.get(change.after.due) || 0) + 1);
    for (const [date, count] of groups) assert.equal(count, exp.tasksPerDue, `${label}: ${date} 应展开 ${exp.tasksPerDue} 项，实际 ${count}`);
  }
  if (exp.minutesBySubject) {
    for (const [subject, minutes] of Object.entries(exp.minutesBySubject)) {
      const values = [...new Set(changes.filter(change => change.after.subject === subject).map(change => change.after.minutes))].sort((a, b) => a - b);
      assert.deepEqual(values, [minutes], `${label}: 预览中 ${subject} 任务时长应均为 ${minutes}，实际 ${JSON.stringify(values)}`);
    }
  }
  if (exp.subjects) {
    const subjects = [...new Set(changes.map(change => change.after.subject))].sort();
    assert.deepEqual(subjects, [...exp.subjects].sort(), `${label}: 预览科目集合应为 ${JSON.stringify(exp.subjects)}，实际 ${JSON.stringify(subjects)}`);
  }
  if (exp.conflicts) assertConflicts(exp.conflicts, proposal, label);
  if (exp.unchangedIds) for (const id of exp.unchangedIds) assert(!changes.some(change => change.id === id), `${label}: 任务 ${id} 不应被改动`);
  if (exp.replyIncludes) for (const part of exp.replyIncludes) assert(String(turn.reply || '').includes(part), `${label}: 答复应包含“${part}”，实际：${String(turn.reply || '').slice(0, 160)}`);
}

function assertRequestExpectation(exp, ctx, turn, label) {
  const res = turn.res || {};
  if (exp.outcome === 'preview') {
    assert.equal(res.phase, 'awaiting_confirmation', `${label}: 应停在待确认，实际 ${res.phase}${res.error ? '（' + res.error + '）' : ''}`);
    assert(turn.preview, `${label}: 缺少预览`);
  } else if (exp.outcome === 'read_only' || exp.outcome === 'follow_up') {
    assert.equal(res.phase, 'finished', `${label}: 应为只读/追问答复，实际 ${res.phase}${res.error ? '（' + res.error + '）' : ''}`);
    assert.equal(turn.preview, null, `${label}: 只读/追问不得生成写入预览`);
    assert.equal((res.result?.actions || []).length, 0, `${label}: 只读/追问 actions 应为空`);
    assert(String(turn.reply || '').trim().length > 0, `${label}: 只读/追问应有文字答复`);
  } else if (exp.outcome === 'failed') {
    assert.equal(res.phase, 'failed', `${label}: 应校验失败，实际 ${res.phase}`);
    assert(String(res.error || '').length > 0, `${label}: 失败应给出具体原因`);
  }
  if (exp.phase) assert.equal(res.phase, exp.phase, `${label}: phase 应为 ${exp.phase}，实际 ${res.phase}`);
  if (exp.errorIncludes) assert(String(res.error || '').includes(exp.errorIncludes), `${label}: 错误应包含“${exp.errorIncludes}”，实际：${res.error || '(无)'}`);
  if (exp.followUp === true) {
    const needsChoice = !!turn.preview && (turn.preview.conflicts || []).length > 0;
    if (needsChoice) {
      // “需要用户选择候选”也是一种追问/待决策：停在待确认，不写入；确认必须等用户点选候选。
      assert.equal(res.phase, 'awaiting_confirmation', `${label}: 冲突候选应停在待确认`);
      assert(String(turn.reply || '').trim().length > 0, `${label}: 冲突候选应有说明文字`);
      assert.equal((turn.preview.changes || []).length, 0, `${label}: 未选候选前不应出现已计算变更`);
    } else {
      assert.equal(turn.preview, null, `${label}: 应追问而不是直接改`);
      assert.equal(res.phase, 'finished', `${label}: 追问应结束本轮而不写入`);
      assert(String(turn.reply || '').trim().length > 0, `${label}: 追问应有文字`);
    }
  }
  if (exp.preview) assertPreview(exp.preview, ctx, turn, label);
  if (exp.queries) assertQueries(exp.queries, turn, label);
  if (exp.references) for (const ref of exp.references) assert(turn.references.includes(ref), `${label}: 送给模型的结构化引用应包含 ${ref}，实际 ${JSON.stringify(turn.references)}`);
  if (exp.modelCalls !== undefined) assert.equal(turn.modelCalls, exp.modelCalls, `${label}: 模拟模型调用次数应为 ${exp.modelCalls}，实际 ${turn.modelCalls}`);
  if (exp.feedbackIncludes) for (const part of exp.feedbackIncludes) assert(turn.feedbacks.some(feedback => String(feedback).includes(part)), `${label}: 校验反馈应包含“${part}”，实际 ${JSON.stringify(turn.feedbacks)}`);
  if (exp.replyIncludes) for (const part of exp.replyIncludes) assert(String(turn.reply || '').includes(part), `${label}: 答复应包含“${part}”，实际：${String(turn.reply || '').slice(0, 160)}`);
  if (exp.draftPreserved !== undefined) {
    const after = ctx.draft ? clone(ctx.draft.proposal) : null;
    assert.equal(same(turn.beforeDraft, after), exp.draftPreserved, `${label}: 草稿${exp.draftPreserved ? '应保持不动' : '应已变化'}`);
  }
  if (exp.unchangedTaskIds) for (const id of exp.unchangedTaskIds) {
    const before = turn.beforeState.tasks.find(task => task.id === id);
    const after = ctx.state.tasks.find(task => task.id === id);
    assert.deepEqual(after, before, `${label}: 任务 ${id} 不应被改动`);
  }
}

function assertAppliedFields(exp, ctx, label) {
  const after = exp.afterConfirm || exp;
  if (after.taskCount !== undefined) assert.equal(ctx.state.tasks.length, after.taskCount, `${label}: 确认后任务数应为 ${after.taskCount}，实际 ${ctx.state.tasks.length}`);
  if (after.tasks) assertTaskFields(ctx.state.tasks, after.tasks, label);
  if (after.taskIds) assert.deepEqual(sortedIds(ctx.state.tasks.map(task => task.id)), sortedIds(after.taskIds), `${label}: 确认后任务 ID 不符`);
  if (after.dueRange) {
    const dues = ctx.state.tasks.map(task => task.due).filter(Boolean).sort();
    assert.equal(dues[0], after.dueRange.first, `${label}: 最早日期应为 ${after.dueRange.first}`);
    assert.equal(dues.at(-1), after.dueRange.last, `${label}: 最晚日期应为 ${after.dueRange.last}`);
  }
  if (after.tasksPerDue !== undefined) {
    const groups = new Map();
    for (const task of ctx.state.tasks) groups.set(task.due, (groups.get(task.due) || 0) + 1);
    if (typeof after.tasksPerDue === 'number') {
      assert(groups.size > 0, `${label}: 没有任务可核对每日数量`);
      for (const [date, count] of groups) assert.equal(count, after.tasksPerDue, `${label}: ${date} 应有 ${after.tasksPerDue} 项，实际 ${count}`);
    } else {
      for (const [date, count] of Object.entries(after.tasksPerDue)) assert.equal(groups.get(date), count, `${label}: ${date} 应有 ${count} 项，实际 ${groups.get(date)}`);
    }
  }
  if (after.subjects) {
    const subjects = [...new Set(ctx.state.tasks.map(task => task.subject))].sort();
    assert.deepEqual(subjects, [...after.subjects].sort(), `${label}: 确认后科目集合不符`);
  }
  if (after.taskFields) assertTaskFields(ctx.state.tasks, after.taskFields, label);
  if (after.minutesBySubject) {
    for (const [subject, minutes] of Object.entries(after.minutesBySubject)) {
      const values = [...new Set(ctx.state.tasks.filter(task => task.subject === subject).map(task => task.minutes))];
      assert.deepEqual(values, [minutes], `${label}: ${subject} 任务时长应均为 ${minutes}，实际 ${JSON.stringify(values)}`);
    }
  }
  if (after.settings) for (const [key, value] of Object.entries(after.settings)) assert.deepEqual(ctx.state.settings[key], value, `${label}: settings.${key} 不符`);
}

function assertSummary(expected, ctx, record) {
  if (expected.finalPreviewCount !== undefined) assert.equal(ctx.lastPreview?.changes?.length, expected.finalPreviewCount, `${record.id}: 最终预览数量应为 ${expected.finalPreviewCount}，实际 ${ctx.lastPreview?.changes?.length}`);
  if (expected.finalPreviewIds) assert.deepEqual(sortedIds((ctx.lastPreview?.changes || []).map(change => change.id)), sortedIds(expected.finalPreviewIds), `${record.id}: 最终预览 ID 不符`);
  if (expected.confirmedChanges !== undefined) assert.equal(ctx.lastConfirmedProposal?.changes?.length || 0, expected.confirmedChanges, `${record.id}: 最后确认批次的变更数应为 ${expected.confirmedChanges}`);
  if (expected.undoRestored !== undefined) assert.equal(ctx.lastUndo?.restored, expected.undoRestored, `${record.id}: 撤销恢复数应为 ${expected.undoRestored}，实际 ${ctx.lastUndo?.restored}`);
  if (expected.finalTaskCount !== undefined) assert.equal(ctx.state.tasks.length, expected.finalTaskCount, `${record.id}: 结束状态任务数应为 ${expected.finalTaskCount}`);
  if (expected.finalTasks) assertTaskFields(ctx.state.tasks, expected.finalTasks, record.id);
}

// ── 输出与调度 ──────────────────────────────────────────────────────────────
function effectivePending(record) {
  const reasons = [];
  if (record.pending === true) reasons.push(record.pendingReason || '尚未实现/待集成（fixture 标记 pending）');
  const missing = (record.requires || []).map(capability).filter(cap => !cap.implemented);
  for (const cap of missing) reasons.push(`${cap.label}：${cap.reason}`);
  if (record.pendingReason && record.pending === true) {
    // 已加入 pendingReason
  }
  return { pending: reasons.length > 0, reasons };
}

async function probeRecord(record, reasons) {
  // 待实现项只读探测：只跑到“请求/预览”为止，绝不确认、绝不撤销。
  // 若现状已经能满足目标，会明示“现状探测已符合目标，可移除 pending 并启用断言”。
  let now = parseToday(record.today);
  if (record.probeNote) return { info: record.probeNote };
  if (record.kind === 'rolling-plan') {
    const capabilityInfo = capability('phase5.rolling-plan');
    return { info: `模块能力：${capabilityInfo.reason}` };
  }
  const state = fixtureState(record);
  const before = clone(state);
  let phase = 'n/a', error = '', preview = null, queryCount = 0;
  try {
    // 待实现探测直接调用当前真实预览链路；如 UI 集成尚未完成，也能显示现状。
    const recordTurns = Array.isArray(record.turns) && record.turns.length ? record.turns.filter(turn => turn.request) : [{ request: record.request, simulatedModel: record.simulatedModel }];
    let draft = null;
    for (const turn of recordTurns) {
      const answering = turn.simulatedModel?.answers || [];
      const actionAnswer = answering.reduce((best, answer) => ((answer.actions || []).length ? answer : best), { reply: '', actions: [] });
      const learning = JSON.parse(assistantActions.buildAssistantQuestion(state, turn.request, { includeContext: true, history: [], hasImages: false }, now)).learning;
      const pendingDraft = draft ? pendingDraftInternal(draft) : null;
      phase = 'preview-attempt';
      try {
        const parsed = assistantActions.parseAssistantAnswer(JSON.stringify(actionAnswer));
        const action = parsed.actions?.[0];
        if (action?.type === 'query') {
          for (const query of parsed.actions) {
            const result = runAgentTool(query.tool, query.args || {}, learning, { now });
            queryCount = result?.data?.matchedCount ?? queryCount;
            phase = 'query';
            error = result?.ok ? '' : String(result.error || '');
          }
          continue;
        }
        if (action?.type === 'tool') {
          throw new Error('写入工具 pending 项尚未接通本运行器的只读探测');
        }
        preview = assistantActions.previewAgentSchedule(state, parsed, learning, now, { pendingDraft });
        phase = preview?.changes ? 'preview' : 'preview-empty';
        error = '';
        draft = { proposal: preview, original: draft?.original || turn.request };
      } catch (failure) {
        phase = 'failed';
        error = String(failure?.message || failure);
        break;
      }
    }
    if (!same(state, before)) return { info: `⚠ 现状探测发现确认前写入（${phase}）；这属于安全回归`, wrote: true };
    const summary = preview ? `现状探测：预览 ${preview.changes.length} 项${error ? `，错误：${error}` : ''}` : `现状探测：${phase}${error ? `，错误：${error}` : ''}${queryCount ? `，匹配 ${queryCount} 项` : ''}`;
    return { info: summary };
  } catch (failure) {
    return { info: `现状探测异常：${failure?.message || failure}${!same(state, before) ? '（且状态发生变化）' : ''}`, wrote: !same(state, before) };
  }
}

async function main() {
  const validated = validateDataset();
  say('StudyFlow 小砚 · 口语回归集（确定性运行器）');
  say('============================================================');
  say(`数据集：tests/agent-speech-regressions.json · 共 ${validated.total} 条 · 阶段分布 ${[1, 2, 3, 4, 5].map(phase => `P${phase}:${validated.counts[phase]}`).join(' / ')}`);
  say('模型工具选择：模拟模型选工具（fixture 手写 simulatedModel.answers）——非真实模型。');
  say('真实模型/网络：0 次调用；本运行器只做确定性回放，不读取密钥、不写真实学习数据。');
  say('真实程序链路：buildAssistantQuestion → LangGraph（查询/校验重试/待确认/过期）→ preview → apply → undo。');
  say('');
  let simulatedModelCalls = 0;
  const totals = { passed: 0, pending: 0, failed: 0 };
  const pendingList = [];
  const failures = [];
  for (const group of DATASET.phases) {
    say(`阶段 ${group.phase} · ${group.title}`);
    say(`覆盖：${[...(validated.coverage[group.phase] || [])].join(' / ')}`);
    say('------------------------------------------------------------');
    const phaseTotals = { passed: 0, pending: 0, failed: 0 };
    for (const record of group.records) {
      const pending = effectivePending(record);
      if (pending.pending) {
        const probe = await probeRecord(record, pending.reasons);
        phaseTotals.pending++; totals.pending++;
        pendingList.push({ record, reasons: pending.reasons, probe: probe.info });
        say(`  ○ 待实现 ${record.id} · ${record.title}`);
        for (const reason of pending.reasons) info(`待实现/待集成：${reason}`);
        if (probe.info) info(probe.info);
        if (probe.wrote) { phaseTotals.failed++; totals.failed++; failures.push({ id: record.id, error: probe.info }); }
        continue;
      }
      try {
        const result = await runRecord(record);
        simulatedModelCalls += result.modelCalls ?? result.ctx?.modelCalls ?? 0;
        const notes = result.notes || [];
        phaseTotals.passed++; totals.passed++;
        say(`  ✓ 通过 ${record.id} · ${record.title}`);
        for (const note of notes) info(note);
      } catch (error) {
        phaseTotals.failed++; totals.failed++;
        failures.push({ id: record.id, error: error?.stack || String(error) });
        say(`  ✗ 失败 ${record.id} · ${record.title}`);
        info(`失败：${String(error?.message || error).split('\n')[0]}`);
      }
    }
    say(`  阶段 ${group.phase} 结果：通过 ${phaseTotals.passed} / 待实现 ${phaseTotals.pending} / 失败 ${phaseTotals.failed}`);
    say('');
  }
  say('============================================================');
  say(`汇总：通过 ${totals.passed} / 待实现 ${totals.pending} / 失败 ${totals.failed}（共 ${validated.total} 条）`);
  say(`模拟模型回答次数：${simulatedModelCalls}；真实模型调用：0（未联网、未使用真实密钥）。`);
  if (pendingList.length) {
    say('');
    say(`待实现/待集成清单（${pendingList.length} 项，不计入失败、不触发非零退出）：`);
    for (const item of pendingList) {
      say(`  · ${item.record.id}（阶段 ${item.record.phase}）`);
      for (const reason of item.reasons) say(`      - ${reason}`);
      if (item.probe) say(`      - ${item.probe}`);
    }
  }
  if (failures.length) {
    say('');
    say(`已启用断言失败（${failures.length} 项）：`);
    for (const failure of failures) say(`  · ${failure.id}：${String(failure.error).split('\n')[0]}`);
  }
  // 输出全文；失败时附详细信息。
  console.log(lines.join('\n'));
  if (failures.length) {
    for (const failure of failures) console.error(`\n[FAIL] ${failure.id}\n${failure.error}`);
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  console.error('口语回归集运行器自身错误：', error?.stack || error);
  process.exitCode = 1;
}
