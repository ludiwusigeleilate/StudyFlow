<script>
// 模块级计数器用于生成唯一的 SVG 滤镜 id，避免同一页面多个开关互相串用滤镜。
let uid = 0;
</script>

<script setup>
// 交互概念移植自 Bencho 的 Liquid toggle（MIT，见同目录 NOTICE.md）。
import { onBeforeUnmount, ref } from 'vue';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  size: { type: String, default: 'md' },
  ariaLabel: { type: String, default: '开关' },
});
const emit = defineEmits(['update:modelValue']);

const filterId = `liq-goo-${++uid}`;
const moving = ref(false);
let settleTimer = null;

function toggle() {
  if (props.disabled) return;
  emit('update:modelValue', !props.modelValue);
  moving.value = true;
  clearTimeout(settleTimer);
  settleTimer = setTimeout(() => { moving.value = false; }, 480);
}

onBeforeUnmount(() => clearTimeout(settleTimer));
</script>

<template>
  <button
    type="button"
    class="liq"
    :class="[{ on: modelValue, moving, big: size === 'lg', sm: size === 'sm' }]"
    role="switch"
    :aria-checked="modelValue"
    :aria-label="ariaLabel"
    :disabled="disabled"
    @click="toggle"
  >
    <svg class="goo-defs" width="0" height="0" aria-hidden="true">
      <defs>
        <filter :id="filterId" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="smear" />
          <feColorMatrix in="smear" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -10" />
        </filter>
      </defs>
    </svg>
    <span class="liq-blobs" :style="{ filter: `url(#${filterId})` }">
      <span class="liq-thumb"></span>
      <span class="liq-drop"></span>
    </span>
  </button>
</template>
