<script setup>
// 交互概念移植自 Bencho 的 Slide to confirm（MIT，见同目录 NOTICE.md）。
import { onBeforeUnmount, ref, watch } from 'vue';

const props = defineProps({
  label: { type: String, default: '滑动确认' },
  doneLabel: { type: String, default: '已确认' },
  disabled: { type: Boolean, default: false },
  resetDelay: { type: Number, default: 1800 },
});
const emit = defineEmits(['confirm']);

const root = ref(null);
const progress = ref(0);
const dragging = ref(false);
const done = ref(false);
let startX = 0;
let startProgress = 0;
let resetTimer = null;

function triggerConfirm() {
  if (props.disabled || done.value) return;
  done.value = true;
  progress.value = 1;
  emit('confirm');
  clearTimeout(resetTimer);
  resetTimer = setTimeout(() => {
    done.value = false;
    progress.value = 0;
  }, props.resetDelay);
}

function maxTravel() {
  return Math.max(1, (root.value?.getBoundingClientRect().width || 300) - 53);
}

function onPointerDown(event) {
  if (props.disabled || done.value || !event.target.closest('.sc-handle')) return;
  dragging.value = true;
  startX = event.clientX;
  startProgress = progress.value;
  root.value?.setPointerCapture?.(event.pointerId);
}

function onPointerMove(event) {
  if (!dragging.value) return;
  const next = startProgress + (event.clientX - startX) / maxTravel();
  progress.value = Math.min(1, Math.max(0, next));
}

function release(event) {
  if (!dragging.value) return;
  dragging.value = false;
  try { root.value?.releasePointerCapture?.(event.pointerId); } catch { /* 指针已释放时忽略 */ }
  if (progress.value >= 0.78) triggerConfirm();
  else progress.value = 0;
}

function onHandleKeydown(event) {
  if (props.disabled || done.value) return;
  if (['ArrowRight', 'End', 'Enter', ' '].includes(event.key)) {
    event.preventDefault();
    triggerConfirm();
  }
}

watch(() => props.disabled, disabled => {
  if (disabled && !done.value) {
    dragging.value = false;
    progress.value = 0;
  }
});

onBeforeUnmount(() => clearTimeout(resetTimer));
</script>

<template>
  <div
    ref="root"
    class="slide-confirm"
    :class="{ dragging, disabled, 'is-done': done }"
    :data-done="done ? 'true' : 'false'"
    :style="{ '--p': progress }"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="release"
    @pointercancel="release"
  >
    <span class="sc-text">{{ done ? doneLabel : label }}</span>
    <span class="sc-fill" aria-hidden="true"></span>
    <button
      class="sc-handle"
      type="button"
      :aria-label="done ? doneLabel : label"
      :aria-disabled="disabled || done"
      :disabled="disabled || done"
      @keydown="onHandleKeydown"
    >{{ done ? '✓' : '→' }}</button>
  </div>
</template>
