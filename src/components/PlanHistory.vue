<script setup>
import {PREFERENCE_LABELS} from '../lib/agent-preferences.mjs';
import {computed} from 'vue';
import {cleanPlanHistory} from '../lib/plan-history.mjs';
const props=defineProps({items:Array});const records=computed(()=>cleanPlanHistory(props.items).reverse());
const position=task=>task?`${task.due||'未排日期'} ${task.start||'未定时'}${task.end?'–'+task.end:''}`:'不存在';
</script>
<template><details class="plan-history"><summary>计划调整记录 · {{records.length}} 次</summary><p class="setting-hint">保存最近30次安排变更，重启后仍可查看。历史计时保留；此处只查看记录，不会覆盖当前计划。</p><p v-if="!records.length" class="setting-hint">还没有已保存的调整。修改安排后，这里会记录前后差异。</p><details v-for="record in records" :key="record.id" class="plan-history-entry"><summary>{{record.reason}} · {{record.total?record.total+' 项任务':'时间约束更新'}}<time>{{new Date(record.date).toLocaleString()}}</time></summary><p v-if="record.timetableChanged" class="setting-hint">常用课表已更新</p><p v-for="change in record.preferenceChanges" :key="change.key" class="setting-hint">{{PREFERENCE_LABELS[change.key]}}：{{change.before??'默认设置'}} → {{change.after??'默认设置'}}</p><article v-for="change in record.changes" :key="change.taskId"><strong>{{change.after?.title||change.before?.title}}</strong><p>{{position(change.before)}} → {{position(change.after)}}</p><small>{{!change.before?'新增任务':!change.after?'删除任务':'任务属性或安排已变更'}}</small></article><p v-if="record.total>record.changes.length" class="setting-hint">另有 {{record.total-record.changes.length}} 项变更未展开，完整内容请查看已有历史备份。</p></details></details></template>
<style scoped>
.plan-history{margin:18px 0;border-top:1px solid var(--line);padding:16px 0;font-size:12px}.plan-history summary{cursor:pointer;color:var(--agent-accent)}.plan-history-entry{padding:14px;border:1px solid var(--line);border-radius:12px;margin-top:12px}.plan-history-entry time{display:block;font-size:10px;color:var(--muted);margin-top:6px}.plan-history-entry article{padding:12px 0;border-bottom:1px solid var(--line);font-size:12px;overflow-wrap:anywhere}.plan-history-entry article p{font-size:11px;color:var(--muted);line-height:1.9}.plan-history-entry small{font-size:10px;color:var(--muted)}
</style>
