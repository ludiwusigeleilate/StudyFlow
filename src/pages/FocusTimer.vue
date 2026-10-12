<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { localDay } from '../lib/planner.mjs';
import { focusElapsedSeconds, POMODORO_SECONDS } from '../lib/focus-core.mjs';

const props = defineProps({ state: {type:Object,required:true}, draft:{type:Object,required:true},now:{type:Number,required:true} });
const emit = defineEmits(['start','pause','finish','discard','task','mode']);
const elapsed = computed(() => focusElapsedSeconds(props.draft,props.now));
const isRunning = computed(() => props.draft.status === 'running');
const isPaused = computed(() => props.draft.status === 'paused');
const hasProgress = computed(() => elapsed.value > 0);
const isPomodoro = computed(() => props.draft.mode === 'pomodoro');
const remaining = computed(() => isPomodoro.value ? Math.max(0, POMODORO_SECONDS - elapsed.value) : elapsed.value);
const clock = computed(() => `${String(Math.floor(remaining.value/60)).padStart(2,'0')}:${String(remaining.value%60).padStart(2,'0')}`);
const circlePercent = computed(() => isPomodoro.value ? Math.min(100,elapsed.value/POMODORO_SECONDS*100) : Math.min(100,elapsed.value/(60*60)*100));
const selected = computed(() => props.state.tasks.find(t => t.id === props.draft.taskId));
const locked = computed(() => isRunning.value || hasProgress.value);
const today = localDay();
const todaySessions = computed(() => props.state.sessions.filter(s => s.date === today));
const todayMinutes = computed(() => todaySessions.value.reduce((total,s) => total+s.minutes,0));
const totalSessions = computed(() => props.state.sessions.length);
const recentSessions = computed(() => [...props.state.sessions].slice(-5).reverse().map(s => ({
  ...s, task: props.state.tasks.find(t => t.id === s.taskId)?.title || `${s.subject} 自由专注`,
})));
const breakLength=ref(5);
const breakEndsAt=ref(0);
const breakNow=ref(Date.now());
let breakNotified=false;
const breakSeconds=computed(()=>Math.max(0,Math.ceil((breakEndsAt.value-breakNow.value)/1000)));
const breakClock=computed(()=>`${String(Math.floor(breakSeconds.value/60)).padStart(2,'0')}:${String(breakSeconds.value%60).padStart(2,'0')}`);
function beginBreak(){
  if(isRunning.value)return;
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
    window.studyflowDesktop?.focusNotify?.('break-done')?.catch?.(()=>{});
  }
},1000);
onBeforeUnmount(()=>clearInterval(breakTicker));
</script>

