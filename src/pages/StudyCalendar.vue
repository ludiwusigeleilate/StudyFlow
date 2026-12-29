<script setup>
import { computed } from 'vue';
import { localDay } from '../lib/planner.mjs';
import { dayMinutes, isStudyDay, monthDates, shiftMonth, studyStreak, planProgress, monthPlanProgress, yearPlanProgress } from '../lib/metrics.mjs';
import RollingCounter from '../components/bencho/RollingCounter.vue';

const props = defineProps({ state: { type: Object, required: true } });
const emit = defineEmits(['month', 'date', 'checkin', 'navigate', 'view', 'year']);
const today = localDay();
const currentMonth = computed(() => props.state.calendarMonth || today.slice(0, 7));
const selected = computed(() => props.state.calendarDate || today);
const view = computed(() => props.state.calendarView === 'year' ? 'year' : 'month');
const calendarYear = computed(() => Number(props.state.calendarYear) || Number(currentMonth.value.slice(0, 4)));
const month = computed(() => monthDates(currentMonth.value));
const monthStats = computed(() => monthPlanProgress(props.state, currentMonth.value, today));
const yearStats = computed(() => yearPlanProgress(props.state, calendarYear.value, today));
const selectedTasks = computed(() => props.state.tasks.filter(t => t.due === selected.value));
const selectedProgress = computed(() => planProgress(selectedTasks.value, today));
const selectedMinutes = computed(() => dayMinutes(props.state.sessions, selected.value));
const checked = computed(() => props.state.checkins.includes(selected.value));
const weekTitles = ['一', '二', '三', '四', '五', '六', '日'];
function dayProgress(day) { return planProgress(props.state.tasks.filter(t => t.due === day), today); }
function openMonth(monthKey) { emit('month', monthKey); emit('view', 'month'); }
function jumpToday() { emit('date', today); emit('view', 'month'); emit('year', Number(today.slice(0, 4))); }
function percent(value) { return value === null ? '—' : `${value}%`; }
</script>

