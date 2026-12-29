<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { localDay } from '../lib/planner.mjs';
import { focusElapsedSeconds, POMODORO_SECONDS } from '../lib/focus-core.mjs';
import { SUBJECT_COLORS } from '../lib/palette.mjs';
import RollingCounter from '../components/bencho/RollingCounter.vue';
import SlideConfirm from '../components/bencho/SlideConfirm.vue';

const props = defineProps({ state: { type: Object, required: true }, draft: { type: Object, required: true }, now: { type: Number, required: true } });
const emit = defineEmits(['start', 'pause', 'finish', 'discard', 'task', 'mode']);

const elapsed = computed(() => focusElapsedSeconds(props.draft, props.now));
const isRunning = computed(() => props.draft.status === 'running');
const isPaused = computed(() => props.draft.status === 'paused');
const hasProgress = computed(() => elapsed.value > 0);
const isPomodoro = computed(() => props.draft.mode === 'pomodoro');
const remaining = computed(() => isPomodoro.value ? Math.max(0, POMODORO_SECONDS - elapsed.value) : elapsed.value);
const clock = computed(() => `${String(Math.floor(remaining.value / 60)).padStart(2, '0')}:${String(remaining.value % 60).padStart(2, '0')}`);
const circlePercent = computed(() => isPomodoro.value ? Math.min(100, elapsed.value / POMODORO_SECONDS * 100) : Math.min(100, elapsed.value / (60 * 60) * 100));
const selected = computed(() => props.state.tasks.find(t => t.id === props.draft.taskId));
const locked = computed(() => isRunning.value || hasProgress.value);
const today = localDay();
const todaySessions = computed(() => props.state.sessions.filter(s => s.date === today));
const todayMinutes = computed(() => todaySessions.value.reduce((total, s) => total + s.minutes, 0));
const todayHours = computed(() => Math.floor(todayMinutes.value / 60));
const todayRest = computed(() => todayMinutes.value % 60);
const totalSessions = computed(() => props.state.sessions.length);
const recentSessions = computed(() => [...props.state.sessions].slice(-5).reverse().map(s => ({
  ...s,
  task: props.state.tasks.find(t => t.id === s.taskId)?.title || `${s.subject} 自由专注`,
})));
const statusText = computed(() => isRunning.value ? '专注进行中' : isPaused.value ? '已暂停' : '准备开始');
const statusClass = computed(() => isRunning.value ? 'running' : isPaused.value ? 'paused' : 'idle');
const currentLabel = computed(() => {
  if (!props.draft.taskId) return '尚未选择任务';
  if (!selected.value) return `已删除的任务 · ${props.draft.subject}`;
  return `${selected.value.subject} · ${selected.value.title}`;
});

const breakLength = ref(5);
const breakEndsAt = ref(0);
const breakNow = ref(Date.now());
let breakNotified = false;
const breakSeconds = computed(() => Math.max(0, Math.ceil((breakEndsAt.value - breakNow.value) / 1000)));
const breakClock = computed(() => `${String(Math.floor(breakSeconds.value / 60)).padStart(2, '0')}:${String(breakSeconds.value % 60).padStart(2, '0')}`);
function beginBreak() {
  if (isRunning.value) return;
  breakNotified = false;
  breakNow.value = Date.now();
  breakEndsAt.value = breakNow.value + breakLength.value * 60_000;
}
function cancelBreak() { breakEndsAt.value = 0; breakNotified = true; }
watch(isRunning, running => { if (running && breakEndsAt.value) cancelBreak(); });
const breakTicker = setInterval(() => {
  breakNow.value = Date.now();
  if (breakEndsAt.value > 0 && breakNow.value >= breakEndsAt.value && !breakNotified) {
    breakNotified = true; breakEndsAt.value = 0;
    window.studyflowDesktop?.focusNotify?.('break-done')?.catch?.(() => {});
  }
}, 1000);
onBeforeUnmount(() => clearInterval(breakTicker));
</script>

