<script setup>
// 交互概念移植自 Bencho 的 Label input（MIT，见同目录 NOTICE.md）。
import { computed, onMounted, ref, useAttrs } from 'vue';

defineOptions({ inheritAttrs: false });

const props = defineProps({
  modelValue: { type: [String, Number], default: '' },
  label: { type: String, required: true },
  type: { type: String, default: 'text' },
});
const emit = defineEmits(['update:modelValue']);

const attrs = useAttrs();
const inputEl = ref(null);
const chars = computed(() => Array.from(props.label));

// 动态插入的弹窗不会自动处理 autofocus 属性，这里在挂载后主动聚焦。
onMounted(() => {
  if (attrs.autofocus === '' || attrs.autofocus === true) inputEl.value?.focus();
});
</script>

<template>
  <label class="lbi">
    <input
      ref="inputEl"
      :aria-label="label"
      v-bind="$attrs"
      :type="type"
      :value="modelValue"
      placeholder=" "
      @input="emit('update:modelValue', $event.target.value)"
    />
    <span class="lbi-label" aria-hidden="true">
      <span v-for="(ch, index) in chars" :key="index" :style="{ '--i': index }">{{ ch }}</span>
    </span>
  </label>
</template>
