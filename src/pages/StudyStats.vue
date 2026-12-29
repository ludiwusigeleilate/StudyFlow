<script setup>
import { computed, ref } from 'vue';
import { localDay } from '../lib/planner.mjs';
import { dayMinutes, periodStats, rangeDays, monthDates, shiftMonth, planProgress, yearPlanProgress } from '../lib/metrics.mjs';
import { SUBJECT_COLORS } from '../lib/palette.mjs';
import RollingCounter from '../components/bencho/RollingCounter.vue';

const props = defineProps({ state: { type: Object, required: true } });
const range = ref('week');
const today = localDay();
const selectedMonth = ref(today.slice(0, 7));
const selectedYear = ref(Number(today.slice(0, 4)));
const ranges = [{ id: 'week', label: '近 7 天' }, { id: 'fourWeeks', label: '近 28 天' }, { id: 'month', label: '月度' }, { id: 'year', label: '年度' }];
const days = computed(() => {
  if (range.value === 'week') return rangeDays(today, 7);
  if (range.value === 'fourWeeks') return rangeDays(today, 28);
  if (range.value === 'month') return monthDates(selectedMonth.value).dates;
  return Array.from({ length: 12 }, (_, index) => monthDates(`${selectedYear.value}-${String(index + 1).padStart(2, '0')}`).dates).flat();
});
const pastDays = computed(() => days.value.filter(day => day <= today));
const summary = computed(() => periodStats(props.state, pastDays.value));
const plan = computed(() => planProgress(props.state.tasks.filter(t => days.value.includes(t.due)), today));
const annual = computed(() => yearPlanProgress(props.state, selectedYear.value, today));
const annualView = computed(() => range.value === 'year');
const values = computed(() => {
  if (range.value === 'week') return days.value.map(day => ({ label: `${Number(day.slice(5, 7))}/${Number(day.slice(8))}`, value: dayMinutes(props.state.sessions, day), text: `${dayMinutes(props.state.sessions, day)}` }));
  if (range.value === 'year') return annual.value.months.map(item => ({ label: `${Number(item.month.slice(5))}月`, value: item.percentage ?? 0, text: item.percentage === null ? '—' : `${item.percentage}%` }));
  const chunks = [];
  for (let index = 0; index < days.value.length; index += 7) {
    const dates = days.value.slice(index, index + 7);
    const value = dates.reduce((sum, day) => sum + dayMinutes(props.state.sessions, day), 0);
    chunks.push({ label: `第${chunks.length + 1}段`, value, text: `${value}` });
  }
  return chunks;
});
const maxValue = computed(() => annualView.value ? 100 : Math.max(60, ...values.value.map(v => v.value)));
const title = computed(() => range.value === 'year' ? `${selectedYear.value} 年度` : range.value === 'month' ? `${selectedMonth.value} 自然月` : range.value === 'fourWeeks' ? '最近 28 天' : '最近 7 天');
const pct = computed(() => plan.value.percentage === null ? '—' : `${plan.value.percentage}%`);
function stepPeriod(delta) {
  if (range.value === 'month') selectedMonth.value = shiftMonth(selectedMonth.value, delta);
  else selectedYear.value = Math.min(2100, Math.max(2000, selectedYear.value + delta));
}
</script>

<template>
  <div class="native-page stats-page">
    <header class="page-head">
      <div><h1>学习数据统计</h1></div>
      <div class="plan-mode-tabs stats-period-tabs">
        <button v-for="item in ranges" :key="item.id" type="button" :class="{ active: range === item.id }" @click="range = item.id">{{ item.label }}</button>
      </div>
    </header>

    <div v-if="range === 'month' || range === 'year'" class="stats-period-nav">
      <strong>{{ title }}</strong>
      <div class="calendar-month-nav">
        <button type="button" class="tiny-action" @click="stepPeriod(-1)">‹ 上一{{ range === 'month' ? '月' : '年' }}</button>
        <button type="button" class="tiny-action" @click="stepPeriod(1)">下一{{ range === 'month' ? '月' : '年' }} ›</button>
      </div>
    </div>

    <div class="metric-grid">
      <div class="metric-card">
        <div class="metric-caption">计划执行率</div>
        <strong><RollingCounter :value="pct" /></strong>
        <small>已完成 {{ plan.completed }} / 到期 {{ plan.due }} 项</small>
      </div>
      <div class="metric-card">
        <div class="metric-caption">到期未完成</div>
        <strong><RollingCounter :value="plan.pending" /><em> 项</em></strong>
        <small>未来待执行 {{ plan.upcoming }} 项</small>
      </div>
      <div class="metric-card">
        <div class="metric-caption">有效学习时长</div>
        <strong><RollingCounter :value="(summary.total / 60).toFixed(1)" /><em> 小时</em></strong>
        <small>已记录 {{ summary.total }} 分钟</small>
      </div>
      <div class="metric-card">
        <div class="metric-caption">平均每日专注</div>
        <strong><RollingCounter :value="summary.avg" /><em> 分</em></strong>
        <small>按已到达日期计算</small>
      </div>
    </div>

    <div class="stats-columns">
      <section class="sf-panel">
        <div class="panel-head">
          <div class="ph-title"><i class="num">01</i><h3>{{ annualView ? '逐月计划执行率' : '有效学习时长趋势' }}</h3></div>
          <span class="ph-meta">{{ annualView ? '单位：%' : '单位：分钟' }}</span>
        </div>
        <div class="stats-native-chart" role="group" :aria-label="annualView ? '逐月计划执行率' : '有效学习时长趋势'" :class="{ 'stats-year-chart': annualView }">
          <div v-for="(item, index) in values" :key="item.label" class="stats-native-col"
            role="img" tabindex="0"
            :aria-label="item.label + '，' + (annualView ? (item.text === '—' ? '暂无到期任务' : item.text) : item.value + ' 分钟')"
            :class="{ hot: annualView ? item.value >= 100 : index === values.length - 1 }">
            <span>{{ item.text }}</span>
            <div class="stats-native-track"><div :style="{ height: `${Math.max(item.value ? 4 : 0, item.value / maxValue * 100)}%` }"></div></div>
            <small>{{ item.label }}</small>
          </div>
        </div>
        <p class="chart-explanation">{{ annualView ? '“—”表示该月还没有到期或提前完成的任务。' : '图表仅使用已保存的计时记录，不把计划时长当作实际学习时长。' }}</p>
      </section>

      <section class="sf-panel">
        <div class="panel-head">
          <div class="ph-title"><i class="num">02</i><h3>各科学习占比</h3></div>
          <span class="ph-meta">{{ title }}</span>
        </div>
        <div v-for="item in summary.subjects" :key="item.subject" class="stats-subject-row">
          <div>
            <span class="stats-subject-dot" :style="{ background: SUBJECT_COLORS[item.subject] }"></span>
            <strong>{{ item.subject }}</strong>
            <small>{{ item.minutes }} 分</small>
          </div>
          <div class="stats-subject-track">
            <div :style="{ width: `${summary.total ? item.minutes / summary.total * 100 : 0}%`, background: SUBJECT_COLORS[item.subject] }"></div>
          </div>
          <span class="stats-subject-pct">{{ summary.total ? Math.round(item.minutes / summary.total * 100) : 0 }}%</span>
        </div>
        <p v-if="!summary.total" class="setting-hint">还没有保存的计时记录，开始专注后会自动生成统计。</p>
      </section>
    </div>
  </div>
</template>