<template>
  <div class="native-page focus-page">
    <header class="page-head">
      <div>
        <h1>专注计时</h1>
      </div>
      <span class="focus-status-pill" :class="statusClass"><i></i>{{ statusText }}</span>
    </header>

    <div v-if="draft.interrupted" class="recovery-banner" role="status">
      <span class="recovery-icon">↺</span>
      <div><strong>已找回上次的专注进度</strong><p>应用上次中断后已安全暂停，只恢复最近保存的时间。</p></div>
    </div>

    <div class="focus-grid">
      <div class="focus-left">
        <section class="focus-stage">
          <div class="fs-top">
            <span>{{ isPomodoro ? '番茄钟 · 25 分钟' : '正计时模式' }}</span>
            <span class="fs-task">{{ currentLabel }}</span>
          </div>
          <div class="fs-timer" role="timer" :aria-label="`计时 ${clock}`">{{ clock }}</div>
          <div class="fs-progress" aria-hidden="true"><i :style="{ width: `${circlePercent}%` }"></i></div>
          <div class="fs-actions">
            <button v-if="!isRunning" type="button" class="sf-button paper" :disabled="!draft.taskId" @click="emit('start')">
              <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M7 5.5v13l11-6.5Z" /></svg>
              {{ hasProgress ? '继续专注' : '开始专注' }}
            </button>
            <button v-else type="button" class="sf-button paper" @click="emit('pause')">
              <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
              暂停
            </button>
          </div>
          <SlideConfirm
            class="focus-slide"
            label="滑动结束并保存"
            done-label="已保存"
            :disabled="!hasProgress"
            @confirm="emit('finish')"
          />
          <button v-if="hasProgress && !isRunning" type="button" class="focus-discard-button" @click="emit('discard')">舍弃本次计时</button>
          <p class="focus-stage-note">{{ isPomodoro ? '25 分钟专注后自动保存，并建议休息 5 分钟。' : '只有专注的时间会被记录，休息时请暂停。' }}</p>
        </section>

        <section class="sf-panel focus-task-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">01</i><h3>当前学习任务</h3></div>
            <span v-if="locked" class="soft-pill">计时中已锁定</span>
          </div>
          <select class="focus-task-select" :disabled="locked" :value="draft.taskId ?? ''" aria-label="选择当前学习任务" @change="emit('task', Number($event.target.value))">
            <option v-if="!state.tasks.length" value="">暂无任务</option>
            <option v-if="!selected && draft.taskId" :value="draft.taskId">已删除的任务 · {{ draft.subject }}</option>
            <option v-for="task in state.tasks" :key="task.id" :value="task.id">{{ task.subject }} · {{ task.title }}</option>
          </select>
          <div class="focus-mode-tabs">
            <button type="button" :class="{ active: !isPomodoro }" :disabled="locked" @click="emit('mode', 'stopwatch')">正计时</button>
            <button type="button" :class="{ active: isPomodoro }" :disabled="locked" @click="emit('mode', 'pomodoro')">番茄钟 · 25 分钟</button>
          </div>
          <p v-if="locked" class="focus-selector-tip">要切换任务或模式，请先结束并保存，或舍弃本次计时。</p>
        </section>
      </div>

      <div class="focus-side">
        <section class="sf-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">A</i><h3>今日专注</h3></div>
            <span class="ph-meta">{{ today }}</span>
          </div>
          <div class="kv"><span>今日累计</span><b><RollingCounter :value="todayHours" /> 小时 {{ todayRest }} 分</b></div>
          <div class="kv"><span>今日次数</span><b>{{ todaySessions.length }} 次</b></div>
          <div class="kv"><span>全部已保存记录</span><b>{{ totalSessions }} 次</b></div>
          <div class="kv"><span>本次状态</span><b>{{ statusText }}</b></div>
        </section>

        <section class="sf-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">B</i><h3>最近的学习记录</h3></div>
          </div>
          <div v-if="!recentSessions.length" class="empty-state">暂无学习记录，开始第一次专注吧。</div>
          <div v-for="item in recentSessions" :key="item.id" class="rec">
            <i :style="{ '--c': SUBJECT_COLORS[item.subject] || 'var(--muted)' }"></i>
            <div><b>{{ item.task }}</b><small>{{ item.date }} · {{ item.subject }}</small></div>
            <strong>{{ item.minutes }} 分</strong>
          </div>
        </section>

        <section class="sf-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">C</i><h3>休息计时</h3></div>
            <span class="soft-pill">{{ breakEndsAt ? '进行中' : '可选' }}</span>
          </div>
          <div v-if="breakEndsAt" class="break-running">
            <strong>{{ breakClock }}</strong>
            <button type="button" class="sf-button secondary" @click="cancelBreak">结束休息</button>
          </div>
          <div v-else class="break-actions">
            <select v-model.number="breakLength" class="focus-task-select" aria-label="休息时长">
              <option :value="5">短休息 · 5 分钟</option>
              <option :value="15">长休息 · 15 分钟</option>
            </select>
            <button type="button" class="sf-button secondary" :disabled="isRunning" @click="beginBreak">开始休息</button>
          </div>
          <p class="setting-hint">结束时发送系统通知；休息时间不计入专注记录。</p>
        </section>

        <p class="focus-hint">窗口隐藏到托盘时仍会继续计时，异常中断会自动暂停，避免误记时长。</p>
      </div>
    </div>
  </div>
</template>
