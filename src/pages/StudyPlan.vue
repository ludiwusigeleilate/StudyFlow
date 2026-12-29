<script setup>
import { computed, ref, watch } from 'vue';
import TaskRows from '../components/TaskRows.vue';
import { localDay, isDay, shiftDay, suggestSchedule, suggestRecovery, SUBJECTS } from '../lib/planner.mjs';

const props = defineProps({ state: { type: Object, required: true } });
const emit = defineEmits(['create', 'mode', 'date', 'filter', 'toggle', 'edit', 'delete', 'focus', 'apply-schedule', 'apply-recovery']);
const previewOpen = ref(false);
const recoveryOpen = ref(false);
const day = computed(() => isDay(props.state.selectedDate) ? props.state.selectedDate : localDay());
function offsetDate(delta) {
  try { return shiftDay(day.value, delta); }
  catch { return null; }
}
const dayTasks = computed(() => props.state.tasks.filter(t => t.due === day.value));
const visibleTasks = computed(() => dayTasks.value.filter(t => props.state.filter === '全部' || t.subject === props.state.filter));
const sortedTasks = computed(() => [...visibleTasks.value].sort((a, b) => (a.start || '99:99').localeCompare(b.start || '99:99')));
const timelineLimit = ref(50);
const timeline = computed(() => dayTasks.value.filter(t => t.start && t.end).sort((a, b) => a.start.localeCompare(b.start)));
watch(day, () => { timelineLimit.value = 50; });
const done = computed(() => dayTasks.value.filter(t => t.done).length);
const progress = computed(() => dayTasks.value.length ? Math.round(100 * done.value / dayTasks.value.length) : 0);
const week = computed(() => {
  const dayOfWeek = (new Date(`${day.value}T12:00:00Z`).getUTCDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => offsetDate(i - dayOfWeek));
});
const draftSchedule = computed(() => suggestSchedule(props.state.tasks, day.value));
const recovery = computed(() => suggestRecovery(props.state.tasks, localDay()));
watch(() => [props.state.selectedDate, props.state.mode, props.state.tasks], () => { previewOpen.value = false; recoveryOpen.value = false; });
function chooseDate(date) { if (isDay(date)) { previewOpen.value = false; emit('date', date); } }
function apply() { emit('apply-schedule', draftSchedule.value.assignments); previewOpen.value = false; }
function applyRecovery() { emit('apply-recovery', recovery.value.assignments); recoveryOpen.value = false; }
</script>

