<script setup>
// 交互概念移植自 Bencho 的 Seek（MIT，见同目录 NOTICE.md）。
import { nextTick, onBeforeUnmount, ref } from 'vue';

const props = defineProps({
  modelValue: { type: String, default: '' },
  placeholder: { type: String, default: '搜索…' },
  ariaLabel: { type: String, default: '搜索' },
});
const emit = defineEmits(['update:modelValue', 'search']);

const open = ref(false);
const inputEl = ref(null);
let focusTimer = null;

function onButton() {
  if (!open.value) {
    open.value = true;
    nextTick(() => {
      clearTimeout(focusTimer);
      focusTimer = setTimeout(() => inputEl.value?.focus(), 180);
    });
    return;
  }
  if (props.modelValue.trim()) emit('search', props.modelValue.trim());
  else close();
}

function close() {
  clearTimeout(focusTimer);
  open.value = false;
}

function onInput(event) {
  emit('update:modelValue', event.target.value);
}

function onBlur() {
  if (!props.modelValue.trim()) close();
}

function onKeydown(event) {
  if (event.key === 'Enter' && props.modelValue.trim()) emit('search', props.modelValue.trim());
  if (event.key === 'Escape') {
    emit('update:modelValue', '');
    close();
    inputEl.value?.blur();
  }
}

onBeforeUnmount(() => clearTimeout(focusTimer));
</script>

<template>
  <div class="seek" :class="{ open }">
    <button class="seek-btn" type="button" :aria-label="ariaLabel" :aria-expanded="open" @click="onButton">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.6-3.6" />
      </svg>
    </button>
    <input
      ref="inputEl"
      type="search"
      :value="modelValue"
      :placeholder="placeholder"
      :aria-label="ariaLabel"
      autocomplete="off"
      @input="onInput"
      @blur="onBlur"
      @keydown="onKeydown"
    />
  </div>
</template>