<template>
  <div class="native-page calendar-page">
    <header class="page-head">
      <div><h1>学习日历</h1></div>
      <div class="head-actions">
        <div class="plan-mode-tabs">
          <button type="button" :class="{ active: view === 'month' }" @click="emit('view', 'month')">月视图</button>
          <button type="button" :class="{ active: view === 'year' }" @click="emit('view', 'year')">年视图</button>
        </div>
        <button type="button" class="sf-button secondary" @click="jumpToday">回到今天</button>
      </div>
    </header>

    <div class="metric-grid note-metrics">
      <div class="metric-card">
        <div class="metric-caption">连续学习</div>
        <strong><RollingCounter :value="studyStreak(state, today)" /><em> 天</em></strong>
      </div>
      <div class="metric-card">
        <div class="metric-caption">{{ view === 'year' ? '全年计划执行率' : '当月计划执行率' }}</div>
        <strong><RollingCounter :value="percent(view === 'year' ? yearStats.percentage : monthStats.percentage)" /></strong>
      </div>
      <div class="metric-card">
        <div class="metric-caption">{{ view === 'year' ? '全年累计专注' : '当月累计专注' }}</div>
        <strong><RollingCounter :value="((view === 'year' ? yearStats.minutes : monthStats.minutes) / 60).toFixed(1)" /><em> 小时</em></strong>
      </div>
    </div>

    <div v-if="view === 'month'" class="calendar-columns">
      <section class="sf-panel">
        <div class="panel-head">
          <div class="ph-title"><i class="num">01</i><h3>{{ month.year }} 年 {{ month.month }} 月</h3></div>
          <div class="calendar-month-nav">
            <button type="button" class="tiny-action" @click="emit('month', shiftMonth(currentMonth, -1))">‹ 上个月</button>
            <button type="button" class="tiny-action" @click="emit('month', shiftMonth(currentMonth, 1))">下个月 ›</button>
          </div>
        </div>
        <div class="calendar-month-grid">
          <span v-for="d in weekTitles" :key="d" class="cal-week-title">周{{ d }}</span>
          <span v-for="n in month.offset" :key="`blank-${n}`" class="cal-blank"></span>
          <button
            v-for="day in month.dates"
            :key="day"
            type="button"
            class="calendar-month-day"
            :class="{ active: day === selected, today: day === today, studied: isStudyDay(state, day), finished: dayProgress(day).percentage === 100 && dayProgress(day).due > 0 }"
            @click="emit('date', day)"
          >
            <span>{{ Number(day.slice(-2)) }}</span>
            <small v-if="dayProgress(day).due">{{ dayProgress(day).completed }}/{{ dayProgress(day).due }}</small>
            <small v-else-if="state.checkins.includes(day)">✓</small>
            <i :style="{ opacity: dayMinutes(state.sessions, day) ? Math.min(1, 0.2 + dayMinutes(state.sessions, day) / 180) : 0 }" class="cal-heat"></i>
          </button>
        </div>
        <div class="cal-legend">
          <span><i class="cal-legend-dot"></i>有学习记录</span>
          <span><i class="cal-legend-dot done"></i>到期任务全部完成</span>
        </div>
      </section>

      <div class="panel-stack">
        <section class="sf-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">02</i><h3>本月计划完成情况</h3></div>
            <span class="ph-meta">{{ currentMonth }}</span>
          </div>
          <div class="completion-score">
            <strong>{{ percent(monthStats.percentage) }}</strong>
            <div class="stats-subject-track"><div :style="{ width: `${monthStats.percentage ?? 0}%` }"></div></div>
          </div>
          <div class="focus-summary-row"><span>已完成 / 到期任务</span><strong>{{ monthStats.completed }} / {{ monthStats.due }}</strong></div>
          <div class="focus-summary-row"><span>到期未完成</span><strong>{{ monthStats.pending }} 项</strong></div>
          <div class="focus-summary-row"><span>未来待执行</span><strong>{{ monthStats.upcoming }} 项</strong></div>
          <div class="focus-summary-row"><span>预计 / 已完成时长</span><strong>{{ (monthStats.dueMinutes / 60).toFixed(1) }} / {{ (monthStats.completedMinutes / 60).toFixed(1) }} 小时</strong></div>
          <div class="focus-summary-row"><span>本月学习日</span><strong>{{ monthStats.studyDays }} 天</strong></div>
        </section>

        <section class="sf-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">03</i><h3>{{ selected }} 学习日志</h3></div>
            <span class="soft-pill">{{ selected === today ? '今天' : selected < today ? '回顾' : '计划' }}</span>
          </div>
          <div class="focus-summary-row"><span>有效学习时长</span><strong>{{ selectedMinutes }} 分</strong></div>
          <div class="focus-summary-row"><span>计划执行</span><strong>{{ selectedProgress.completed }} / {{ selectedProgress.due }} 项</strong></div>
          <button
            type="button"
            class="sf-button block-btn checkin-cal-btn"
            :class="checked ? 'secondary' : 'primary'"
            :disabled="selected > today"
            @click="emit('checkin', selected)"
          >{{ checked ? '撤销手动打卡' : selected > today ? '未来日期暂不能打卡' : '✓ 手动打卡' }}</button>
          <div v-if="!selectedTasks.length" class="empty-state">当天还没有任务安排。</div>
          <div v-for="task in selectedTasks" :key="task.id" class="calendar-task-row">
            <span :class="{ done: task.done }">{{ task.done ? '✓' : '○' }}</span>
            <div><strong>{{ task.title }}</strong><small>{{ task.subject }} · {{ task.minutes }} 分钟</small></div>
          </div>
          <button type="button" class="link-button panel-link" @click="emit('navigate', 'plan')">打开学习计划 →</button>
        </section>
      </div>
    </div>

    <div v-else class="calendar-columns">
      <section class="sf-panel">
        <div class="panel-head">
          <div class="ph-title"><i class="num">01</i><h3>{{ calendarYear }} 年度计划执行地图</h3></div>
          <div class="calendar-month-nav">
            <button type="button" class="tiny-action" @click="emit('year', calendarYear - 1)">‹ 上一年</button>
            <button type="button" class="tiny-action" @click="emit('year', calendarYear + 1)">下一年 ›</button>
          </div>
        </div>
        <div class="year-month-grid">
          <button
            v-for="item in yearStats.months"
            :key="item.month"
            type="button"
            class="year-month-tile"
            :class="{ current: item.month === today.slice(0, 7) }"
            @click="openMonth(item.month)"
          >
            <div class="year-month-title"><strong>{{ Number(item.month.slice(5)) }} 月</strong><b>{{ percent(item.percentage) }}</b></div>
            <div class="stats-subject-track"><div :style="{ width: `${item.percentage ?? 0}%`, background: item.percentage === 100 ? 'var(--green)' : 'var(--ink)' }"></div></div>
            <small>完成 {{ item.completed }} / 到期 {{ item.due }} 项</small>
            <span>待执行 {{ item.upcoming }} · 学习 {{ item.studyDays }} 天</span>
            <span>专注 {{ (item.minutes / 60).toFixed(1) }} 小时</span>
          </button>
        </div>
      </section>

      <div class="panel-stack">
        <section class="sf-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">02</i><h3>{{ calendarYear }} 全年汇总</h3></div>
          </div>
          <div class="completion-score">
            <strong>{{ percent(yearStats.percentage) }}</strong>
            <div class="stats-subject-track"><div :style="{ width: `${yearStats.percentage ?? 0}%` }"></div></div>
          </div>
          <div class="focus-summary-row"><span>计划任务总量</span><strong>{{ yearStats.scheduled }} 项</strong></div>
          <div class="focus-summary-row"><span>到期计划任务</span><strong>{{ yearStats.due }} 项</strong></div>
          <div class="focus-summary-row"><span>已完成</span><strong>{{ yearStats.completed }} 项</strong></div>
          <div class="focus-summary-row"><span>到期未完成</span><strong>{{ yearStats.pending }} 项</strong></div>
          <div class="focus-summary-row"><span>未来待执行</span><strong>{{ yearStats.upcoming }} 项</strong></div>
          <div class="focus-summary-row"><span>预计 / 已完成时长</span><strong>{{ (yearStats.dueMinutes / 60).toFixed(1) }} / {{ (yearStats.completedMinutes / 60).toFixed(1) }} 小时</strong></div>
          <div class="focus-summary-row"><span>累计学习日</span><strong>{{ yearStats.studyDays }} 天</strong></div>
        </section>
        <section class="sf-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">03</i><h3>完成率口径</h3></div>
          </div>
          <p class="suggestion-text">执行率 = 已完成任务 ÷ 截至今天到期的任务（含提前完成的未来任务）。未来尚未到期的任务单列为“待执行”，不会提前拉低完成率。</p>
        </section>
      </div>
    </div>
  </div>
</template>
