<script setup>
defineProps({ tasks: { type: Array, required: true }, showDate: { type: Boolean, default: false } });
const emit = defineEmits(['toggle', 'edit', 'delete', 'focus']);
const colors = { 数学: '#718af0', 英语: '#f0a462', '408': '#58b99c', 政治: '#ae89e6' };
</script>

<template>
  <div v-if="!tasks.length" class="empty-state">还没有任务。点右上角的「新建任务」开始安排吧。</div>
  <div v-else class="task-rows">
    <article v-for="task in tasks" :key="task.id" class="sf-task-row">
      <button class="task-checkbox" :class="{ checked: task.done }" :aria-label="task.done ? '取消完成' : '标记完成'" @click="emit('toggle', task.id)">{{ task.done ? '✓' : '' }}</button>
      <div class="task-detail"><div class="task-name" :class="{ completed: task.done }">{{ task.title }}</div><div class="task-subline"><span><i class="subject-indicator" :style="{ background: colors[task.subject] || '#999' }"></i>{{ task.subject }}</span><span>◷ {{ task.minutes }} 分钟</span><span v-if="task.start && task.end">{{ task.start }}—{{ task.end }}</span><span v-else-if="showDate">{{ task.due }}</span><span v-if="task.priority === '高'" class="priority-chip">优先</span></div></div>
      <div class="task-row-actions"><button type="button" class="tiny-action" title="编辑" :aria-label="`编辑 ${task.title}`" @click="emit('edit', task)">编辑</button><button type="button" class="tiny-action danger-hover" title="删除" :aria-label="`删除 ${task.title}`" @click="emit('delete', task)">删除</button><button v-if="!task.done" type="button" class="tiny-play" title="专注学习" :aria-label="`专注学习 ${task.title}`" @click="emit('focus', task.id)">▶</button></div>
    </article>
  </div>
</template>
