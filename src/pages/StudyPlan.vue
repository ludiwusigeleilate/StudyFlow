<script setup>
import {taskOccursOn,taskBlocks,taskStatus,isTaskActive,taskDayView} from '../lib/task-schedule.mjs';
import {inject} from 'vue';
import {SUBJECTS_KEY,DEFAULT_SUBJECTS} from '../lib/subjects.mjs';
const subjects=inject(SUBJECTS_KEY,{value:DEFAULT_SUBJECTS});
import {useToday} from '../lib/day-clock.mjs';
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue';
import {suggestAdaptivePlan} from '../lib/learning.mjs';
import OverdueRecovery from '../components/OverdueRecovery.vue';
import TaskRows from '../components/TaskRows.vue';
import { shiftDay, suggestSchedule } from '../lib/planner.mjs';

const props = defineProps({ state: { type: Object, required: true },workspaceKey:Number,aiHistory:Array,canUndoAdjustment:Boolean,canUndoRecovery:Boolean });
const emit = defineEmits(['move','create','date','filter','batch','toggle','step','duplicate','edit','delete','focus','apply-schedule','apply-recovery','apply-overdue','undo-overdue','buffer','ai-plan','ai-undo','ai-adjust','undo-adjust','navigate','agent']);
const today=useToday();
const organizeMode=ref('day'),organizePreviewOpen=ref(false);
const statusFilter=ref('pending'),query=ref('');
const day = computed(() => props.state.selectedDate || today.value);
const dayTasks = computed(() => props.state.tasks.filter(t => taskOccursOn(t,day.value)));
const visibleTasks = computed(() => dayTasks.value.filter(t => (props.state.filter === '全部' || t.subject === props.state.filter)&&(statusFilter.value==='all'||taskStatus(t)===statusFilter.value)&&[t.title,t.description,...(t.checklist||[]).map(s=>s.title)].some(v=>String(v||'').toLowerCase().includes(query.value.toLowerCase().trim()))));
const sortedTasks = computed(() => {
  const start=task=>taskDayView(task,day.value).start||'99:99';
  return [...visibleTasks.value].sort((a,b)=>start(a).localeCompare(start(b)));
});
const dayBlocks=computed(()=>dayTasks.value.filter(t=>isTaskActive(t)||t.done).flatMap(task=>taskBlocks(task).filter(b=>b.date===day.value).map(b=>({...task,...b,id:`${task.id}-${b.id}`,minutes:(Number(b.end.slice(0,2))*60+Number(b.end.slice(3)))-(Number(b.start.slice(0,2))*60+Number(b.start.slice(3)))}))));
function clearFilters(){
  query.value='';
  statusFilter.value='all';
  emit('filter','全部');
}
const done = computed(() => dayTasks.value.filter(t => t.done).length);
const planned = computed(()=>dayTasks.value.filter(t=>isTaskActive(t)||t.done).length);
const progress = computed(() => planned.value ? Math.round(100 * done.value / planned.value) : 0);
const week = computed(() => {
  const dayOfWeek = (new Date(`${day.value}T12:00:00Z`).getUTCDay() + 6) % 7;
  return Array.from({length:7}, (_, i) => shiftDay(day.value,i-dayOfWeek));
});
const clock=ref(new Date());
let timer;
function refreshClock(){
  if(!organizePreviewOpen.value)clock.value=new Date();
}
onMounted(()=>{
  timer=setInterval(refreshClock,60000);
  document.addEventListener('visibilitychange',refreshClock);
});
onBeforeUnmount(()=>{
  clearInterval(timer);
  document.removeEventListener('visibilitychange',refreshClock);
});
const draftSchedule = computed(() => suggestSchedule(props.state,day.value,{now:clock.value}));
const recovery = computed(() => suggestAdaptivePlan(props.state,today.value,{now:clock.value}));
const weeklyOrganize=computed(()=>organizeMode.value==='week');
const organizeResult=computed(()=>weeklyOrganize.value?recovery.value:draftSchedule.value);
const skipped=computed(()=>weeklyOrganize.value?organizeResult.value.skipped:organizeResult.value.unscheduled);
function togglePreview(){
  if(organizePreviewOpen.value){organizePreviewOpen.value=false;return;}
  refreshClock();
  organizePreviewOpen.value=!!organizeResult.value.assignments.length;
}
watch(organizePreviewOpen,open=>{if(!open)refreshClock();});
watch([organizeMode,day,()=>props.state.mode,()=>props.state.tasks,()=>props.state.settings,()=>props.state.goals,()=>props.state.sessions,()=>props.state.examDate],()=>{organizePreviewOpen.value=false;});
function chooseDate(date) { organizePreviewOpen.value=false;emit('date',date); }
function applyOrganization(){
  if(!organizePreviewOpen.value||!organizeResult.value.assignments.length)return;
  emit(weeklyOrganize.value?'apply-recovery':'apply-schedule',organizeResult.value.assignments);
  organizePreviewOpen.value=false;
}
</script>

