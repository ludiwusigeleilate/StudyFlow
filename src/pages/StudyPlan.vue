<script setup>
import {inject} from 'vue';
import {SUBJECTS_KEY,DEFAULT_SUBJECTS} from '../lib/subjects.mjs';
const subjects=inject(SUBJECTS_KEY,{value:DEFAULT_SUBJECTS});
import {useToday} from '../lib/day-clock.mjs';
import { computed, ref, watch } from 'vue';
import {suggestAdaptivePlan} from '../lib/learning.mjs';
import QuickTask from '../components/QuickTask.vue';
import AIPlanner from '../components/AIPlanner.vue';
import AIDynamicPlan from '../components/AIDynamicPlan.vue';
import OverdueRecovery from '../components/OverdueRecovery.vue';
import TaskRows from '../components/TaskRows.vue';
import { localDay, shiftDay, suggestSchedule, suggestRecovery } from '../lib/planner.mjs';

const props = defineProps({ state: { type: Object, required: true },workspaceKey:Number,aiHistory:Array,canUndoAdjustment:Boolean,canUndoRecovery:Boolean });
const emit = defineEmits(['quick-add','quick-add-many','move','create','mode','date','filter','batch','toggle','step','duplicate','edit','delete','focus','apply-schedule','apply-recovery','apply-overdue','undo-overdue','buffer','ai-plan','ai-undo','ai-adjust','undo-adjust','navigate']);
const today=useToday();
const previewOpen = ref(false);
const recoveryOpen = ref(false);
const statusFilter=ref('pending'),query=ref('');
const day = computed(() => props.state.selectedDate || today.value);
const dayTasks = computed(() => props.state.tasks.filter(t => t.due === day.value));
const visibleTasks = computed(() => dayTasks.value.filter(t => (props.state.filter === '全部' || t.subject === props.state.filter)&&(statusFilter.value==='all'||(statusFilter.value==='done'?t.done:!t.done))&&[t.title,t.description,...(t.checklist||[]).map(s=>s.title)].some(v=>String(v||'').toLowerCase().includes(query.value.toLowerCase().trim()))));
const sortedTasks = computed(() => [...visibleTasks.value].sort((a, b) => (a.start || '99:99').localeCompare(b.start || '99:99')));
const done = computed(() => dayTasks.value.filter(t => t.done).length);
const progress = computed(() => dayTasks.value.length ? Math.round(100 * done.value / dayTasks.value.length) : 0);
const week = computed(() => {
  const dayOfWeek = (new Date(`${day.value}T12:00:00Z`).getUTCDay() + 6) % 7;
  return Array.from({length:7}, (_, i) => shiftDay(day.value,i-dayOfWeek));
});
const draftSchedule = computed(() => suggestSchedule(props.state, day.value));
const recovery = computed(() => suggestAdaptivePlan(props.state,today.value));
watch(() => [props.state.selectedDate, props.state.mode, props.state.tasks], () => { previewOpen.value = false;recoveryOpen.value=false; });
function chooseDate(date) { previewOpen.value = false; emit('date',date); }
function apply() { emit('apply-schedule', draftSchedule.value.assignments);previewOpen.value = false; }
function applyRecovery(){emit('apply-recovery',recovery.value.assignments);recoveryOpen.value=false;}
</script>