<template>
  <div class="native-page plan-page">
    <header class="page-head">
      <div>
        <h1>学习计划</h1>
      </div>
      <div class="head-actions">
        <button type="button" class="sf-button primary" @click="emit('create')">＋ 新建学习任务</button>
      </div>
    </header>

    <div class="plan-control-panel">
      <div class="plan-mode-tabs">
        <button type="button" :class="{ active: state.mode === 'flex' }" @click="emit('mode', 'flex')">灵活任务清单</button>
        <button type="button" :class="{ active: state.mode === 'fixed' }" @click="emit('mode', 'fixed')">固定时间安排</button>
      </div>
      <div class="plan-week-controls">
        <button type="button" class="tiny-action" aria-label="上一周" :disabled="!offsetDate(-7)" @click="chooseDate(offsetDate(-7))">‹</button>
        <input :value="day" type="date" aria-label="选择日期" min="0001-01-01" max="9999-12-31" @change="isDay($event.target.value) ? chooseDate($event.target.value) : $event.target.value = day" />
        <button type="button" class="tiny-action" aria-label="下一周" :disabled="!offsetDate(7)" @click="chooseDate(offsetDate(7))">›</button>
        <button type="button" class="tiny-action today-btn" @click="chooseDate(localDay())">今天</button>
      </div>
    </div>

    <div class="date-strip">
      <button
        v-for="(date, index) in week"
        :key="date || index"
        :disabled="!date"
        :aria-pressed="date === day"
        :aria-label="date || '超出日期范围'"
        type="button"
        class="date-cell"
        :class="{ selected: date === day, today: date === localDay() }"
        @click="chooseDate(date)"
      >
        <span>周{{ ['一', '二', '三', '四', '五', '六', '日'][index] }}</span>
        <strong>{{ date ? Number(date.slice(-2)) : '—' }}</strong>
        <i v-if="state.tasks.some(t => t.due === date)"></i>
      </button>
    </div>

    <div class="plan-columns">
      <div class="panel-stack">
        <section class="sf-panel">
          <div class="panel-head">
            <div class="ph-title">
              <i class="num">01</i>
              <h3>{{ day }} · 任务安排</h3>
              <span class="ph-meta">{{ dayTasks.length }} 项 · 已完成 {{ done }}</span>
            </div>
            <div class="progress-caption">{{ progress }}%</div>
          </div>
          <div class="thin-progress"><div :style="{ width: `${progress}%` }"></div></div>
          <div class="subject-filters">
            <button
              v-for="subject in ['全部', ...SUBJECTS]"
              :key="subject"
              type="button"
              :class="{ selected: state.filter === subject }"
              @click="emit('filter', subject)"
            >{{ subject }}</button>
          </div>
          <TaskRows
            :key="day + state.filter"
            :tasks="sortedTasks"
            :empty-text="dayTasks.length ? '该科目当天没有任务，切换到「全部」查看其他科目。' : '这一天还没有任务，点「新建学习任务」开始安排。'"
            @toggle="id => emit('toggle', id)"
            @edit="task => emit('edit', task)"
            @delete="task => emit('delete', task)"
            @focus="id => emit('focus', id)"
          />
        </section>

        <section v-if="state.mode === 'fixed'" class="sf-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">02</i><h3>当日时间轴</h3></div>
            <span class="ph-meta">仅显示已设置时段的任务</span>
          </div>
          <div v-if="!timeline.length" class="empty-state">还没有固定时段，创建任务或试试智能排期。</div>
          <div
            v-for="task in timeline.slice(0, timelineLimit)"
            :key="task.id"
            class="timeline-entry"
          >
            <span>{{ task.start }}<br />{{ task.end }}</span>
            <div><strong>{{ task.title }}</strong><small>{{ task.subject }} · {{ task.minutes }} 分钟</small></div>
          </div>
          <button v-if="timeline.length > timelineLimit" type="button" class="sf-button secondary block-btn" @click="timelineLimit += 50">
            加载更多时段（已显示 {{ timelineLimit }} / {{ timeline.length }}）
          </button>
        </section>
      </div>

      <div class="panel-stack">
        <section class="sf-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">03</i><h3>智能排期</h3></div>
            <span class="soft-pill">本地计算</span>
          </div>
          <div class="scheduler-intro">
            <strong>每日时段安排</strong>
            <p>避开已有时间段，任务之间保留 10 分钟缓冲；生成预览后由你决定是否应用。</p>
            <div class="schedule-time-tags"><span>08:00–12:00</span><span>14:00–18:00</span><span>19:00–22:00</span></div>
          </div>
          <button type="button" class="sf-button primary block-btn" :disabled="!draftSchedule.assignments.length" @click="previewOpen = !previewOpen">
            {{ previewOpen ? '收起排期预览' : '预览当日排期' }}
          </button>
          <p v-if="!draftSchedule.assignments.length" class="setting-hint">
            <template v-if="draftSchedule.unscheduled.length">有 {{ draftSchedule.unscheduled.length }} 项任务放不进可用时段，请缩短时长或手动安排。</template>
            <template v-else>{{ dayTasks.length ? '所选日期没有待排期任务。' : '请先添加学习任务。' }}</template>
          </p>
          <div v-if="previewOpen" class="schedule-preview">
            <h4>拟安排的时间（尚未保存）</h4>
            <div v-for="item in draftSchedule.assignments" :key="item.id" class="preview-row">
              <span>{{ item.start }}–{{ item.end }}</span><strong>{{ item.title }}</strong>
            </div>
            <p v-if="draftSchedule.unscheduled.length" class="warning-note">
              有 {{ draftSchedule.unscheduled.length }} 项任务无法安排在默认时段，仍将保留为灵活任务。
            </p>
            <div class="dialog-actions">
              <button type="button" class="sf-button secondary" @click="previewOpen = false">取消</button>
              <button type="button" class="sf-button primary" @click="apply">确认应用 {{ draftSchedule.assignments.length }} 项</button>
            </div>
          </div>
        </section>

        <section class="sf-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">04</i><h3>延期任务重排</h3></div>
            <span class="soft-pill">{{ recovery.backlog }} 项待处理</span>
          </div>
          <p class="scheduler-note">把已逾期未完成的任务分配到未来 7 天，每天按 360 分钟容量分配，固定时段任务不自动移动。</p>
          <button type="button" class="sf-button secondary block-btn" :disabled="!recovery.assignments.length" @click="recoveryOpen = !recoveryOpen">
            {{ recoveryOpen ? '收起建议' : '查看重排建议' }}
          </button>
          <p v-if="!recovery.assignments.length" class="setting-hint">
            {{ recovery.backlog ? '未来 7 天容量不足或仅有固定时段任务。' : '没有需要重排的逾期任务。' }}
          </p>
          <div v-if="recoveryOpen" class="schedule-preview">
            <h4>任务调整预览</h4>
            <div v-for="item in recovery.assignments" :key="item.id" class="preview-row">
              <span>{{ item.from }} → {{ item.due }}</span><strong>{{ item.title }} · {{ item.minutes }} 分</strong>
            </div>
            <p v-if="recovery.skipped.length" class="warning-note">
              另有 {{ recovery.skipped.length }} 项没有移动，请手动处理固定时段或超出容量的任务。
            </p>
            <div class="dialog-actions">
              <button type="button" class="sf-button secondary" @click="recoveryOpen = false">取消</button>
              <button type="button" class="sf-button primary" @click="applyRecovery">应用 {{ recovery.assignments.length }} 项调整</button>
            </div>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>
