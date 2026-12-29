<script setup>
import { computed } from 'vue';
import TaskRows from '../components/TaskRows.vue';
import RollingCounter from '../components/bencho/RollingCounter.vue';
import StackedBars from '../components/bencho/StackedBars.vue';
import { localDay, shiftDay } from '../lib/planner.mjs';
import { studyStreak } from '../lib/metrics.mjs';
import { noteIsDue } from '../lib/notes.mjs';
import { SUBJECT_COLORS, SUBJECT_PALETTE } from '../lib/palette.mjs';

const props = defineProps({ state: { type: Object, required: true } });
const emit = defineEmits(['create', 'navigate', 'toggle', 'edit', 'delete', 'focus', 'checkin']);

const today = localDay();
const todayDate = new Date(`${today}T12:00:00Z`);
const weekdayNames = ['日', '一', '二', '三', '四', '五', '六'];
const weekday = weekdayNames[todayDate.getUTCDay()];
const dateLabel = `${today.replace(/-/g, '.')} · 星期${weekday}`;
const checkinLeaf = {
  month: `${Number(today.slice(5, 7))}月`,
  day: today.slice(8, 10),
  weekday: `周${weekday}`,
};
const stampDate = `${today.slice(5, 7)}.${today.slice(8, 10)}`;
const hour = new Date().getHours();
const greeting = hour < 11 ? '早上好' : hour < 13 ? '中午好' : hour < 18 ? '下午好' : '晚上好';

const tasks = computed(() => props.state.tasks.filter(task => task.due === today));
const done = computed(() => tasks.value.filter(task => task.done).length);
const remaining = computed(() => tasks.value.length - done.value);
const percentage = computed(() => tasks.value.length ? Math.round(done.value / tasks.value.length * 100) : 0);
const taskMeta = computed(() => !tasks.value.length ? '暂无任务' : remaining.value ? `${remaining.value} 项待完成` : '已全部完成');
const sessions = computed(() => props.state.sessions);
const minutesToday = computed(() => sessions.value.filter(s => s.date === today).reduce((sum, s) => sum + s.minutes, 0));
const hoursToday = computed(() => (minutesToday.value / 60).toFixed(1));

const week = computed(() => Array.from({ length: 7 }, (_, index) => {
  const date = shiftDay(today, index - 6);
  const dateValue = new Date(`${date}T12:00:00Z`);
  const values = SUBJECT_PALETTE.map(subject => ({
    name: subject.name,
    color: subject.color,
    minutes: sessions.value
      .filter(session => session.date === date && session.subject === subject.name)
      .reduce((sum, session) => sum + Math.max(0, Number(session.minutes) || 0), 0),
  }));
  return {
    key: date,
    date,
    label: index === 6 ? '今日' : String(dateValue.getUTCDate()),
    title: `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))} 周${weekdayNames[dateValue.getUTCDay()]}`,
    today: date === today,
    values,
    total: values.reduce((sum, item) => sum + item.minutes, 0),
  };
}));
const totalWeek = computed(() => week.value.reduce((sum, day) => sum + day.total, 0));
const weekHours = computed(() => (totalWeek.value / 60).toFixed(1));
const streakValue = computed(() => studyStreak(props.state, today));