<template>
  <div class="native-page plan-page">
    <header class="native-heading"><div><div class="eyebrow">计划管理 / 任务安排</div><h1>学习计划</h1></div><button class="sf-button primary" @click="emit('create')">新建任务</button></header>
    <AIPlanner :state="state" :workspace-key="workspaceKey" :history="aiHistory" @apply="input=>emit('ai-plan',input)" @undo="emit('ai-undo')" />
    <AIDynamicPlan :state="state" :workspace-key="workspaceKey" :can-undo="canUndoAdjustment" @apply="item=>emit('ai-adjust',item)" @undo="emit('undo-adjust')" @navigate="page=>emit('navigate',page)" />
    <div class="plan-control-panel"><div class="plan-mode-tabs"><button :class="{ active: state.mode === 'flex' }" @click="emit('mode','flex')">任务清单</button><button :class="{ active: state.mode === 'fixed' }" @click="emit('mode','fixed')">时间安排</button></div><div class="plan-week-controls"><button class="tiny-action" @click="chooseDate(shiftDay(day,-7))" aria-label="上一周">‹</button><input :value="day" type="date" aria-label="选择日期" @change="chooseDate($event.target.value)" /><button class="tiny-action" @click="chooseDate(shiftDay(day,7))" aria-label="下一周">›</button><button class="tiny-action" @click="chooseDate(today)">今天</button></div></div>
    <div class="date-strip"><button v-for="(date,index) in week" :key="date" class="date-cell" :class="{ selected: date === day, today: date === today }" @click="chooseDate(date)"><span>周{{ ['一','二','三','四','五','六','日'][index] }}</span><strong>{{ Number(date.slice(-2)) }}</strong><i v-if="state.tasks.some(t=>t.due===date)"></i></button></div>
    <div class="plan-columns"><div class="panel-stack">
      <section class="sf-panel"><div class="panel-heading"><div><h3>{{ day }} · 任务安排</h3><p>{{ dayTasks.length }} 项计划，已完成 {{ done }} 项</p></div><div class="progress-caption">{{ progress }}% <span>已完成</span></div></div><div class="plan-task-tools"><div class="plain-tabs"><button v-for="f in [{id:'pending',name:'待完成'},{id:'done',name:'已完成'},{id:'all',name:'全部'}]" :key="f.id" :class="{active:statusFilter===f.id}" @click="statusFilter=f.id">{{f.name}}</button></div><input v-model="query" type="search" aria-label="筛选当日任务" placeholder="筛选任务"><select :value="state.filter" aria-label="计划科目" @change="emit('filter',$event.target.value)"><option v-for="subject in ['全部',...subjects]" :key="subject">{{subject}}</option></select></div><QuickTask :date="day" @add="(fields,done)=>emit('quick-add',fields,done)" @add-many="(fields,done)=>emit('quick-add-many',fields,done)" /><p v-if="!sortedTasks.length" class="empty-state">没有符合条件的任务。</p><TaskRows v-if="sortedTasks.length" @move="p=>emit('move',p)" @batch="payload=>emit('batch',payload)" :tasks="sortedTasks" @toggle="id=>emit('toggle',id)" @edit="task=>emit('edit',task)" @duplicate="t=>emit('duplicate',t)" @step="p=>emit('step',p)" @delete="task=>emit('delete',task)" @focus="id=>emit('focus',id)" /></section>
      <section v-if="state.mode === 'fixed'" class="sf-panel"><div class="panel-heading"><div><h3>今日时间轴</h3><p>仅展示设置过开始和结束时间的任务</p></div></div><div v-if="!dayTasks.some(t=>t.start&&t.end)" class="empty-state">还没有固定时段，创建任务或试试智能排期。</div><div v-for="task in [...dayTasks].filter(t=>t.start&&t.end).sort((a,b)=>a.start.localeCompare(b.start))" :key="task.id" class="timeline-entry"><span>{{task.start}}<br />{{task.end}}</span><div><strong>{{task.title}}</strong><small>{{task.subject}} · {{task.minutes}} 分钟</small></div></div></section>
    </div><details class="plan-tools"><summary>整理计划 · 排期与七日调整</summary><div class="panel-stack"><section class="sf-panel"><div class="panel-heading"><div><h3>智能排期</h3><p>按照优先级、预计时长安排所选日期</p></div><span class="soft-pill">本地计算</span></div><div class="scheduler-intro"><strong>每日时段安排</strong><p>避开已有时间段，在不同任务之间保留 10 分钟缓冲。生成预览后由你决定是否应用。</p><div v-if="!state.settings?.studyTimetable?.windows?.length" class="schedule-time-tags"><span>08:00–12:00</span><span>14:00–18:00</span><span>19:00–22:00</span></div><p v-else class="setting-hint">遵守常用时间表、固定占用与每日学习上限。</p></div><button class="sf-button primary" style="width:100%" :disabled="!draftSchedule.assignments.length" @click="previewOpen = !previewOpen">{{ previewOpen ? '收起排期预览' : '预览当日排期' }}</button><p v-if="!draftSchedule.assignments.length" class="subtle" style="margin-top:12px">{{ draftSchedule.unscheduled.length ? '当前可用时段或每日额度不足，请调整日期、学习量或每日上限。' : dayTasks.length ? '所选日期没有待排期任务。' : '请先添加学习任务。' }}</p><div v-if="previewOpen" class="schedule-preview"><h4>拟安排的时间（尚未保存）</h4><div v-for="item in draftSchedule.assignments" :key="item.id" class="preview-row"><span>{{ item.start }}–{{ item.end }}</span><strong>{{ item.title }}</strong></div><p v-if="draftSchedule.unscheduled.length" class="warning-note">有 {{ draftSchedule.unscheduled.length }} 项任务超出当前可用时间，仍将保留为灵活任务。</p><div class="dialog-actions"><button class="sf-button secondary" @click="previewOpen=false">取消</button><button class="sf-button primary" @click="apply">确认应用 {{ draftSchedule.assignments.length }} 项</button></div></div></section>
      <section class="sf-panel"><div class="panel-heading"><div><h3>自适应七日排程</h3><p>结合实际完成速度和可用时间调整灵活任务</p></div><span class="soft-pill">{{ recovery.candidates }} 项参与计算</span></div><p class="subtle">每天最多 {{ recovery.budget }} 分钟，已完成任务和固定时段保留。{{ recovery.explanation }}</p><button class="sf-button secondary" style="width:100%;margin-top:15px" :disabled="!recovery.assignments.length" @click="recoveryOpen=!recoveryOpen">{{recoveryOpen?'收起建议':'查看重排建议'}}</button><p v-if="!recovery.assignments.length" class="setting-hint">{{recovery.skipped.length?'部分任务超过容量，请调整每日可用时间。':'当前排程无需调整。'}}</p><div v-if="recoveryOpen" class="schedule-preview"><h4>任务调整预览</h4><div v-for="item in recovery.assignments" :key="item.id" class="preview-row"><span>{{item.from}} → {{item.due}}</span><strong>{{item.title}} · {{item.minutes}} 分<small class="adaptive-reason">{{item.reason}}</small></strong></div><p v-if="recovery.skipped.length" class="warning-note">另有 {{recovery.skipped.length}} 项没有移动，请手动处理固定时段或超出容量的任务。</p><div class="dialog-actions"><button class="sf-button secondary" @click="recoveryOpen=false">取消</button><button class="sf-button primary" @click="applyRecovery">应用 {{recovery.assignments.length}} 项调整</button></div></div></section>
<OverdueRecovery :state="state" :workspace-key="workspaceKey" :can-undo="canUndoRecovery" @apply="payload=>emit('apply-overdue',payload)" @undo="emit('undo-overdue')" @buffer="value=>emit('buffer',value)" />
</div></details></div>
  </div>
</template>
