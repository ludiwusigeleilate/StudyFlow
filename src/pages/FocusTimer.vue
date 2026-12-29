<script setup>
import {isTaskActive,taskOccursOn} from '../lib/task-schedule.mjs';
import {inject} from 'vue';
import {SUBJECTS_KEY,DEFAULT_SUBJECTS} from '../lib/subjects.mjs';
const subjects=inject(SUBJECTS_KEY,{value:DEFAULT_SUBJECTS});
import {useToday} from '../lib/day-clock.mjs';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { focusElapsedSeconds, focusTargetSeconds, POMODORO_SECONDS } from '../lib/focus-core.mjs';
import {taskRemainingMinutes} from '../lib/task-progress.mjs';
import {taskCategoryLabel} from '../lib/task-details.mjs';
import { prepareFocusAudio } from '../lib/focus-sound.mjs';

const props = defineProps({ state: {type:Object,required:true}, draft:{type:Object,required:true},now:{type:Number,required:true} });
const emit = defineEmits(['start','pause','finish','discard','task','subject','mode','duration','delete-task','delete-session','break-finish']);
const elapsed = computed(() => focusElapsedSeconds(props.draft,props.now));
const isRunning = computed(() => props.draft.status === 'running');
const isPaused = computed(() => props.draft.status === 'paused');
const hasProgress = computed(() => elapsed.value > 0);
const isCountdown = computed(() => props.draft.mode !== 'stopwatch');
const targetSeconds=computed(()=>focusTargetSeconds(props.draft,selected.value));
const remaining = computed(() => isCountdown.value ? Math.max(0, (targetSeconds.value??0) - elapsed.value) : elapsed.value);
const clock = computed(() => `${String(Math.floor(remaining.value/60)).padStart(2,'0')}:${String(remaining.value%60).padStart(2,'0')}`);
const circlePercent = computed(() => isCountdown.value ? Math.min(100,elapsed.value/(targetSeconds.value||POMODORO_SECONDS)*100) : Math.min(100,elapsed.value/(60*60)*100));
const selected = computed(() => props.state.tasks.find(t => t.id === props.draft.taskId));
const selectedRemaining = computed(() => selected.value?taskRemainingMinutes(selected.value):0);
const countdownUnavailable = computed(() => props.draft.mode==='task-countdown'&&selectedRemaining.value===0);
const locked = computed(() => isRunning.value || hasProgress.value);
const today=useToday();
const availableTasks=computed(()=>props.state.tasks.filter(task=>task.id===props.draft.taskId||(isTaskActive(task)&&taskOccursOn(task,today.value))));
const todaySessions = computed(() => props.state.sessions.filter(s => s.date === today.value));
const todayMinutes = computed(() => todaySessions.value.reduce((total,s) => total+s.minutes,0));
const recentSessions = computed(() => [...todaySessions.value].slice(-5).reverse().map(s => ({
  ...s, task: props.state.tasks.find(t => t.id === s.taskId)?.title || `${s.subject} ${s.taskId?'已删除的任务':'自由专注'}`,
})));
const breakLength=ref(5);
const breakEndsAt=ref(0);
const breakNow=ref(Date.now());
let breakNotified=false;
const breakSeconds=computed(()=>Math.max(0,Math.ceil((breakEndsAt.value-breakNow.value)/1000)));
const breakClock=computed(()=>`${String(Math.floor(breakSeconds.value/60)).padStart(2,'0')}:${String(breakSeconds.value%60).padStart(2,'0')}`);
function beginBreak(){
  if(isRunning.value)return;
  prepareFocusAudio();
  breakNotified=false;
  breakNow.value=Date.now();
  breakEndsAt.value=breakNow.value+breakLength.value*60_000;
}
function cancelBreak(){breakEndsAt.value=0;breakNotified=true;}
watch(isRunning,running=>{if(running&&breakEndsAt.value)cancelBreak();});
const breakTicker=setInterval(()=>{
  breakNow.value=Date.now();
  if(breakEndsAt.value>0&&breakNow.value>=breakEndsAt.value&&!breakNotified){
    breakNotified=true;breakEndsAt.value=0;
    emit('break-finish');
  }
},1000);
onBeforeUnmount(()=>clearInterval(breakTicker));
</script>

