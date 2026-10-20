<script setup>
import {inject} from 'vue';
import {SUBJECTS_KEY,DEFAULT_SUBJECTS} from '../lib/subjects.mjs';
const subjects=inject(SUBJECTS_KEY,{value:DEFAULT_SUBJECTS});
import { computed, reactive, ref, watch } from 'vue';
import { toClock, toMinute } from '../lib/planner.mjs';
import {taskDetails} from '../lib/task-details.mjs';

const props = defineProps({ goals:{type:Array,default:()=>[]},task: { type: Object, default: null }, date: { type: String, required: true }, mode: { type: String, required: true }, error: { type: String, default: '' } });
const emit = defineEmits(['close', 'save']);
const form = reactive({ title: '', subject: '408', minutes: 45, priority: '中', due: '', start: '', end: '',description:'',checklist:[],goalId:'',chapterId:'' });
const stepTitle=ref('');let stepSequence=0;
function addStep(){if(!stepTitle.value.trim()||form.checklist.length>=20)return;form.checklist.push({id:`step-${Date.now()}-${stepSequence++}`,title:stepTitle.value.trim().slice(0,120),done:false});stepTitle.value='';}
const selectedGoal=computed(()=>props.goals.find(g=>g.id===Number(form.goalId)));
watch(()=>form.goalId,()=>{if(selectedGoal.value){form.subject=selectedGoal.value.subject;if(!selectedGoal.value.chapters.some(c=>c.id===form.chapterId))form.chapterId='';}else form.chapterId='';});
watch(()=>form.subject,()=>{if(selectedGoal.value&&selectedGoal.value.subject!==form.subject){form.goalId='';form.chapterId='';}});
const repeat = ref('none');
const count = ref(7);
const editing = computed(() => props.task?.id!=null);

function initialize() {
  const task = props.task;
  const duration = task?.minutes || 45;
  const defaultStart = props.mode === 'fixed' ? (duration > 230 ? '08:00' : '20:00') : '';
  Object.assign(form, {
    title: task?.title || '', subject: task?.subject || subjects.value[0], minutes: duration,
    priority: task?.priority || '中', due: task?.due || props.date,
    start: task?.start || defaultStart,
    end: task?.end || (props.mode === 'fixed' ? toClock(toMinute(defaultStart) + duration) : ''),
    goalId:props.goals.some(g=>g.id===task?.goalId)?task.goalId:'',chapterId:task?.chapterId||'',description:task?.description||'',checklist:JSON.parse(JSON.stringify(taskDetails(task||{}).checklist||[])),
  });
  if (form.start && form.end) form.minutes = toMinute(form.end) - toMinute(form.start);
  repeat.value = 'none';count.value = 7;stepTitle.value='';
}
watch(() => [props.task, props.date, props.mode], initialize, { immediate: true });

function updateEndFromDuration() {
  const start = toMinute(form.start);
  if (start !== null && Number(form.minutes) > 0 && start + Number(form.minutes) < 24 * 60) form.end = toClock(start + Number(form.minutes));
}
function updateDurationFromTime() {
  const start = toMinute(form.start), end = toMinute(form.end);
  if (start !== null && end !== null && end > start) form.minutes = end - start;
}
function save() {
  emit('save', { fields: { ...form,goalId:form.goalId?Number(form.goalId):null,chapterId:form.chapterId||'', minutes: Number(form.minutes) }, repeat: repeat.value, count: Number(count.value), editId: props.task?.id ?? null });
}
</script>

<template>
  <div class="modal-overlay" @click.self="emit('close')">
    <section class="edit-dialog" role="dialog" aria-modal="true" aria-labelledby="edit-heading">
      <div class="dialog-title"><div><div class="eyebrow">STUDY TASK</div><h2 id="edit-heading">{{ editing ? '编辑学习任务' : '创建学习任务' }}</h2></div><button class="icon-button" type="button" aria-label="关闭编辑框" @click="emit('close')">×</button></div>
      <p class="muted-note">{{ editing ? '修改当前这一个任务；历史计时记录会保留。' : '按计划安排复习，也可以一次创建多天的重复任务。' }}</p>
      <form class="task-form" @submit.prevent="save">
        <label class="field full">任务名称<input v-model.trim="form.title" maxlength="60" required autofocus placeholder="例如：第三章复习与练习" /></label>
        <div class="form-grid">
          <label class="field">学习科目<select v-model="form.subject"><option v-for="subject in subjects" :key="subject">{{ subject }}</option></select></label>
          <label class="field">优先级<select v-model="form.priority"><option>高</option><option>中</option><option>低</option></select></label>
          <label class="field">计划日期<input v-model="form.due" type="date" required /></label>
          <label class="field">预计时长（分钟）<input v-model.number="form.minutes" type="number" min="5" max="600" required @change="updateEndFromDuration" /></label>
        </div>
        <div v-if="props.mode === 'fixed' || form.start || form.end" class="form-grid">
          <label class="field">开始时间<input v-model="form.start" type="time" required @change="updateEndFromDuration" /></label>
          <label class="field">结束时间<input v-model="form.end" type="time" required @change="updateDurationFromTime" /></label>
        </div>
        <div v-if="goals.length" class="form-grid"><label class="field">关联目标<select v-model="form.goalId" aria-label="任务关联目标"><option value="">不关联</option><option v-for="g in goals" :key="g.id" :value="g.id">{{g.title}}</option></select></label><label v-if="selectedGoal" class="field">关联章节<select v-model="form.chapterId" aria-label="任务关联章节"><option value="">整个目标</option><option v-for="c in selectedGoal.chapters" :key="c.id" :value="c.id">{{c.title}}</option></select></label></div>
        <details class="task-details-editor" :open="!!form.description||!!form.checklist.length"><summary>任务说明与步骤</summary><label class="field">任务说明<textarea v-model="form.description" rows="3" maxlength="4000" placeholder="学习范围、材料位置或需要注意的内容…"></textarea></label><div class="editor-step-list"><div v-for="(step,index) in form.checklist" :key="step.id" class="editor-step"><label><input v-model="step.done" type="checkbox" :aria-label="`完成步骤 ${step.title}`"><span>{{step.title}}</span></label><button class="tiny-action danger-hover" type="button" :aria-label="`移除步骤 ${step.title}`" @click="form.checklist.splice(index,1)">移除</button></div></div><div class="step-entry"><input v-model="stepTitle" aria-label="新步骤" maxlength="120" placeholder="添加一个学习步骤…" @keydown.enter.prevent="!$event.isComposing&&$event.keyCode!==229&&addStep()"><button class="sf-button secondary" type="button" :disabled="!stepTitle.trim()||form.checklist.length>=20" @click="addStep">添加步骤</button></div><p class="setting-hint">步骤勾选只记录进度，整项任务完成由你确认。</p></details>
        <div v-if="!editing" class="repeat-panel">
          <label class="field">重复方式<select v-model="repeat"><option value="none">不重复 · 仅一天</option><option value="daily">每天</option><option value="weekdays">每个工作日</option><option value="weekly">每周</option></select></label>
          <label v-if="repeat !== 'none'" class="field">生成次数（含首日，最多 30 次）<input v-model.number="count" type="number" min="2" max="30" required /></label>
        </div>
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
        <div class="dialog-actions"><button type="button" class="sf-button secondary" @click="emit('close')">取消</button><button class="sf-button primary" type="submit">{{ editing ? '保存修改' : repeat === 'none' ? '创建任务' : `创建 ${count} 项任务` }}</button></div>
      </form>
    </section>
  </div>
</template>
