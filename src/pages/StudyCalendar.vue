<script setup>
import {isTaskActive,taskOccursOn,taskStatus,taskBlocks,remainingOnDay} from '../lib/task-schedule.mjs';
import {useToday} from '../lib/day-clock.mjs';
import {computed,ref,watch} from 'vue';
import {dayMinutes,isStudyDay,monthDates,shiftMonth,planProgress,monthPlanProgress} from '../lib/metrics.mjs';
const props=defineProps({state:{type:Object,required:true}});
const emit=defineEmits(['move','month','date','navigate','add-event','edit-event','toggle-event','delete-event']);
const today=useToday();
const currentMonth=computed(()=>props.state.calendarMonth||today.value.slice(0,7));
const selected=computed(()=>props.state.calendarDate||today.value);
const month=computed(()=>monthDates(currentMonth.value));
const monthStats=computed(()=>monthPlanProgress(props.state,currentMonth.value,today.value));
const selectedTasks=computed(()=>props.state.tasks.filter(t=>taskOccursOn(t,selected.value)));
const selectedEvents=computed(()=>(props.state.events||[]).filter(event=>event.date===selected.value).sort((a,b)=>a.time.localeCompare(b.time)));
const selectedProgress=computed(()=>planProgress(selectedTasks.value,today.value));
const selectedMinutes=computed(()=>dayMinutes(props.state.sessions,selected.value));
const picked=ref([]),target=ref(''),dragged=ref(null);
const movable=t=>isTaskActive(t)&&!t.locked&&t.due===selected.value;
watch(selected,()=>{picked.value=[];target.value='';});
watch(selectedTasks,list=>{picked.value=picked.value.filter(id=>list.some(t=>t.id===id&&movable(t)));});
function drop(day){
 if(dragged.value===null)return;
 if(!picked.value.includes(dragged.value))picked.value=[dragged.value];
 target.value=day;dragged.value=null;
}
const series=computed(()=>{
 const groups=new Map();
 for(const t of props.state.tasks){
  if(!t.seriesId||!t.due?.startsWith(currentMonth.value))continue;
  if(!groups.has(t.seriesId))groups.set(t.seriesId,[]);
  groups.get(t.seriesId).push(t);
 }
 return [...groups.values()].filter(list=>list.length>1).map(list=>list.sort((a,b)=>a.due.localeCompare(b.due)));
});
function dayProgress(day){return planProgress(props.state.tasks.filter(t=>taskOccursOn(t,day)),today.value);}
function dayEventCount(day){return (props.state.events||[]).filter(event=>event.date===day&&!event.done).length;}
function percent(value){return value===null?'—':`${value}%`;}
</script>
<template>
<div class="native-page calendar-page">
  <header class="native-heading"><div><div class="eyebrow">计划执行 / 日历</div><h1>计划与日历</h1></div><div class="settings-actions"><button class="sf-button secondary" @click="emit('navigate','plan')">任务视图</button><button class="sf-button secondary" @click="emit('date',today)">回到今天</button></div></header>
  <p v-if="monthStats.paused||monthStats.skipped" class="setting-hint">{{currentMonth}}：暂停 {{monthStats.paused}} 项 · 跳过 {{monthStats.skipped}} 项。任务按首个计划日期计入月度总数。</p><div class="calendar-period-summary"><span>{{currentMonth}} · 完成 {{monthStats.completed}} / {{monthStats.due}} 项</span><span>专注 {{((monthStats.minutes)/60).toFixed(1)}} 小时</span></div>
  <div class="calendar-columns">
    <section class="sf-panel"><div class="panel-heading"><div><h3>{{month.year}} 年 {{month.month}} 月 · 计划执行</h3><p>每个日期显示任务完成数；圆点标识学习活动</p></div><div class="calendar-month-nav"><button class="tiny-action" @click="emit('month',shiftMonth(currentMonth,-1))">‹ 上个月</button><button class="tiny-action" @click="emit('month',shiftMonth(currentMonth,1))">下个月 ›</button></div></div>
      <div class="calendar-month-grid"><span v-for="d in ['一','二','三','四','五','六','日']" :key="d" class="cal-week-title">周{{d}}</span><span v-for="n in month.offset" :key="`blank-${n}`" class="cal-blank"></span><button v-for="day in month.dates" :key="day" class="calendar-month-day" :data-date="day" @dragover.prevent @drop.prevent="drop(day)" :class="{active:day===selected,today:day===today,studied:isStudyDay(state,day),finished:dayProgress(day).percentage===100&&dayProgress(day).due>0}" @click="emit('date',day)"><span>{{Number(day.slice(-2))}}</span><small v-if="dayProgress(day).due">{{dayProgress(day).completed}}/{{dayProgress(day).due}}</small><small v-else-if="dayEventCount(day)">事 {{dayEventCount(day)}}</small><small v-else-if="state.checkins.includes(day)">✓</small><i :style="{opacity:dayMinutes(state.sessions,day)?Math.min(1,0.2+dayMinutes(state.sessions,day)/180):0}" class="cal-heat"></i></button></div>
      <div class="cal-legend"><i class="cal-legend-dot"></i>有学习记录 <span>绿色日期：已到期任务全完成</span><span>点击日期查看计划</span></div>
    </section>
    <div class="panel-stack">
      <details v-for="list in series" :key="list[0].seriesId" class="sf-panel calendar-series">
        <summary>{{list[0].title}} · 本月重复 {{list.length}} 次</summary>
        <button v-for="item in list" :key="item.id" class="link-button" @click="emit('date',item.due)">{{item.due.slice(5)}} {{item.done?'✓':''}}</button>
      </details>      <section class="sf-panel"><div class="panel-heading"><div><h3>{{selected}} 日程</h3><p>{{selected===today?'今天':selected<today?'回顾这一天':'未来安排'}} · 学习计划与日常事件分开管理</p></div><button class="sf-button secondary" @click="emit('add-event',selected)">＋ 添加事件</button></div><div class="focus-summary-row"><span>有效学习时长</span><strong>{{selectedMinutes}} 分</strong></div><div class="focus-summary-row"><span>学习计划</span><strong>{{selectedProgress.completed}} / {{selectedProgress.due}} 项</strong></div><div v-if="!selectedTasks.length&&!selectedEvents.length" class="empty-state">当天还没有安排。</div>
      <div v-if="picked.length" class="settings-actions calendar-move">
        <label>将 {{picked.length}} 项移至 <input type="date" v-model="target"></label>
        <button class="sf-button primary" :disabled="!target||target===selected" @click="emit('move',{ids:picked,date:target})">确认改期</button>
        <button class="link-button" @click="picked=[];target=''">取消</button>
      </div>
      <div v-for="task in selectedTasks" :key="task.id" class="calendar-task-row" :draggable="movable(task)" @dragstart="dragged=task.id;$event.dataTransfer.setData('text/plain',String(task.id))" @dragend="dragged=null">
        <input v-if="movable(task)" type="checkbox" style="width:20px;height:20px" v-model="picked" :value="task.id" :aria-label="'选择改期 '+task.title">
        <span v-else :class="{done:task.done}">{{task.done?'✓':'○'}}</span><div><strong>{{task.title}}</strong><small>{{task.subject||'未指定科目'}} · {{taskStatus(task)==='paused'?'已暂停':taskStatus(task)==='skipped'?'已跳过':task.done?'已完成':'待完成'}}<span v-if="isTaskActive(task)"> · {{task.scheduleBlocks?.length?'当日':''}}剩余 {{remainingOnDay(task,selected,state.sessions)}} 分钟</span><span v-for="block in taskBlocks(task).filter(b=>b.date===selected)" :key="block.id"> · {{block.start}}—{{block.end}}</span></small></div></div><div v-for="event in selectedEvents" :key="event.id" class="calendar-task-row calendar-event-row"><button class="event-check" :aria-label="event.done?'标记未完成':'标记完成'" @click="emit('toggle-event',event.id)">{{event.done?'✓':'○'}}</button><button class="event-summary" type="button" @click="emit('edit-event',event)"><strong :class="{done:event.done}">{{event.title}}</strong><small>{{event.time}} · {{event.minutesBefore?'提前 '+event.minutesBefore+' 分钟':'准时'}}提醒 · {{event.sound?'有提示音':'静音'}}</small></button><button class="tiny-action" aria-label="删除事件" @click="emit('delete-event',event.id)">删除</button></div><button v-if="selectedTasks.length" class="link-button" @click="emit('navigate','plan')">打开学习计划 →</button></section><details class="calendar-detail-summary"><summary>本月汇总</summary><section class="sf-panel"><div class="panel-heading"><div><h3>本月计划完成情况</h3><p>{{currentMonth}} · 截至今天或已提前完成的任务</p></div></div><div class="completion-score"><strong>{{percent(monthStats.percentage)}}</strong><div class="stats-subject-track"><div :style="{width:`${monthStats.percentage??0}%`,background:'#5aba9c'}"></div></div></div><div class="focus-summary-row"><span>已完成 / 到期任务</span><strong>{{monthStats.completed}} / {{monthStats.due}}</strong></div><div class="focus-summary-row"><span>到期未完成</span><strong>{{monthStats.pending}} 项</strong></div><div class="focus-summary-row"><span>未来待执行</span><strong>{{monthStats.upcoming}} 项</strong></div><div class="focus-summary-row"><span>到期任务预计时长 / 已完成</span><strong>{{(monthStats.dueMinutes/60).toFixed(1)}} / {{(monthStats.completedMinutes/60).toFixed(1)}} 小时</strong></div><div class="focus-summary-row"><span>本月累计学习日</span><strong>{{monthStats.studyDays}} 天</strong></div></section></details></div>
  </div>
</div>
</template>
<style scoped>
.calendar-event-row{align-items:center}.event-check{border:0;background:transparent;color:var(--muted);padding:4px;font-size:16px}.event-summary{flex:1;min-width:0;text-align:left;border:0;background:transparent;color:var(--ink);padding:0;cursor:pointer}.event-summary strong,.event-summary small{overflow-wrap:anywhere}.event-summary strong.done{text-decoration:line-through;color:var(--muted)}
</style>
