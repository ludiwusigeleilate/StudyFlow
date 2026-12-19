<script setup>
import {inject} from 'vue';
import {SUBJECTS_KEY,DEFAULT_SUBJECTS} from '../lib/subjects.mjs';
const subjects=inject(SUBJECTS_KEY,{value:DEFAULT_SUBJECTS});
import { computed, reactive, ref, watch } from 'vue';
import { repeatDates,toClock,toMinute,shiftDay } from '../lib/planner.mjs';
import {normalizeTaskSchedule,scheduleError} from '../lib/task-schedule.mjs';
import {taskDetails} from '../lib/task-details.mjs';

const props = defineProps({ goals:{type:Array,default:()=>[]},tasks:{type:Array,default:()=>[]},task: { type: Object, default: null },preset:Object,date: { type: String, required: true }, mode: { type: String, required: true }, error: { type: String, default: '' } });
const emit = defineEmits(['close', 'save']);
const form = reactive({ title: '', category:'learning',subject: '', minutes: 45, priority: '中', due: '', start: '', end: '',description:'',checklist:[],goalId:'',chapterId:'',locked:false,deadline:'',remainingMinutes:'',completionCriteria:'',dependsOn:[] });
const blockError=ref('');
const fixed=ref(false);
const blockSummary=computed(()=>{
  if(!form.scheduleBlocks.length||scheduleError(form))return null;
  return normalizeTaskSchedule(form);
});
function setFixed(enabled){
  fixed.value=enabled;
  form.start=enabled?'08:00':'';
  form.end=enabled?toClock(480+Number(form.minutes||45)):'';
}
function removeBlock(index){
  form.scheduleBlocks.splice(index,1);
  if(!form.scheduleBlocks.length)setFixed(false);
  blockError.value='';
}
function addBlock(){
  const blocks=form.scheduleBlocks;
  if(blocks.length>=30)return;
  if(!blocks.length&&form.start&&form.end)blocks.push({id:crypto.randomUUID(),date:form.due,start:form.start,end:form.end});
  const last=blocks.at(-1);
  let date=last?.date||form.due;
  let start=toMinute(last?.end)??540;
  if(start+30>=1440){
    if(date)date=shiftDay(date,1);
    start=480;
  }
  blocks.push({id:crypto.randomUUID(),date,start:toClock(start),end:toClock(start+30)});
}
const stepTitle=ref('');let stepSequence=0;
function addStep(){if(!stepTitle.value.trim()||form.checklist.length>=20)return;form.checklist.push({id:`step-${Date.now()}-${stepSequence++}`,title:stepTitle.value.trim().slice(0,120),done:false});stepTitle.value='';}
const selectedGoal=computed(()=>props.goals.find(g=>g.id===Number(form.goalId)));
watch(()=>form.goalId,()=>{if(selectedGoal.value){form.subject=selectedGoal.value.subject;if(!selectedGoal.value.chapters.some(c=>c.id===form.chapterId))form.chapterId='';}else form.chapterId='';});
watch(()=>form.subject,()=>{if(selectedGoal.value&&selectedGoal.value.subject!==form.subject){form.goalId='';form.chapterId='';}});
watch(()=>form.category,category=>{if(category!=='learning'){form.subject='';form.goalId='';form.chapterId='';}});
const repeat = ref('none');
const count = ref(7);
const editScope=ref('one');
const editing = computed(() => props.task?.id!=null);
const firstDay=computed(()=>blockSummary.value?.due||form.due);
const repeatDays=computed(()=>{
  if(repeat.value==='none'||!firstDay.value||!Number.isInteger(count.value)||count.value<2||count.value>365)return '';
  try{return repeatDates(firstDay.value,repeat.value,count.value);}catch{return '';}
});

function initialize() {
  const task = props.task||props.preset;
  const duration = task?.minutes || 45;
  fixed.value = !!task?.start || (!task && props.mode === 'fixed');
  const defaultStart = fixed.value ? (duration > 120 ? '08:00' : '20:00') : '';
  Object.assign(form, {
    status:task?.done?'done':task?.status||'pending',category:task?(task.category||(task.subject?'learning':'')):(props.preset?.category||'learning'),scheduleBlocks:task?.scheduleBlocks?task.scheduleBlocks.map(b=>({...b})):[],
    deadline:task?.deadline||'',remainingMinutes:task?.remainingMinutes??'',completionCriteria:task?.completionCriteria||'',dependsOn:[...(task?.dependsOn||[])],locked:task?.locked===true,title: task?.title || '', subject: task?.subject || '', minutes: duration,
    priority: task?.priority || '中', due: task?.due || props.date,
    start: task?.start || defaultStart,
    end: task?.end || (fixed.value ? toClock(toMinute(defaultStart) + duration) : ''),
    goalId:props.goals.some(g=>g.id===task?.goalId)?task.goalId:'',chapterId:task?.chapterId||'',description:task?.description||'',checklist:JSON.parse(JSON.stringify(taskDetails(task||{}).checklist||[])),
  });
  if (!form.scheduleBlocks.length && form.start && form.end) form.minutes = toMinute(form.end) - toMinute(form.start);
  repeat.value=props.preset?.repeat||'none';count.value=props.preset?.count||7;editScope.value='one';stepTitle.value='';
}
watch(() => [props.task,props.preset,props.date,props.mode], initialize, { immediate: true });

