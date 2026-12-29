<script setup>
import { ref } from 'vue';
import ChecklistRow from './bencho/ChecklistRow.vue';
import { SUBJECT_COLORS } from '../lib/palette.mjs';

defineProps({
  tasks: { type: Array, required: true },
  showDate: { type: Boolean, default: false },
  emptyText: { type: String, default: '还没有任务，点右上角「新建任务」开始安排。' },
});
const limit = ref(50);
const emit = defineEmits(['toggle', 'edit', 'delete', 'focus']);
</script>

<template>
  <TransitionGroup v-if="tasks.length" name="cl" tag="div" class="task-rows">
    <ChecklistRow
      v-for="task in tasks.slice(0, limit)"
      :key="task.id"
      :checked="task.done"
      :label="task.title"
      @toggle="emit('toggle', task.id)"
    >
      <template #default>{{ task.title }}</template>
      <template #meta>
        <span class="subj"><i :style="{ background: SUBJECT_COLORS[task.subject] || 'var(--muted)' }"></i>{{ task.subject }}</span>
        <span>{{ task.minutes }} 分钟</span>
        <span v-if="task.start && task.end" class="num-text">{{ task.start }}–{{ task.end }}</span>
        <span v-else-if="showDate" class="num-text">{{ task.due.slice(5) }}</span>
        <span v-if="task.priority === '高'" class="prio">优先</span>
      </template>
      <template #actions>
        <button
          v-if="!task.done"
          class="icon-btn"
          type="button"
          title="开始专注"
          :aria-label="`开始专注 ${task.title}`"
          @click="emit('focus', task.id)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m10 8.5 6 3.5-6 3.5Z" /></svg>
        </button>
        <button
          class="icon-btn"
          type="button"
          title="编辑"
          :aria-label="`编辑 ${task.title}`"
          @click="emit('edit', task)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16Z" /><path d="m13.5 6.5 4 4" /></svg>
        </button>
        <button
          class="icon-btn danger"
          type="button"
          title="删除"
          :aria-label="`删除 ${task.title}`"
          @click="emit('delete', task)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5" /></svg>
        </button>
      </template>
    </ChecklistRow>
  </TransitionGroup>
  <div v-else class="empty-state">{{ emptyText }}</div>
  <button v-if="tasks.length > limit" class="sf-button secondary block-btn" type="button" @click="limit += 50">
    加载更多任务（已显示 {{ limit }} / {{ tasks.length }}）
  </button>
</template>