<template><div class="native-page focus-page">
<header class="native-heading"><div><h1>专注计时</h1></div><span class="subtle">{{isRunning?'进行中':isPaused?'已暂停':'准备开始'}} · 今日 {{todayMinutes}} 分钟</span></header>
<p v-if="draft.interrupted" class="recovery-banner" role="status">已恢复上次进度，计时已暂停。</p>
<div class="focus-workspace"><div class="focus-selection"><label class="focus-task-field"><span>本次任务</span><select class="focus-task-select" :disabled="locked" :value="draft.free?0:draft.taskId??''" aria-label="选择今天的任务" @change="emit('task',Number($event.target.value))"><option v-if="!draft.taskId&&!draft.free" value="">选择今天的任务</option><option :value="0">自由专注（不关联任务）</option><option v-if="!selected&&draft.taskId&&!draft.free" :value="draft.taskId">已删除的任务 · {{draft.subject}}</option><option v-for="task in availableTasks" :key="task.id" :value="task.id">{{task.subject||taskCategoryLabel(task)}} · {{task.title}} · 剩余 {{taskRemainingMinutes(task)}} 分钟{{taskOccursOn(task,today)?'':'（计划 '+task.due+'）'}}</option></select></label><button v-if="selected" class="link-button" :disabled="locked" @click="emit('delete-task',selected)">删除当前任务</button><select v-if="draft.free" class="focus-subject-select" aria-label="自由专注科目" :disabled="locked" :value="draft.subject" @change="emit('subject',$event.target.value)"><option v-for="s in subjects" :key="s">{{s}}</option><option value="其他">其他 / 日常</option></select><div v-if="selected&&selected.title.length>14" class="focus-detail">{{selected.title}} · 剩余 {{selectedRemaining}} 分钟</div><div v-glide class="focus-mode-tabs glide"><button :class="{active:draft.mode==='stopwatch'}" :disabled="locked" @click="emit('mode','stopwatch')">正计时</button><button :class="{active:draft.mode==='pomodoro'}" :disabled="locked" @click="emit('mode','pomodoro')">番茄 25 分钟</button><button :class="{active:draft.mode==='task-countdown'}" :disabled="locked||!selected||selectedRemaining===0" title="按任务剩余时长倒数" @click="emit('mode','task-countdown')">任务时长</button><button :class="{active:draft.mode==='countdown'}" :disabled="locked" @click="emit('mode','countdown')">自定时长</button></div><label v-if="draft.mode==='countdown'" class="focus-duration-field"><span>倒计时分钟</span><input type="number" min="5" max="600" step="5" :disabled="locked" :value="draft.customMinutes" @change="emit('duration',Number($event.target.value))"></label></div>
<section class="focus-stage"><div class="dial" :style="{'--sweep':circlePercent+'%'}"><div><span class="focus-clock" role="timer" :aria-label="`计时 ${clock}`">{{clock}}</span><span class="focus-clock-sub">{{isCountdown?'剩余时间':'本次专注'}}<template v-if="draft.mode==='task-countdown'&&selected"> · 任务剩余 {{selectedRemaining}} 分钟</template></span></div></div><p v-if="countdownUnavailable" class="setting-hint">该任务时长已用完，可标记完成或编辑剩余量。</p><div class="focus-buttons"><button v-if="!isRunning" class="focus-main-button" :disabled="(!draft.taskId&&!draft.free)||countdownUnavailable" @click="emit('start')">{{hasProgress?'继续专注':'开始专注'}}</button><button v-else class="focus-main-button" @click="emit('pause')">暂停计时</button><button class="focus-finish-button" :disabled="!hasProgress" @click="emit('finish')">结束并保存</button></div><button v-if="hasProgress&&!isRunning" class="focus-discard-button" @click="emit('discard')">舍弃本次计时</button><p v-if="locked" class="setting-hint">切换任务前，请先结束并保存。</p></section>
<div class="focus-rest"><span>休息</span><div v-if="breakEndsAt" class="break-running"><strong>{{breakClock}}</strong><button class="link-button" @click="cancelBreak">结束休息</button></div><div v-else class="break-actions"><select v-model.number="breakLength" aria-label="休息时长"><option :value="5">5 分钟</option><option :value="15">15 分钟</option></select><button class="link-button" :disabled="isRunning" @click="beginBreak">开始休息</button></div></div>
<details class="focus-records"><summary>最近的学习记录<span>{{todaySessions.length}} 次今日专注</span></summary><p v-if="!recentSessions.length" class="empty-state">结束并保存后，记录会显示在这里。</p><div v-for="item in recentSessions" :key="item.id" class="focus-history-row"><div><strong>{{item.task}}</strong><small>{{item.date}} · {{item.subject}}</small></div><b>{{item.minutes}} 分</b><button class="link-button" :aria-label="`删除专注记录：${item.task}`" @click="emit('delete-session',item.id)">删除</button></div></details></div></div></template>
