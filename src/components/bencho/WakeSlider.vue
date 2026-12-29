<script setup>
// 交互概念移植自 Bencho 的 Wake slider（MIT，见同目录 NOTICE.md）。
import { computed, ref } from 'vue';

const props = defineProps({
  modelValue: { type: Number, default: 45 },
  min: { type: Number, default: 5 },
  max: { type: Number, default: 180 },
  step: { type: Number, default: 5 },
  bars: { type: Number, default: 24 },
  disabled: { type: Boolean, default: false },
  ariaLabel: { type: String, default: '时长' },
});
const emit = defineEmits(['update:modelValue']);

const track = ref(null);
const dragging = ref(false);

const safeValue = computed(() => {
  const value = Number(props.modelValue);
  if (!Number.isFinite(value)) return props.min;
  return Math.min(props.max, Math.max(props.min, value));
});
const ratio = computed(() => (safeValue.value - props.min) / Math.max(1, props.max - props.min));
const activeIndex = computed(() => Math.round(ratio.value * (props.bars - 1)));
const barStates = computed(() => Array.from({ length: props.bars }, (_, index) => ({
  past: index < activeIndex.value,
  at: index === activeIndex.value,
})));

function clampStep(value) {
  const snapped = Math.round(value / props.step) * props.step;
  return Math.min(props.max, Math.max(props.min, snapped));
}

function emitValue(value) {
  if (props.disabled) return;
  const next = clampStep(value);
  if (next !== props.modelValue) emit('update:modelValue', next);
}

function valueFromPointer(event) {
  const rect = track.value?.getBoundingClientRect();
  if (!rect || rect.width <= 0) return;
  const x = Math.min(rect.right, Math.max(rect.left, event.clientX));
  const pointerRatio = rect.width > 8 ? (x - rect.left - 4) / (rect.width - 8) : 0.5;
  emitValue(props.min + Math.min(1, Math.max(0, pointerRatio)) * (props.max - props.min));
}

function onPointerDown(event) {
  if (props.disabled) return;
  dragging.value = true;
  track.value?.setPointerCapture?.(event.pointerId);
  valueFromPointer(event);
}

function onPointerMove(event) {
  if (!dragging.value || props.disabled) return;
  valueFromPointer(event);
}

function release(event) {
  if (!dragging.value) return;
  dragging.value = false;
  try { track.value?.releasePointerCapture?.(event.pointerId); } catch { /* 指针已释放时忽略 */ }
}

function onKeydown(event) {
  if (props.disabled) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
    event.preventDefault();
    emitValue(safeValue.value - props.step);
  } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
    event.preventDefault();
    emitValue(safeValue.value + props.step);
  } else if (event.key === 'Home') {
    event.preventDefault();
    emitValue(props.min);
  } else if (event.key === 'End') {
    event.preventDefault();
    emitValue(props.max);
  }
}
</script>

<template>
  <div
    ref="track"
    class="wake"
    :class="{ dragging, disabled }"
    role="slider"
    :tabindex="disabled ? -1 : 0"
    :aria-label="ariaLabel"
    :aria-valuemin="min"
    :aria-valuemax="max"
    :aria-valuenow="safeValue"
    :aria-disabled="disabled || undefined"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="release"
    @pointercancel="release"
    @keydown="onKeydown"
  >
    <span v-for="(bar, index) in barStates" :key="index" :class="{ past: bar.past, at: bar.at }"></span>
  </div>
</template>