function updateEndFromDuration() {
  const start = toMinute(form.start);
  if (start !== null && Number(form.minutes) > 0 && start + Number(form.minutes) < 24 * 60) form.end = toClock(start + Number(form.minutes));
}
function updateDurationFromTime() {
  const start = toMinute(form.start), end = toMinute(form.end);
  if (start !== null && end !== null && end > start) form.minutes = end - start;
}
function save() {
  blockError.value=scheduleError(form);if(blockError.value)return;
  const normalized=normalizeTaskSchedule({...form,scheduleBlocks:form.scheduleBlocks.length?form.scheduleBlocks:undefined,done:form.status==='done'});
  emit('save', { fields: { ...normalized,category:form.category||undefined,remainingMinutes:form.remainingMinutes===''?undefined:Number(form.remainingMinutes),dependsOn:[...form.dependsOn],goalId:form.goalId?Number(form.goalId):null,chapterId:form.chapterId||'', minutes: Number(normalized.minutes) }, repeat: repeat.value, count: Number(count.value), editId: props.task?.id ?? null, editScope:editScope.value });
}
</script>

<template>
  <div class="modal-overlay" @click.self="emit('close')">
    <section class="edit-dialog" role="dialog" aria-modal="true" aria-labelledby="edit-heading">
      <div class="dialog-title"><div><div class="eyebrow">TASK</div><h2 id="edit-heading">{{ editing ? '编辑任务' : '创建任务' }}</h2></div><button class="icon-button" type="button" aria-label="关闭编辑框" @click="emit('close')">×</button></div>
      <p class="muted-note">{{ editing ? '修改当前这一个任务；历史计时记录会保留。' : '按计划安排复习，也可以一次创建多天的重复任务。' }}</p>
      <form class="task-form" @submit.prevent="save">
        <label class="field full">任务名称<input v-model.trim="form.title" maxlength="60" required autofocus placeholder="例如：第三章复习与练习" /></label>
        <div class="form-section-caption">任务类别与安排</div><div class="form-grid">
          <label class="field">任务类别<select v-model="form.category" aria-label="任务类别"><option v-if="editing&&!form.category" value="">未分类（保留原样）</option><option value="learning">学习</option><option value="work">工作</option><option value="life">生活</option></select></label>
          <label v-if="form.category==='learning'" class="field">科目（可不选）<select v-model="form.subject"><option value="">不指定科目</option><option v-for="subject in subjects" :key="subject">{{ subject }}</option></select></label>
          <label class="field">优先级<select v-model="form.priority"><option>高</option><option>中</option><option>低</option></select></label>
          <label class="field">计划日期<input v-if="form.scheduleBlocks.length" :value="firstDay" type="date" disabled /><input v-else v-model="form.due" type="date" required /></label>
          <label class="field">预计时长（分钟）<input v-if="form.scheduleBlocks.length" :value="blockSummary?.minutes??''" type="number" disabled /><input v-else v-model.number="form.minutes" type="number" min="5" max="600" required @change="updateEndFromDuration" /></label>
        </div>
        <div v-if="!form.scheduleBlocks.length" class="duration-presets" role="group" aria-label="快捷选择任务时长"><span>常用时长</span><button v-for="minutes in [25,45,60,90,120]" :key="minutes" type="button" :aria-pressed="form.minutes===minutes" @click="form.minutes=minutes;updateEndFromDuration()">{{minutes}} 分钟</button></div><p v-if="form.scheduleBlocks.length" class="setting-hint" aria-live="polite">{{blockSummary?'首日 '+blockSummary.due+'，合计 '+blockSummary.minutes+' 分钟。':'请检查分段日期和时间。'}}在下方分段安排中修改，移除全部时段可改为灵活任务。</p>
        <label v-else class="native-check"><input type="checkbox" :checked="fixed" @change="setFixed($event.target.checked)">指定开始和结束时间</label>
        <div v-if="fixed && !form.scheduleBlocks.length" class="form-grid">
          <label class="field">开始时间<input v-model="form.start" type="time" required @change="updateEndFromDuration" /></label>
          <label class="field">结束时间<input v-model="form.end" type="time" required @change="updateDurationFromTime" /></label>
        </div>
        <label class="field">任务状态<select v-model="form.status" aria-label="任务状态"><option value="pending">待完成</option><option value="paused">暂停（可恢复）</option><option value="skipped">跳过（可恢复）</option><option value="done">已完成</option></select></label>
        <details class="task-blocks-editor" :open="form.scheduleBlocks.length>0"><summary>分段学习安排 · {{form.scheduleBlocks.length}} 个时段</summary><p class="setting-hint">同一任务可分多天学习；总预计时长按各时段合计，专注记录独立保留。暂停和跳过不占用可用时间。</p><div v-for="(block,index) in form.scheduleBlocks" :key="block.id" class="form-grid"><label class="field">时段日期<input v-model="block.date" type="date" required></label><label class="field">开始<input v-model="block.start" type="time" required></label><label class="field">结束<input v-model="block.end" type="time" required></label><button type="button" class="tiny-action" @click="removeBlock(index)">移除时段 {{index+1}}</button></div><button type="button" class="sf-button secondary" :disabled="form.scheduleBlocks.length>=30" @click="addBlock">添加学习时段</button></details>
        <p v-if="blockError" class="form-error" role="alert">{{blockError}}</p>
        <div v-if="goals.length&&form.category==='learning'" class="form-grid"><label class="field">关联目标<select v-model="form.goalId" aria-label="任务关联目标"><option value="">不关联</option><option v-for="g in goals" :key="g.id" :value="g.id">{{g.title}}</option></select></label><label v-if="selectedGoal" class="field">关联章节<select v-model="form.chapterId" aria-label="任务关联章节"><option value="">整个目标</option><option v-for="c in selectedGoal.chapters" :key="c.id" :value="c.id">{{c.title}}</option></select></label></div>
        <details class="task-details-editor" :open="!!form.description||!!form.checklist.length"><summary>任务说明与步骤</summary><label class="field">任务说明<textarea v-model="form.description" rows="3" maxlength="4000" placeholder="学习范围、材料位置或需要注意的内容…"></textarea></label><div class="editor-step-list"><div v-for="(step,index) in form.checklist" :key="step.id" class="editor-step"><label><input v-model="step.done" type="checkbox" :aria-label="`完成步骤 ${step.title}`"><span>{{step.title}}</span></label><button class="tiny-action danger-hover" type="button" :aria-label="`移除步骤 ${step.title}`" @click="form.checklist.splice(index,1)">移除</button></div></div><div class="step-entry"><input v-model="stepTitle" aria-label="新步骤" maxlength="120" placeholder="添加一个学习步骤…" @keydown.enter.prevent="!$event.isComposing&&$event.keyCode!==229&&addStep()"><button class="sf-button secondary" type="button" :disabled="!stepTitle.trim()||form.checklist.length>=20" @click="addStep">添加步骤</button></div><p class="setting-hint">步骤勾选只记录进度，整项任务完成由你确认。</p></details>
        <fieldset v-if="editing&&task.seriesId" class="repeat-panel"><legend>重复任务修改范围</legend><label class="native-check"><input v-model="editScope" type="radio" value="one">只修改这一次</label><label class="native-check"><input v-model="editScope" type="radio" value="future">修改这次及之后的任务</label><p v-if="editScope==='future'" class="setting-hint">后续任务中，只修改未锁定、尚未开始的待办。任务状态和步骤完成进度只对本次生效。</p></fieldset>
        <div v-if="!editing" class="repeat-panel">
          <label class="field">重复方式<select v-model="repeat"><option value="none">不重复 · 仅一天</option><option value="daily">每天</option><option value="weekdays">每个工作日</option><option value="weekly">每周</option></select></label>
          <label v-if="repeat !== 'none'" class="field">生成次数（最多 365 次）<input v-model.number="count" type="number" min="2" max="365" required /></label>
          <p v-if="repeatDays" class="setting-hint">从 {{repeatDays[0]}} 到 {{repeatDays.at(-1)}}，共 {{count}} 项任务。</p>
        </div>
        <details class="task-constraints-editor"><summary>截止、完成标准与前置任务</summary><div class="form-grid"><label class="field">任务截止日期<input v-model="form.deadline" type="date" :min="firstDay"></label><label class="field">预计剩余工作量（分钟）<input v-model="form.remainingMinutes" type="number" min="0" max="600" placeholder="可留空，或按实际进度修订"></label></div><label class="field">完成标准<textarea v-model="form.completionCriteria" maxlength="500" rows="2" placeholder="例如：独立完成本章练习并整理错题"></textarea></label><label class="field">前置任务<select v-model="form.dependsOn" multiple aria-label="前置任务"><option v-for="item in tasks.filter(item=>item.id!==task?.id)" :key="item.id" :value="item.id">{{item.done?'✓ ':''}}{{item.title}}</option></select></label><button type="button" class="link-button" @click="form.dependsOn=[]">清除前置任务</button><p class="setting-hint">前置任务必须先完成或先排好时间。专注计时会自动扣减剩余量；预计总时长和实际学习记录会保留，你也可以手动修订剩余量。</p></details><label class="native-check"><input v-model="form.locked" type="checkbox">锁定此安排，自动排程和助手不可移动</label><p class="setting-hint">如需改期，请先解除锁定；已有专注记录继续保留。</p><p v-if="error" class="form-error" role="alert">{{ error }}</p>
        <div class="dialog-actions"><button type="button" class="sf-button secondary" @click="emit('close')">取消</button><button class="sf-button primary" type="submit">{{ editing ? '保存修改' : repeat === 'none' ? '创建任务' : `创建 ${count} 项任务` }}</button></div>
      </form>
    </section>
  </div>
</template>