const countdown = computed(() => {
  const exam = props.state.examDate;
  if (!exam || !/^\d{4}-\d{2}-\d{2}$/.test(exam)) return null;
  return Math.max(0, Math.ceil((Date.parse(`${exam}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000));
});
const examValue = computed(() => countdown.value !== null ? countdown.value : (props.state.profile?.examYear || 2028));
const examUnit = computed(() => countdown.value !== null ? '天' : '年');

const isChecked = computed(() => props.state.checkins.includes(today));
const dueNotes = computed(() => props.state.notes
  .filter(note => noteIsDue(note, today))
  .slice()
  .sort((a, b) => String(a.nextReview || a.updated || '').localeCompare(String(b.nextReview || b.updated || '')))
  .slice(0, 3));

const GAUGE_CIRCUMFERENCE = 2 * Math.PI * 74;
const gaugeOffset = computed(() => GAUGE_CIRCUMFERENCE * (1 - percentage.value / 100));
const showOnboarding = computed(() => !props.state.tasks.length && !props.state.notes.length && !props.state.sessions.length);
</script>

<template>
  <div class="native-page dashboard-page">
    <header class="page-head">
      <div>
        <div class="eyebrow"><span class="tick-mark"></span>{{ dateLabel }}</div>
        <h1>今日总览</h1>
      </div>
      <div class="head-actions">
        <button class="sf-button ghost" @click="emit('navigate', 'settings')">设置目标</button>
        <button class="sf-button primary" @click="emit('create')">＋ 新建任务</button>
      </div>
    </header>

    <section v-if="showOnboarding" class="onboarding-card">
      <h2>从第一项任务开始</h2>
      <div class="head-actions">
        <button class="sf-button primary" @click="emit('create')">＋ 添加任务</button>
        <button class="sf-button ghost" @click="emit('navigate', 'settings')">设置考试目标</button>
      </div>
    </section>

    <section class="hero">
      <div class="hero-copy">
        <div class="hero-greet">{{ greeting }}，{{ props.state.profile?.nickname || '考研同学' }}。</div>
        <div class="ledger">
          <div class="stat">
            <span class="stat-label">今日专注</span>
            <div class="stat-val"><RollingCounter :value="hoursToday" /><em>小时</em></div>
          </div>
          <div class="stat">
            <span class="stat-label">完成任务</span>
            <div class="stat-val"><RollingCounter :value="done" /><em>/ {{ tasks.length }} 项</em></div>
          </div>
          <div class="stat">
            <span class="stat-label">连续学习</span>
            <div class="stat-val"><RollingCounter :value="streakValue" /><em>天</em></div>
          </div>
          <div class="stat">
            <span class="stat-label">目标考试</span>
            <div class="stat-val"><RollingCounter :value="examValue" /><em>{{ examUnit }}</em></div>
          </div>
        </div>
      </div>
      <div class="hero-gauge" role="img" :aria-label="`今日任务完成率 ${percentage}%`">
        <svg class="gauge" viewBox="0 0 180 180" aria-hidden="true">
          <circle cx="90" cy="90" r="74" class="gauge-bg" />
          <circle cx="90" cy="90" r="74" class="gauge-arc" :class="{ zero: percentage === 0 }" :style="{ strokeDashoffset: gaugeOffset }" />
        </svg>
        <div class="gauge-center"><strong>{{ percentage }}%</strong><span>完成率</span></div>
      </div>
    </section>

    <div class="home-grid">
      <div class="col">
        <section class="sf-panel tasks-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">01</i><h3>今日清单</h3><span class="ph-meta">{{ taskMeta }}</span></div>
            <button class="link-button" @click="emit('navigate', 'plan')">查看全部 →</button>
          </div>
          <TaskRows
            :tasks="tasks"
            empty-text="今天还没有任务。"
            @toggle="id => emit('toggle', id)"
            @edit="task => emit('edit', task)"
            @delete="task => emit('delete', task)"
            @focus="id => emit('focus', id)"
          />
          <button class="add-row" type="button" @click="emit('create')"><span class="add-box"></span>添加一项任务…</button>
        </section>

        <section class="sf-panel chart-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">02</i><h3>本周学习时长</h3></div>
            <div class="chart-total"><RollingCounter :value="weekHours" /><em>小时</em></div>
          </div>
          <StackedBars :columns="week" aria-label="本周学习时长按科目堆叠柱状图" />
          <div class="chart-foot">
            <div class="legend">
              <span v-for="subject in SUBJECT_PALETTE" :key="subject.name"><i :style="{ '--c': subject.color }"></i>{{ subject.name }}</span>
            </div>
          </div>
        </section>
      </div>

      <div class="col side">
        <section class="sf-panel checkin-panel" :class="{ stamped: isChecked }">
          <div class="panel-head">
            <div class="ph-title"><i class="num">03</i><h3>每日打卡</h3></div>
            <span class="tag-ink">{{ isChecked ? '已打卡' : '未打卡' }}</span>
          </div>
          <div class="checkin-body">
            <div class="cal-leaf" aria-hidden="true">
              <span>{{ checkinLeaf.month }}</span>
              <b>{{ checkinLeaf.day }}</b>
              <small>{{ checkinLeaf.weekday }}</small>
            </div>
            <button class="sf-button stamp-btn" :class="isChecked ? 'secondary' : 'primary'" @click="emit('checkin')">
              {{ isChecked ? '已打卡' : '盖章打卡' }}
            </button>
            <div class="seal-stamp" aria-hidden="true"><span>已打卡</span><small>{{ stampDate }}</small></div>
          </div>
        </section>

        <section class="sf-panel review-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">04</i><h3>待复习错题</h3></div>
            <button class="link-button" @click="emit('navigate', 'notes')">全部 →</button>
          </div>
          <button
            v-for="note in dueNotes"
            :key="note.id"
            class="rec rec-btn"
            type="button"
            @click="emit('navigate', 'notes')"
          >
            <i :style="{ '--c': SUBJECT_COLORS[note.subject] || 'var(--muted)' }"></i>
            <div>
              <b>{{ note.title }}</b>
              <small>{{ note.subject }} · {{ note.nextReview || note.updated }}</small>
            </div>
          </button>
          <div v-if="!dueNotes.length" class="empty-state review-empty">暂无待复习错题</div>
        </section>
      </div>
    </div>
  </div>
</template>
