<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { SUBJECTS, toClock, toMinute } from '../lib/planner.mjs';
import LiquidToggle from './bencho/LiquidToggle.vue';
import LabelInput from './bencho/LabelInput.vue';
import WakeSlider from './bencho/WakeSlider.vue';

const props = defineProps({
  task: { type: Object, default: null },
  date: { type: String, required: true },
  mode: { type: String, required: true },
  error: { type: String, default: '' },
});
const emit = defineEmits(['close', 'save']);
const form = reactive({ title: '', subject: '408', minutes: 45, priority: '中', due: '', start: '', end: '' });
const fixed = ref(false);
const timeError = computed(() => {
  if (!fixed.value) return '';
  const start = toMinute(form.start);
  if (start === null) return '';
  if (form.end && toMinute(form.end) <= start) return '结束时间必须晚于开始时间。';
  if (start + Number(form.minutes) >= 1440) return '时段不能跨到次日，请提前开始或缩短时长。';
  return '';
});
const repeat = ref('none');
const count = ref(7);
const editing = computed(() => !!props.task);

function initialize() {
  const task = props.task;
  const duration = task?.minutes || 45;
  fixed.value = task ? !!(task.start || task.end) : props.mode === 'fixed';
  const defaultStart = duration >= 240 ? '08:00' : '20:00';
  Object.assign(form, {
    title: task?.title || '',
    subject: task?.subject || '408',
    minutes: duration,
    priority: task?.priority || '中',
    due: task?.due || props.date,
    start: task?.start || (fixed.value ? defaultStart : ''),
    end: task?.end || '',
  });
  if (form.end) updateDurationFromTime();
  else if (fixed.value) updateEndFromDuration();
  repeat.value = 'none';
  count.value = 7;
}
watch(() => [props.task, props.date, props.mode], initialize, { immediate: true });

function setFixed(value) {
  fixed.value = value;
  if (value && !form.start) form.start = form.minutes >= 240 ? '08:00' : '20:00';
  if (value) updateEndFromDuration();
}
function updateEndFromDuration() {
  if (!fixed.value) return;
  const start = toMinute(form.start);
  if (start !== null && Number.isInteger(form.minutes) && form.minutes > 0 && start + Number(form.minutes) < 24 * 60) {
    form.end = toClock(start + form.minutes);
  } else form.end = '';
}
function updateDurationFromTime() {
  const start = toMinute(form.start);
  const end = toMinute(form.end);
  if (start !== null && end !== null && end > start) form.minutes = end - start;
}
function setMinutes(value) {
  form.minutes = Number(value);
  updateEndFromDuration();
}
function save() {
  if (timeError.value) return;
  emit('save', {
    fields: { ...form, minutes: Number(form.minutes),
      start: fixed.value ? form.start : '', end: fixed.value ? form.end : '' },
    repeat: repeat.value,
    count: Number(count.value),
    editId: props.task?.id ?? null,
  });
}
</script>

<template>
  <div class="modal-overlay" @click.self="emit('close')">
    <section class="edit-dialog" role="dialog" aria-modal="true" aria-labelledby="edit-heading">
      <div class="dialog-title">
        <h2 id="edit-heading">{{ editing ? '编辑学习任务' : '新建学习任务' }}</h2>
        <button class="icon-button" type="button" aria-label="关闭编辑框" @click="emit('close')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </div>
      <form class="task-form" @submit.prevent="save">
        <LabelInput
          v-model="form.title"
          label="任务名称"
          maxlength="60"
          required
          autofocus
          autocomplete="off"
        />
        <div class="form-grid form-grid-3">
          <label class="field">
            学习科目
            <select v-model="form.subject">
              <option v-for="subject in SUBJECTS" :key="subject">{{ subject }}</option>
            </select>
          </label>
          <label class="field">
            优先级
            <select v-model="form.priority">
              <option>高</option>
              <option>中</option>
              <option>低</option>
            </select>
          </label>
          <label class="field">
            计划日期
            <input v-model="form.due" type="date" min="0001-01-01" max="9999-12-31" required />
          </label>
        </div>

        <div class="duration-field">
          <div class="duration-head">
            <span class="field-label">预计时长</span>
            <label class="minutes-box">
              <input
                v-model.number="form.minutes"
                type="number"
                min="5"
                max="600"
                required
                aria-label="预计时长（分钟）"
                @change="updateEndFromDuration"
              />
              <span>分钟</span>
            </label>
          </div>
          <WakeSlider
            :model-value="Number(form.minutes) || 5"
            :min="5"
            :max="600"
            :step="5"
            :bars="24"
            aria-label="预计时长刻度"
            @update:model-value="setMinutes"
          />
        </div>

        <div class="duration-head">
          <span class="field-label">固定时间段</span>
          <LiquidToggle :model-value="fixed" aria-label="固定时间段" @update:model-value="setFixed" />
        </div>
        <div v-if="fixed" class="form-grid">
          <label class="field">
            开始时间
            <input v-model="form.start" type="time" required @change="updateEndFromDuration" />
          </label>
          <label class="field">
            结束时间
            <input v-model="form.end" type="time" required @change="updateDurationFromTime" />
          </label>
        </div>

        <p v-if="timeError" class="form-error" role="alert">{{ timeError }}</p>

        <div v-if="!editing" class="repeat-panel">
          <label class="field">
            重复方式
            <select v-model="repeat">
              <option value="none">不重复 · 仅一天</option>
              <option value="daily">每天</option>
              <option value="weekdays">每个工作日</option>
              <option value="weekly">每周</option>
            </select>
          </label>
          <label v-if="repeat !== 'none'" class="field">
            生成次数（最多 30 次）
            <input v-model.number="count" type="number" min="2" max="30" required />
          </label>
        </div>

        <p v-if="repeat === 'weekdays'" class="setting-hint">仅安排周一至周五，首日遇周末顺延到下周一。</p>
        <p v-if="error && !timeError" class="form-error" role="alert">{{ error }}</p>
        <div class="dialog-actions">
          <button type="button" class="sf-button secondary" @click="emit('close')">取消</button>
          <button class="sf-button primary" type="submit">
            {{ editing ? '保存修改' : repeat === 'none' ? '创建任务' : `创建 ${count} 项任务` }}
          </button>
        </div>
      </form>
    </section>
  </div>
</template>