<template>
  <div class="native-page focus-page">
    <header class="native-heading"><div><div class="eyebrow">学习工具 / 计时</div><h1>专注计时</h1><p class="subtle">一次只做好一件事，专注时间会自动汇入统计。</p></div><span class="focus-status-pill" :class="draft.status">{{ isRunning ? '● 专注进行中' : isPaused ? 'Ⅱ 已暂停' : '○ 准备开始' }}</span></header>
    <div v-if="draft.interrupted" class="recovery-banner" role="status"><span class="recovery-icon">↺</span><div><strong>已找回上次的专注进度</strong><p>应用上次中断后，计时已安全暂停。只恢复最近已保存的时间，不把退出或休眠时段算作学习。</p></div></div>
    <div class="focus-grid"><div class="focus-left">
      <section class="sf-panel focus-task-panel"><div class="panel-heading"><div><h3>当前学习任务</h3><p>选择一件事，给它一段完整的时间</p></div><span class="soft-pill">学习专注</span></div>
        <select class="focus-task-select" :disabled="locked" :value="draft.taskId ?? ''" aria-label="选择当前学习任务" @change="emit('task',Number($event.target.value))"><option v-if="!state.tasks.length" value="">暂无任务</option><option v-if="!selected && draft.taskId" :value="draft.taskId">已删除的任务 · {{ draft.subject }}</option><option v-for="task in state.tasks" :key="task.id" :value="task.id">{{ task.subject }} · {{ task.title }}</option></select>
        <div class="focus-mode-tabs"><button :class="{active:!isPomodoro}" :disabled="locked" @click="emit('mode','stopwatch')"><span>◷</span> 正计时</button><button :class="{active:isPomodoro}" :disabled="locked" @click="emit('mode','pomodoro')"><span>◉</span> 番茄钟 · 25 分钟</button></div>
        <p v-if="locked" class="focus-selector-tip">要切换任务或模式，请先结束并保存，或舍弃本次计时。</p>
      </section>
      <section class="focus-stage"><div class="focus-stage-decor"></div><div class="focus-stage-label">{{ isPomodoro ? '番茄钟 · 25 分钟' : '正计时模式' }}</div><div class="focus-clock-ring" :style="{'--focus-progress':`${circlePercent}%`}"><div class="focus-clock-inner"><span class="focus-clock" role="timer" :aria-label="`计时 ${clock}`">{{ clock }}</span><span class="focus-clock-sub">{{ isPomodoro ? '剩余专注时间' : '本次有效学习时间' }}</span></div></div><p class="focus-stage-description">{{ isPomodoro ? '25 分钟认真学习，完成后休息 5 分钟。' : '休息时按下暂停，只有专注的时间会计入记录。' }}</p>
        <div class="focus-buttons"><button v-if="!isRunning" class="focus-main-button" :disabled="!draft.taskId" @click="emit('start')">▶ {{ hasProgress ? '继续专注' : '开始专注' }}</button><button v-else class="focus-main-button" @click="emit('pause')">Ⅱ 暂停计时</button><button class="focus-finish-button" :disabled="!hasProgress" @click="emit('finish')">结束并保存</button></div>
        <button v-if="hasProgress && !isRunning" class="focus-discard-button" @click="emit('discard')">舍弃本次计时</button>
      </section>
    </div><div class="focus-right"><section class="sf-panel"><div class="panel-heading"><div><h3>今日专注概况</h3><p>{{ today }} · 真实学习记录</p></div></div><div class="focus-summary-row"><span>今日累计</span><strong>{{ Math.floor(todayMinutes/60) }} 小时 {{ todayMinutes%60 }} 分钟</strong></div><div class="focus-summary-row"><span>今日专注次数</span><strong>{{ todaySessions.length }} 次</strong></div><div class="focus-summary-row"><span>全部已保存记录</span><strong>{{ totalSessions }} 次</strong></div><div class="focus-summary-row"><span>本次状态</span><strong>{{ isRunning ? '进行中' : isPaused ? '等待继续' : '待开始' }}</strong></div></section>
      <section class="sf-panel"><div class="panel-heading"><div><h3>最近的学习记录</h3><p>结束并保存后会自动更新</p></div></div><div v-if="!recentSessions.length" class="empty-state">暂无学习记录，开始第一次专注吧。</div><div v-for="item in recentSessions" :key="item.id" class="focus-history-row"><span class="history-dot"></span><div><strong>{{ item.task }}</strong><small>{{ item.date }} · {{ item.subject }}</small></div><b>{{ item.minutes }} 分</b></div></section>
      <section class="sf-panel"><div class="panel-heading"><div><h3>休息计时</h3><p>独立计时，不计入有效学习时长</p></div><span class="soft-pill">{{breakEndsAt?'进行中':'可选'}}</span></div><div v-if="breakEndsAt" class="break-running"><strong>{{breakClock}}</strong><button class="sf-button secondary" @click="cancelBreak">结束休息</button></div><div v-else class="break-actions"><select v-model.number="breakLength" class="focus-task-select" aria-label="休息时长"><option :value="5">短休息 · 5 分钟</option><option :value="15">长休息 · 15 分钟</option></select><button class="sf-button secondary" :disabled="isRunning" @click="beginBreak">开始休息</button></div><p class="setting-hint">休息结束时发送 Windows 通知。关闭程序后无法提醒；应用运行时不将休息计入专注记录。</p></section>
      <div class="focus-hint"><span>i</span><p>计时会在窗口隐藏到系统托盘时继续运行，并每 15 秒保存一个检查点。异常退出或检测到长时间中断时会安全暂停，避免误记时长。</p></div>
    </div></div>
  </div>
</template>
