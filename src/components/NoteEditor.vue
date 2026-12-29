<script setup>
import { reactive, watch } from 'vue';
import { SUBJECTS } from '../lib/planner.mjs';
import LabelInput from './bencho/LabelInput.vue';

const props = defineProps({
  note: { type: Object, default: null },
  error: { type: String, default: '' },
});
const emit = defineEmits(['close', 'save']);
const form = reactive({ type: 'mistake', subject: '408', title: '', content: '', reason: '', tags: '' });
watch(() => props.note, note => Object.assign(form, {
  type: note?.type || 'mistake',
  subject: note?.subject || '408',
  title: note?.title || '',
  content: note?.content || '',
  reason: note?.reason || '',
  tags: note?.tags || '',
}), { immediate: true });
</script>

<template>
  <div class="modal-overlay" @click.self="emit('close')">
    <section class="edit-dialog note-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="note-editor-title">
      <div class="dialog-title">
        <h2 id="note-editor-title">{{ note ? '编辑学习记录' : '新建学习记录' }}</h2>
        <button class="icon-button" type="button" aria-label="关闭编辑框" @click="emit('close')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </div>
      <form class="task-form" @submit.prevent="emit('save', { ...form, id: note?.id ?? null })">
        <LabelInput
          v-model="form.title"
          label="标题"
          maxlength="80"
          required
          autofocus
          autocomplete="off"
        />
        <div class="form-grid">
          <label class="field">
            记录类型
            <select v-model="form.type">
              <option value="mistake">错题</option>
              <option value="note">知识笔记</option>
            </select>
          </label>
          <label class="field">
            学习科目
            <select v-model="form.subject">
              <option v-for="subject in SUBJECTS" :key="subject">{{ subject }}</option>
            </select>
          </label>
        </div>
        <label class="field form-row">
          正文
          <textarea v-model="form.content" rows="7" maxlength="50000" required placeholder="题目、错误分析、关键知识点与改正方法…"></textarea>
        </label>
        <div class="form-grid">
          <label class="field">
            错误原因 / 复习提示
            <input v-model="form.reason" maxlength="1000" placeholder="例如：没有先检查链表为空" />
          </label>
          <label class="field">
            标签（逗号分隔）
            <input v-model="form.tags" maxlength="500" placeholder="408,数据结构,链表" />
          </label>
        </div>
        <p v-if="error" role="alert" class="form-error">{{ error }}</p>
        <div class="dialog-actions">
          <button type="button" class="sf-button secondary" @click="emit('close')">取消</button>
          <button class="sf-button primary" type="submit">保存记录</button>
        </div>
      </form>
    </section>
  </div>
</template>
