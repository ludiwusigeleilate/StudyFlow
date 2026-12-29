<script setup>
// 交互概念移植自 Bencho 的 One-time code（MIT，见同目录 NOTICE.md）。
import { computed, nextTick, ref, watch } from 'vue';

const props = defineProps({
  modelValue: { type: String, default: '' },
  length: { type: Number, default: 6 },
  ariaLabel: { type: String, default: '验证码' },
  autocomplete: { type: String, default: 'one-time-code' },
  disabled: { type: Boolean, default: false },
});
const emit = defineEmits(['update:modelValue', 'complete']);

const inputs = ref([]);
const cells = ref(Array.from({ length: props.length }, () => ''));

function setInputRef(el, index) {
  if (el) inputs.value[index] = el;
}

function emitValue() {
  emit('update:modelValue', cells.value.join(''));
}

function emitIfComplete() {
  if (cells.value.every(Boolean)) emit('complete', cells.value.join(''));
}

function focusCell(index) {
  const target = inputs.value[Math.max(0, Math.min(props.length - 1, index))];
  target?.focus();
  target?.select?.();
}

function onInput(index, event) {
  const digits = event.target.value.replace(/\D/g, '');
  if (digits.length > 1) {
    fillDigits(index, digits);
    event.target.value = cells.value[index];
    return;
  }
  const digit = digits;
  event.target.value = digit;
  cells.value[index] = digit;
  emitValue();
  if (digit && index < props.length - 1) nextTick(() => focusCell(index + 1));
  emitIfComplete();
}

function onKeydown(index, event) {
  if (event.key === 'Backspace' && !cells.value[index] && index > 0) {
    event.preventDefault();
    cells.value[index - 1] = '';
    emitValue();
    nextTick(() => focusCell(index - 1));
    return;
  }
  if (event.key === 'ArrowLeft' && index > 0) {
    event.preventDefault();
    focusCell(index - 1);
  }
  if (event.key === 'ArrowRight' && index < props.length - 1) {
    event.preventDefault();
    focusCell(index + 1);
  }
}

function onPaste(index, event) {
  event.preventDefault();
  fillDigits(index, (event.clipboardData?.getData('text') || '').replace(/\D/g, ''));
}

function fillDigits(index, value) {
  if (value.length === props.length) index = 0;
  const digits = value.slice(0, props.length - index).split('');
  if (!digits.length) return;
  digits.forEach((digit, offset) => { cells.value[index + offset] = digit; });
  emitValue();
  nextTick(() => focusCell(index + digits.length));
  emitIfComplete();
}

watch(() => props.modelValue, value => {
  const next = String(value || '').replace(/\D/g, '').slice(0, props.length);
  if (next && next === cells.value.join('')) return;
  cells.value = Array.from({ length: props.length }, (_, index) => next[index] || '');
}, { immediate: true });

watch(() => props.length, length => {
  cells.value = Array.from({ length }, (_, index) => cells.value[index] || '');
});
</script>

<template>
  <div class="otp" role="group" :aria-label="ariaLabel">
    <input
      v-for="(cell, index) in cells"
      :key="index"
      :ref="el => setInputRef(el, index)"
      :value="cell"
      :class="{ filled: !!cell }"
      type="text"
      inputmode="numeric"
      pattern="[0-9]*"
      :maxlength="index === 0 ? length : 1"
      :autocomplete="index === 0 ? autocomplete : 'off'"
      :disabled="disabled"
      :aria-label="`${ariaLabel}第 ${index + 1} 位`"
      @input="onInput(index, $event)"
      @keydown="onKeydown(index, $event)"
      @paste="onPaste(index, $event)"
      @focus="$event.target.select()"
    />
  </div>
</template>
