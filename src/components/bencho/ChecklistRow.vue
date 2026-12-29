<script setup>
// 交互概念移植自 Bencho 的 Checklist（MIT，见同目录 NOTICE.md）。
defineProps({
  checked: { type: Boolean, default: false },
  label: { type: String, default: '' },
});
const emit = defineEmits(['toggle']);
</script>

<template>
  <article class="cl-row" :class="{ done: checked }">
    <button
      class="ck-box"
      type="button"
      :aria-pressed="checked"
      :aria-label="checked ? `取消完成 ${label}` : `标记完成 ${label}`"
      @click="emit('toggle')"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 6.8" /></svg>
    </button>
    <div class="ck-main">
      <span class="ck-title"><slot /></span>
      <div v-if="$slots.meta" class="ck-meta"><slot name="meta" /></div>
    </div>
    <div v-if="$slots.actions" class="ck-actions"><slot name="actions" /></div>
  </article>
</template>