<template>
  <div class="native-page plan-page">
    <header class="native-heading"><div><div class="eyebrow">计划与日历 / 任务安排</div><h1>计划与日历</h1></div><div class="settings-actions"><button class="sf-button secondary" @click="emit('navigate','calendar')">日历视图</button><button class="sf-button primary" data-tour="create-task" @click="emit('create')">新建任务</button></div></header>
    <div class="plan-control-panel"><div class="plan-week-controls"><button class="tiny-action" @click="chooseDate(shiftDay(day,-7))" aria-label="上一周">‹</button><input :value="day" type="date" aria-label="选择日期" @change="chooseDate($event.target.value)" /><button class="tiny-action" @click="chooseDate(shiftDay(day,7))" aria-label="下一周">›</button><button class="tiny-action" @click="chooseDate(today)">今天</button></div></div>
    <div v-glide class="date-strip glide"><button v-for="(date,index) in week" :key="date" class="date-cell" :aria-pressed="date===day" :class="{ selected: date === day, today: date === today }" @click="chooseDate(date)"><span>周{{ ['一','二','三','四','五','六','日'][index] }}</span><strong>{{ Number(date.slice(-2)) }}</strong><i v-if="state.tasks.some(t=>taskOccursOn(t,date))"></i></button></div>
    <div class="plan-columns"><div class="panel-stack">
      <section class="sf-panel"><div class="panel-heading"><div><h3>{{ day }} · 任务安排</h3><p>{{ planned }} 项有效计划，已完成 {{ done }} 项</p></div><div class="progress-caption">{{ progress }}% <span>已完成</span></div></div><div class="plan-task-tools"><div v-glide class="plain-tabs glide" role="group" aria-label="按任务状态筛选"><button v-for="f in [{id:'pending',name:'待完成'},{id:'done',name:'已完成'},{id:'paused',name:'已暂停'},{id:'skipped',name:'已跳过'},{id:'all',name:'全部'}]" :key="f.id" :aria-pressed="statusFilter===f.id" :class="{active:statusFilter===f.id}" @click="statusFilter=f.id">{{f.name}}</button></div><input v-model="query" type="search" aria-label="筛选当日任务" placeholder="筛选任务"><select :value="state.filter" aria-label="计划科目" @change="emit('filter',$event.target.value)"><option v-for="subject in ['全部',...subjects]" :key="subject">{{subject}}</option></select></div><div v-if="!sortedTasks.length" class="empty-state">
        <template v-if="dayTasks.length">没有符合条件的任务。<button type="button" class="link-button" @click="clearFilters">显示当日全部任务</button></template>
        <template v-else>这天还没有安排。<button type="button" class="link-button" @click="emit('create')">添加第一项任务</button></template>
      </div><TaskRows v-if="sortedTasks.length" @move="p=>emit('move',p)" @batch="payload=>emit('batch',payload)" :tasks="sortedTasks" :date="day" @toggle="id=>emit('toggle',id)" @edit="task=>emit('edit',task)" @duplicate="t=>emit('duplicate',t)" @step="p=>emit('step',p)" @delete="task=>emit('delete',task)" @focus="id=>emit('focus',id)" /></section>
      <section v-if="dayBlocks.length || state.mode === 'fixed'" class="sf-panel"><div class="panel-heading"><div><h3>{{day===today?'今日':day}}时间轴</h3><p>仅展示设置过开始和结束时间的任务</p></div></div><div v-if="!dayBlocks.length" class="empty-state">还没有固定时段，创建任务或试试智能排期。</div><div v-for="task in [...dayBlocks].sort((a,b)=>a.start.localeCompare(b.start))" :key="task.id" class="timeline-entry"><span>{{task.start}}<br />{{task.end}}</span><div><strong>{{task.title}}</strong><small>{{task.subject}} · {{task.minutes}} 分钟</small></div></div></section>
    </div><details class="plan-tools">
      <summary>整理计划</summary>
      <div class="panel-stack">
        <section class="sf-panel">
          <div class="plan-mode-tabs" role="group" aria-label="整理范围">
            <button type="button" :class="{active:!weeklyOrganize}" :aria-pressed="!weeklyOrganize" @click="organizeMode='day'">{{day===today?'排今天':'排所选日期'}}</button>
            <button type="button" :class="{active:weeklyOrganize}" :aria-pressed="weeklyOrganize" @click="organizeMode='week'">重排未来七天</button>
          </div>
          <p class="setting-hint" v-if="weeklyOrganize">从今天起按实际进度和课表空档重排灵活任务，保留固定时段和已完成任务。</p>
          <p class="setting-hint" v-else>为 {{day}} 的待办寻找时段，避开固定占用并预留 10 分钟间隔。</p>
          <button type="button" class="sf-button secondary" :disabled="!organizeResult.assignments.length" @click="togglePreview">{{organizePreviewOpen?'收起预览':'查看调整预览'}}</button>
          <p v-if="!organizeResult.assignments.length&&!skipped.length" class="setting-hint">这个范围内没有需要调整的任务。</p>
          <details v-if="skipped.length" class="schedule-skipped">
            <summary>有 {{skipped.length}} 项未安排，查看原因</summary>
            <p v-for="task in skipped" :key="task.id" class="setting-hint"><strong>{{task.title}}</strong> · {{task.reason}}</p>
          </details>
          <div v-if="organizePreviewOpen" class="schedule-preview">
            <h4>待确认 · {{organizeResult.assignments.length}} 项</h4>
            <div v-for="item in organizeResult.assignments" :key="item.id" class="preview-row">
              <span>{{weeklyOrganize?item.from+' → '+item.due+' '+item.start+'–'+item.end:item.start+'–'+item.end}}</span>
              <strong>{{item.title}}<template v-if="weeklyOrganize"> · {{item.minutes}} 分<small class="adaptive-reason">{{item.reason}}</small></template></strong>
            </div>

            <div class="dialog-actions">
              <button type="button" class="sf-button secondary" @click="organizePreviewOpen=false">取消</button>
              <button type="button" class="sf-button primary" @click="applyOrganization">确认应用</button>
            </div>
          </div>
        </section>
