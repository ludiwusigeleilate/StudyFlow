<script setup>
import { computed } from 'vue';
import TaskRows from '../components/TaskRows.vue';
import { localDay, shiftDay } from '../lib/planner.mjs';
import { studyStreak } from '../lib/metrics.mjs';

const props = defineProps({ state: { type: Object, required: true } });
const emit = defineEmits(['create', 'navigate', 'batch', 'toggle', 'edit', 'delete', 'focus', 'checkin']);
const today = localDay();
const tasks = computed(() => props.state.tasks.filter(task => task.due === today));
const done = computed(() => tasks.value.filter(task => task.done).length);
const percentage = computed(() => tasks.value.length ? Math.round(done.value / tasks.value.length * 100) : 0);
const sessions = computed(() => props.state.sessions);
const minutesToday = computed(() => sessions.value.filter(s => s.date === today).reduce((sum, s) => sum + s.minutes, 0));
const week = computed(() => Array.from({ length: 7 }, (_, i) => {
  const date = shiftDay(today, i - 6);
  return { date, label: ['日','一','二','三','四','五','六'][new Date(`${date}T12:00:00Z`).getUTCDay()], minutes: sessions.value.filter(s => s.date === date).reduce((sum,s) => sum + s.minutes,0) };
}));
const maxWeek = computed(() => Math.max(60, ...week.value.map(day => day.minutes)));
const totalWeek = computed(() => week.value.reduce((sum, day) => sum + day.minutes, 0));
const streakValue=computed(()=>studyStreak(props.state,today));
const overdue=computed(()=>props.state.tasks.filter(task=>task.due<today&&!task.done).length);
const countdown = computed(() => {
  const exam = props.state.examDate;
  if (!exam || !/^\d{4}-\d{2}-\d{2}$/.test(exam)) return null;
  return Math.max(0, Math.ceil((Date.parse(`${exam}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000));
});
const greeting = new Date().getHours() < 11 ? '早上好' : new Date().getHours() < 18 ? '下午好' : '晚上好';
</script>

<template>
  <div class="native-page dashboard-page">
    <header class="native-heading"><div><div class="eyebrow">工作台 / {{ today }}</div><h1>今日总览</h1><p class="subtle">{{props.state.profile?.examYear||2028}} 年考研 · 今天的任务和学习记录</p></div><button class="sf-button primary" @click="emit('create')">＋ 新建任务</button></header>
    <section v-if="!props.state.tasks.length && !props.state.notes.length && !props.state.sessions.length" class="onboarding-card"><div><span class="onboarding-kicker">快速开始</span><h2>添加第一项学习任务</h2><p>任务支持灵活清单和固定时间安排；添加后可使用专注计时和每日提醒。</p></div><div class="settings-actions"><button class="sf-button primary" @click="emit('create')">＋ 添加任务</button><button class="sf-button secondary" @click="emit('navigate','settings')">设置考试目标</button></div></section>
    <div class="hero-banner"><div class="hero-copy"><div class="hero-kicker">{{ today }} · {{ greeting }}</div><h2>{{props.state.profile?.nickname||'考研同学'}}，今天的计划</h2><p>共 {{ tasks.length }} 项任务，已完成 {{ done }} 项。<span v-if="overdue">另有 {{overdue}} 项逾期任务待处理，可以在学习计划中重排。</span><span v-else>所有任务记录会保存在本机。</span></p><button class="hero-cta" @click="emit('navigate', 'plan')">打开学习计划 →</button></div><div class="hero-progress" :style="{ '--pct': `${percentage}%` }"><div class="progress-inner"><strong>{{ percentage }}%</strong><small>完成率</small></div></div></div>
    <div class="metric-grid">
      <div class="metric-card"><div class="metric-caption">今日专注 <span class="metric-icon">◷</span></div><strong>{{ (minutesToday / 60).toFixed(1) }}<em> 小时</em></strong><small>累计 {{ minutesToday }} 分钟</small></div>
      <div class="metric-card"><div class="metric-caption">完成任务 <span class="metric-icon">✓</span></div><strong>{{ done }}<em> / {{ tasks.length }}</em></strong><small>按今日计划日期统计</small></div>
      <div class="metric-card"><div class="metric-caption">连续学习 <span class="metric-icon">◎</span></div><strong>{{ streakValue }}<em> 天</em></strong><small>{{ props.state.checkins.includes(today) ? '今日已手动打卡' : '含有效学习日与打卡' }}</small></div>
      <div class="metric-card"><div class="metric-caption">目标考试 <span class="metric-icon">◎</span></div><strong v-if="countdown !== null">{{ countdown }}<em> 天</em></strong><strong v-else>{{props.state.profile?.examYear||2028}}<em> 年</em></strong><small>{{ countdown === null ? '可在设置页填写考试日期' : '距离你设置的目标日期' }}</small></div>
    </div>
    <div class="overview-columns">
      <div class="panel-stack"><section class="sf-panel"><div class="panel-heading"><div><h3>今天的学习任务</h3><p>{{tasks.length-done}} 项待完成 · 任务可直接开始专注</p></div><button class="link-button" @click="emit('navigate', 'plan')">查看全部 →</button></div><TaskRows @batch="payload=>emit('batch',payload)" :tasks="tasks" @toggle="id => emit('toggle',id)" @edit="task => emit('edit',task)" @delete="task => emit('delete',task)" @focus="id => emit('focus',id)" /></section>
        <section class="sf-panel"><div class="panel-heading"><div><h3>本周学习时长</h3><p>最近七天的有效专注时间</p></div><strong class="panel-total">{{ (totalWeek / 60).toFixed(1) }} 小时</strong></div><div class="bar-chart"><div v-for="item in week" :key="item.date" class="bar-column"><span class="bar-tooltip">{{ item.minutes }}分</span><div class="bar-track"><div class="bar-fill" :class="{ 'is-today': item.date === today }" :style="{ height: `${Math.max(item.minutes ? 5 : 0, Math.round(item.minutes / maxWeek * 100))}%` }"></div></div><span>{{ item.label }}</span></div></div></section></div>
      <div class="panel-stack"><section class="sf-panel"><div class="panel-heading"><div><h3>每日打卡</h3><p>手动记录今天的学习完成情况</p></div><span class="soft-pill">{{props.state.checkins.includes(today)?'已打卡':'未打卡'}}</span></div><div class="checkin-hero"><div class="checkin-sun">✓</div><div><strong>{{ props.state.checkins.includes(today) ? '已记录今日打卡' : '今日尚未打卡' }}</strong><p>{{ props.state.checkins.includes(today) ? '可在学习日历中查看记录。' : '结束学习时，点击下方按钮记录。' }}</p></div></div><button class="sf-button" :class="props.state.checkins.includes(today) ? 'secondary' : 'primary'" style="width:100%" @click="emit('checkin')">{{ props.state.checkins.includes(today) ? '撤销今日打卡' : '完成今日打卡' }}</button></section>
        <section class="sf-panel"><div class="panel-heading"><div><h3>今日小提示</h3><p>按照目前学习计划生成</p></div><span class="soft-pill">离线规则</span></div><p class="suggestion-text" v-if="tasks.some(t => !t.done && t.priority === '高')">还有高优先级任务等待完成。建议先处理「{{ tasks.find(t => !t.done && t.priority === '高')?.title }}」，再安排轻量复习。</p><p class="suggestion-text" v-else>已没有未完成的高优先级任务。可以检查错题本，复盘今天最值得记住的知识点。</p><button class="link-button" @click="emit('navigate', 'ai')">打开学习助手 →</button></section></div>
    </div>
  </div>
</template>
