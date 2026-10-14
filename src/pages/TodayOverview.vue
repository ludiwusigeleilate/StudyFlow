<script setup>
import {daysUntilExam,examText} from '../lib/exam.mjs';
import {useToday} from '../lib/day-clock.mjs';
import {computed,ref} from 'vue';
import TaskRows from '../components/TaskRows.vue';
import QuickTask from '../components/QuickTask.vue';
import {noteIsDue} from '../lib/notes.mjs';
const props=defineProps({state:{type:Object,required:true}});
const emit=defineEmits(['create','quick-add','quick-add-many','navigate','batch','toggle','step','duplicate','edit','delete','focus','checkin','move','review-due']);
const today=useToday(),tab=ref('today');
const examDays=computed(()=>daysUntilExam(props.state.examDate,today.value));
const tasks=computed(()=>props.state.tasks.filter(t=>t.due===today.value));
const overdue=computed(()=>props.state.tasks.filter(t=>t.due<today.value&&!t.done));
const pending=computed(()=>tasks.value.filter(t=>!t.done));
const done=computed(()=>tasks.value.filter(t=>t.done));
const visible=computed(()=>[...(tab.value==='overdue'?overdue.value:pending.value)].sort((a,b)=>({'高':0,'中':1,'低':2}[a.priority]-{'高':0,'中':1,'低':2}[b.priority])||(a.start||'99:99').localeCompare(b.start||'99:99')));
const minutes=computed(()=>props.state.sessions.filter(s=>s.date===today.value).reduce((sum,s)=>sum+s.minutes,0));
const dueReviews=computed(()=>props.state.notes.filter(n=>noteIsDue(n,today.value)).length);
</script>
<template><div class="native-page dashboard-page">
<header class="native-heading"><div><h1>今日总览</h1><p class="subtle">{{today}} · {{pending.length}} 项待完成<span v-if="minutes"> · 已专注 {{minutes}} 分钟</span></p></div><button class="sf-button secondary" @click="emit('create')">新建任务</button></header>
<button class="exam-countdown" @click="emit('navigate','settings')"><span>{{examText(examDays)}}</span><small>{{state.examDate||'选择你的考试日期'}}</small></button>
<div v-if="dueReviews" class="review-inline"><span>{{dueReviews}} 道错题待复习</span><button class="link-button" @click="emit('review-due')">开始复习 →</button></div>
<section class="task-workspace"><div class="workspace-toolbar"><div class="plain-tabs"><button :class="{active:tab==='today'}" @click="tab='today'">今天 <small>{{pending.length}}</small></button><button v-if="overdue.length" :class="{active:tab==='overdue'}" @click="tab='overdue'">逾期 <small>{{overdue.length}}</small></button></div><button class="link-button" @click="emit('navigate','plan')">查看计划</button></div>
<QuickTask :date="today" @add="(fields,done)=>emit('quick-add',fields,done)" @add-many="(fields,done)=>emit('quick-add-many',fields,done)" />
<p v-if="!visible.length" class="empty-state">{{tab==='today'?'今天没有待完成任务。添加一项，或开始复习。':'逾期任务已处理完。'}}</p>
<TaskRows v-else :tasks="visible" :show-date="tab==='overdue'" @batch="p=>emit('batch',p)" @toggle="id=>emit('toggle',id)" @edit="t=>emit('edit',t)" @duplicate="t=>emit('duplicate',t)" @step="p=>emit('step',p)" @delete="t=>emit('delete',t)" @focus="id=>emit('focus',id)" @move="p=>emit('move',p)" />
<details v-if="done.length" class="completed-tasks"><summary>已完成 {{done.length}} 项</summary><TaskRows :tasks="done" @batch="p=>emit('batch',p)" @toggle="id=>emit('toggle',id)" @edit="t=>emit('edit',t)" @duplicate="t=>emit('duplicate',t)" @step="p=>emit('step',p)" @delete="t=>emit('delete',t)" /></details>
</section>
<footer class="today-footer"><span>{{done.length}} / {{tasks.length}} 项完成<span v-if="minutes"> · 专注 {{minutes}} 分钟</span></span><button class="link-button" @click="emit('checkin')">{{state.checkins.includes(today)?'撤销今日打卡':'今日打卡'}}</button></footer>
</div></template>