<OverdueRecovery :state="state" :workspace-key="workspaceKey" :can-undo="canUndoRecovery" @apply="payload=>emit('apply-overdue',payload)" @undo="emit('undo-overdue')" @buffer="value=>emit('buffer',value)" />
</div></details></div>
    <button class="agent-context-entry" @click="emit('agent','我正在查看 '+state.selectedDate+' 的学习计划，请先帮我检查这一天的任务和可用时间，再和我确认需要调整的内容。')"><span>✧</span><div><strong>让智能体一起整理计划</strong><small>带上当前日期与任务，继续同一段对话</small></div><span>↗</span></button>
  </div>
</template>
<style scoped>
.schedule-skipped { margin-top: 12px; overflow-wrap: anywhere; }
.schedule-skipped summary { cursor: pointer; font-size: 13px; color: var(--muted); }
.schedule-skipped p { margin: 8px 0; }
@media (max-width: 767px) {
  .plan-page .plan-week-controls { width: 100%; gap: 4px; }
  .plan-week-controls .tiny-action { min-width: 40px; min-height: 42px; }
  .plan-week-controls button[aria-label] { font-size: 20px; }
  .plan-week-controls input { flex: 1; min-width: 0; min-height: 42px; font-size: 14px; }
  .plan-task-tools .plain-tabs { width: 100%; display: grid; grid-template-columns: repeat(5,minmax(0,1fr)); gap: 2px; }
  .plan-page .plan-task-tools .plain-tabs button { min-height: 42px; padding: 6px 1px; white-space: nowrap; }
  .plan-task-tools input[type="search"] { flex: 1; width: auto; min-height: 42px; font-size: 16px; }
  .plan-task-tools select { max-width: 38%; min-height: 42px; }
  .plan-page :deep(.task-subline) { font-size: 12px; }
  .plan-page :deep(.task-slot) { white-space: normal; overflow-wrap: anywhere; }
}
</style>
