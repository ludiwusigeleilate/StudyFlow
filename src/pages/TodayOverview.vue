<script setup>
import RollingCounter from '../components/bencho/RollingCounter.vue';
import {isTaskActive,taskOccursOn,taskTimingState,remainingOnDay,taskScheduledDate,taskDayView} from '../lib/task-schedule.mjs';
import {daysUntilExam,examText} from '../lib/exam.mjs';
import {useToday} from '../lib/day-clock.mjs';
import {computed,ref} from 'vue';
import TaskRows from '../components/TaskRows.vue';
import {noteIsDue} from '../lib/notes.mjs';
import DailyQuote from '../components/DailyQuote.vue';
import WatercolorArt from '../components/WatercolorArt.vue';
import HabitTracker from '../components/HabitTracker.vue';
import AppIcon from '../components/AppIcon.vue';
import {periodStats,rangeDays,planProgress} from '../lib/metrics.mjs';
const props=defineProps({state:{type:Object,required:true}});
const emit=defineEmits(['create','habits-change','navigate','batch','toggle','step','duplicate','edit','delete','focus','move','review-due']);
const today=useToday(),tab=ref('today'),quoteArea=ref(null);
const examEnabled=computed(()=>props.state.settings?.examToolsEnabled===true);
const examDays=computed(()=>examEnabled.value?daysUntilExam(props.state.examDate,today.value):null);
const tasks=computed(()=>props.state.tasks.filter(t=>taskOccursOn(t,today.value)));
const overdue=computed(()=>props.state.tasks.filter(t=>taskTimingState(t,today.value)==='overdue'));
const pending=computed(()=>tasks.value.filter(t=>isTaskActive(t)));
const workload=computed(()=>pending.value.map(task=>({
 task,minutes:remainingOnDay(task,today.value,props.state.sessions),start:taskDayView(task,today.value).start
})).filter(item=>item.minutes>0));
const remainingToday=computed(()=>workload.value.reduce((sum,item)=>sum+item.minutes,0));
const nextItem=computed(()=>workload.value.filter(({task})=>(task.dependsOn||[]).every(id=>props.state.tasks.some(t=>t.id===id&&t.done)))
 .sort((a,b)=>a.start.localeCompare(b.start))[0]);
