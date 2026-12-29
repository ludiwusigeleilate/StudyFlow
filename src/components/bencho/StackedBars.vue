<script setup>
// 交互概念移植自 Bencho 的 Stacked bars（MIT，见同目录 NOTICE.md）。
import { computed, onMounted, ref, watch } from 'vue';

const props = defineProps({
  // 每列：{ key, label, title, today, values: [{ name, minutes, color }] }
  columns: { type: Array, required: true },
  showTotals: { type: Boolean, default: false },
  ariaLabel: { type: String, default: '按科目堆叠的学习时长柱状图' },
});

const ready = ref(false);
const tip = ref({ visible: false, key: null, left: 0, top: 0, title: '', total: 0, rows: [] });

function totalOf(col) {
  if (typeof col.total === 'number') return col.total;
  return (col.values || []).reduce((sum, item) => sum + Math.max(0, Number(item.minutes) || 0), 0);
}

const renderCols = computed(() => {
  const maxTotal = Math.max(1, ...props.columns.map(totalOf));
  const maxHeight = props.showTotals ? 112 : 128;
  return props.columns.map(col => {
    const total = totalOf(col);
    const values = col.values || [];
    const segments = values
      .filter(item => Number(item.minutes) > 0)
      .map(item => ({
        name: item.name,
        color: item.color,
        height: ready.value ? Math.max(3, Math.round(Number(item.minutes) / maxTotal * maxHeight)) : 0,
      }));
    return {
      key: col.key ?? col.label,
      label: col.label,
      title: col.title || col.label,
      today: !!col.today,
      values,
      total,
      segments,
    };
  });
});

function columnLabel(col) {
  const parts = col.values.filter(item => Number(item.minutes) > 0).map(item => `${item.name} ${item.minutes} 分钟`);
  return `${col.title}，共 ${col.total} 分钟${parts.length ? `：${parts.join('，')}` : ''}`;
}

function showTip(col, event) {
  const rect = event.currentTarget.getBoundingClientRect();
  const rows = col.values
    .filter(item => Number(item.minutes) > 0)
    .map(item => ({ name: item.name, color: item.color, minutes: Number(item.minutes) }));
  tip.value = {
    visible: true,
    key: col.key,
    left: Math.min(window.innerWidth - 90, Math.max(90, rect.left + rect.width / 2)),
    top: rect.top + 6,
    title: col.title,
    total: col.total,
    rows,
  };
}

function hideTip() {
  tip.value = { ...tip.value, visible: false, key: null };
}

onMounted(() => {
  requestAnimationFrame(() => requestAnimationFrame(() => { ready.value = true; }));
});
watch(() => props.columns, hideTip, { deep: true });
</script>

<template>
  <div class="stack-wrap">
    <div class="stack-chart" :class="{ 'has-hot': tip.visible }" role="group" :aria-label="ariaLabel">
      <div
        v-for="col in renderCols"
        :key="col.key"
        class="bar-slot"
        :class="{ today: col.today, hot: tip.visible && tip.key === col.key }"
        tabindex="0"
        role="img"
        :aria-label="columnLabel(col)"
        @pointerenter="showTip(col, $event)"
        @pointerleave="hideTip"
        @focus="showTip(col, $event)"
        @blur="hideTip"
        @keydown.esc="hideTip"
      >
        <span v-if="showTotals" class="bar-value">{{ col.total }}</span>
        <div class="bar-stack">
          <span
            v-for="seg in col.segments"
            :key="seg.name"
            class="seg"
            :style="{ '--c': seg.color, height: `${seg.height}px` }"
          ></span>
        </div>
        <span class="bar-label">{{ col.label }}</span>
      </div>
    </div>

    <div
      class="chart-tip"
      :class="{ show: tip.visible }"
      :style="{ left: `${tip.left}px`, top: `${tip.top}px` }"
      aria-hidden="true"
    >
      <div class="tip-head"><span>{{ tip.title }}</span><span>{{ tip.total }} 分钟</span></div>
      <template v-if="tip.rows.length">
        <div v-for="row in tip.rows" :key="row.name" class="tip-row">
          <i :style="{ '--c': row.color }"></i>{{ row.name }}<b>{{ row.minutes }} 分</b>
        </div>
      </template>
      <div v-else class="tip-row">没有学习记录</div>
    </div>
  </div>
</template>