const done=computed(()=>tasks.value.filter(t=>t.done));
const journal=computed(()=>props.state.settings?.appearance!=='ghibli');
const visible=computed(()=>{
 const late=tab.value==='overdue';
 const start=t=>taskDayView(t,late?undefined:today.value).start||'99:99';
 return [...(late?overdue.value:pending.value)].sort((a,b)=>start(a).localeCompare(start(b))||a.id-b.id);
});
const progress=computed(()=>Math.round(100*done.value.length/Math.max(1,done.value.length+pending.value.length)));
const minutes=computed(()=>props.state.sessions.filter(s=>s.date===today.value).reduce((sum,s)=>sum+s.minutes,0));
const dueReviews=computed(()=>props.state.notes.filter(n=>noteIsDue(n,today.value)).length);
const dayNumber=computed(()=>Number(today.value.slice(-2)));
const dayLabel=computed(()=>new Date(today.value+'T12:00:00').toLocaleDateString('zh-CN',{month:'long',weekday:'long'}).replace('月','月 · '));
const fullDate=computed(()=>new Date(today.value+'T12:00:00').toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'}));
const weekDays=computed(()=>rangeDays(today.value,7));
const weekStats=computed(()=>periodStats(props.state,weekDays.value));
const weekPlan=computed(()=>planProgress(props.state.tasks.filter(task=>weekDays.value.includes(taskScheduledDate(task))),today.value));
const goals=computed(()=>props.state.goals.slice(0,3).map(goal=>{const total=goal.chapters?.length||0,completed=goal.chapters?.filter(chapter=>chapter.done).length||0;return {...goal,total,completed,percentage:total?Math.round(completed/total*100):0};}));
function showQuote(){quoteArea.value?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'});}
</script>
<template>
<div class="native-page dashboard-page experience-home" :data-today="today">
 <header class="native-heading home-heading" :class="journal?'journal-header':'story-header'">
  <div v-if="journal" class="journal-day" aria-hidden="true"><strong>{{dayNumber}}</strong><span>{{dayLabel}}</span></div>
  <div class="home-heading-copy">
   <span v-if="!journal" class="story-date">{{fullDate}}</span>
   <h1 aria-label="今日总览"><span class="desktop-story-title">{{journal?'今日安排':'今天，按自己的节奏。'}}</span><span class="mobile-story-title">今天</span></h1>
   <p v-if="examEnabled"><button class="journal-exam-link" @click="emit('navigate','settings')">{{examText(examDays,state.examDateEstimated)}}</button></p>
   <button class="quote-jump link-button" @click="showQuote"><AppIcon name="notes"/>今天的每日格言 →</button>
  </div>
  <WatercolorArt v-if="journal" class="journal-plant"/>
  <button v-if="!journal" class="sf-button primary home-desktop-create" aria-label="新建任务" @click="emit('create')"><AppIcon name="plus"/>记下任务</button>
 </header>
 <div class="today-summary">
  <div v-if="journal" class="ink-ledger">
   <div v-for="[label,value] in [['今日任务',pending.length+done.length],['已完成',done.length],['待完成',pending.length],['专注(分)',minutes]]" :key="label" class="ink-stat">
    {{label}}<RollingCounter :value="value"/>
   </div>
   <div class="ink-gauge">
    <svg class="gauge" viewBox="0 0 168 168" aria-hidden="true">
     <circle class="gauge-bg" cx="84" cy="84" r="74"/>
     <circle class="gauge-arc" :class="{zero:!progress}" cx="84" cy="84" r="74" :style="{strokeDashoffset:464.96*(1-progress/100)}"/>
    </svg>
    <div class="gauge-center"><strong>{{progress}}%</strong><span>完成率</span></div>
   </div>
  </div>
  <span v-if="journal&&pending.length">还需 {{remainingToday}} 分钟</span>
  <span v-if="!journal">已完成 {{done.length}} / {{pending.length+done.length}} 项 · 专注 {{minutes}} 分钟<span v-if="pending.length"> · 还需 {{remainingToday}} 分钟</span></span>
  <button v-if="nextItem&&!['running','paused'].includes(state.focusDraft?.status)" class="link-button next-focus" style="white-space:normal;overflow-wrap:anywhere" @click="emit('focus',nextItem.task.id)">下一项 · {{nextItem.start}} {{nextItem.task.title}} · {{nextItem.minutes}} 分钟 → 开始专注</button>
  <button v-else class="link-button" @click="emit('navigate','focus')">{{state.focusDraft?.status==='running'?'查看进行中的专注':state.focusDraft?.status==='paused'?'继续专注':'开始专注'}}</button>
  <button v-if="dueReviews" class="link-button" @click="emit('review-due')">复习 {{dueReviews}} 道错题</button>
 </div>
 <div class="home-workspace"><div class="home-task-column">
  <section class="task-workspace">
   <div class="workspace-toolbar home-secondary-tools"><div v-glide class="plain-tabs glide"><button :class="{active:tab==='today'}" @click="tab='today'">今天 <small>{{pending.length}}</small></button><button v-if="overdue.length" :class="{active:tab==='overdue'}" @click="tab='overdue'">逾期 <small>{{overdue.length}}</small></button></div><button class="link-button home-plan-link" @click="emit('navigate','plan')">查看计划</button><button class="sf-button secondary home-mobile-create" @click="emit('create')"><AppIcon name="plus"/>新建任务</button></div>
   <p v-if="!visible.length" class="empty-state">{{tab==='today'?'今天没有待完成任务。添加一项，或开始复习。':'逾期任务已处理完。'}}</p>
   <TaskRows v-else @navigate="page=>emit('navigate',page)" :tasks="visible" :date="tab==='overdue'?undefined:today"  :presentation="journal?'journal':'story'" :show-date="tab==='overdue'" @batch="p=>emit('batch',p)" @toggle="id=>emit('toggle',id)" @edit="t=>emit('edit',t)" @duplicate="t=>emit('duplicate',t)" @step="p=>emit('step',p)" @delete="t=>emit('delete',t)" @focus="id=>emit('focus',id)" @move="p=>emit('move',p)"/>
   <details v-if="done.length" class="completed-tasks"><summary>已完成 {{done.length}} 项</summary><TaskRows @navigate="page=>emit('navigate',page)" :tasks="done" :date="today" :presentation="journal?'journal':'story'" @batch="p=>emit('batch',p)" @toggle="id=>emit('toggle',id)" @edit="t=>emit('edit',t)" @duplicate="t=>emit('duplicate',t)" @step="p=>emit('step',p)" @delete="t=>emit('delete',t)"/></details>
  </section>
  <HabitTracker :habits="state.habits||[]" :logs="state.habitLogs||[]" :today="today" @change="emit('habits-change',$event)"/>
  <div v-if="journal" ref="quoteArea" class="home-quote-area"><DailyQuote :date="today" :appearance="state.settings?.appearance" class="home-daily-quote"/></div>
 </div><aside v-if="!journal" class="home-side"><div ref="quoteArea" class="home-quote-area"><DailyQuote :date="today" appearance="ghibli" class="home-daily-quote"/></div></aside></div>
 <section class="overview-progress" aria-label="每周与长期学习进度">
  <header class="overview-progress-heading"><div><span class="eyebrow">持续向前</span><h2>本周与长期进度</h2></div></header>
  <div class="overview-progress-grid">
   <article class="sf-panel overview-week-card"><header><div><span class="overview-card-kicker">最近 7 天</span><h3>每周学习</h3></div><AppIcon name="stats"/></header><div class="overview-week-stats"><div><strong>{{Math.floor(weekStats.total/60)}}<small>小时</small><span v-if="weekStats.total%60"> {{weekStats.total%60}}<small>分</small></span></strong><span>累计专注</span></div><div><strong>{{weekPlan.completed}}<small> / {{weekPlan.due}}</small></strong><span>到期任务完成</span></div><div><strong>{{weekStats.avg}}<small> 分钟</small></strong><span>日均专注</span></div></div><div class="overview-progress-track"><i :style="{width:`${weekPlan.percentage||0}%`}"/></div><p class="overview-progress-caption">{{weekPlan.due?`近 7 天到期任务完成 ${weekPlan.percentage}%${weekPlan.upcoming?` · 另有 ${weekPlan.upcoming} 项待安排日期到来` : ''}`:'近 7 天还没有到期任务'}}</p><button class="link-button" @click="emit('navigate','stats')">查看完整统计 →</button></article>
   <article class="sf-panel overview-goals-card"><header><div><span class="overview-card-kicker">{{examEnabled?examText(examDays,state.examDateEstimated):'持续积累'}}</span><h3>长期目标</h3></div><AppIcon name="growth"/></header><div v-if="goals.length" class="overview-goal-list"><div v-for="goal in goals" :key="goal.id" class="overview-goal"><div class="overview-goal-copy"><strong>{{goal.title}}</strong><span>{{goal.subject}} · {{goal.completed}} / {{goal.total}} 章</span></div><b>{{goal.percentage}}%</b><div class="overview-progress-track"><i :style="{width:`${goal.percentage}%`}"/></div></div></div><p v-else class="overview-goals-empty">还没有添加长期目标。设置一个目标和阶段，让进度显示在这里。</p><button class="link-button" @click="emit('navigate','growth')">{{goals.length?'管理目标与复盘':'设置学习目标'}} →</button></article>
  </div>
 </section>
</div>
</template>
<style scoped>
.today-summary{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;padding:10px 0;border-block:1px solid var(--line);color:var(--muted);font-size:12px}
.today-summary .link-button{min-height:32px;font-size:12px}
.overview-progress{margin:24px 0 10px}.overview-progress-heading{display:flex;align-items:end;justify-content:space-between;gap:12px;margin-bottom:12px}.overview-progress-heading h2{font-size:18px;margin:3px 0 0}.overview-progress-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}.overview-progress-grid>.sf-panel{margin:0;padding:17px 18px;border-radius:12px}.overview-progress-grid article>header{display:flex;align-items:center;justify-content:space-between}.overview-progress-grid article>header .app-icon{width:20px;height:20px;color:var(--agent-accent)}.overview-card-kicker{font-size:10px;color:var(--muted)}.overview-progress-grid h3{font-size:14px;margin:3px 0 0}.overview-week-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:18px 0 13px}.overview-week-stats>div{display:grid;gap:4px}.overview-week-stats strong{font-size:19px;white-space:nowrap}.overview-week-stats strong small{font-size:11px;font-weight:500;color:var(--muted)}.overview-week-stats>div>span,.overview-progress-caption{font-size:10px;color:var(--muted)}.overview-progress-track{height:5px;border-radius:8px;background:var(--surface-soft);overflow:hidden}.overview-progress-track i{display:block;height:100%;border-radius:inherit;background:var(--agent-accent);transition:width .25s}.overview-progress-caption{margin:7px 0 9px;line-height:1.6}.overview-progress-grid article>.link-button{font-size:11px}.overview-goal-list{display:grid;gap:12px;margin:15px 0}.overview-goal{display:grid;grid-template-columns:1fr auto;gap:6px 10px;align-items:center}.overview-goal-copy{display:grid;gap:3px;min-width:0}.overview-goal-copy strong{font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.overview-goal-copy span{font-size:10px;color:var(--muted)}.overview-goal>b{font-size:12px;color:var(--agent-accent)}.overview-goal>.overview-progress-track{grid-column:1/-1}.overview-goals-empty{min-height:65px;margin:16px 0;font-size:11px;line-height:1.7;color:var(--muted)}.app-shell[data-appearance=ghibli] .overview-progress-grid>.sf-panel{border-radius:18px 22px 17px 20px}.app-shell[data-appearance=journal] .overview-progress-grid>.sf-panel{background:var(--surface-soft)}
@media(max-width:700px){.overview-progress{margin:20px 0 8px}.overview-progress-heading h2{font-size:16px}.overview-progress-heading>.link-button{font-size:10px}.overview-progress-grid{grid-template-columns:1fr;gap:10px}.overview-week-stats strong{font-size:18px}}
</style>
