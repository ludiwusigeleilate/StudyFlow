<script setup>
import { computed, ref, watch } from 'vue';
import { SUBJECTS, localDay } from '../lib/planner.mjs';
import { noteIsDue, queryNotes } from '../lib/notes.mjs';
import { SUBJECT_COLORS } from '../lib/palette.mjs';
import RollingCounter from '../components/bencho/RollingCounter.vue';
import LiquidToggle from '../components/bencho/LiquidToggle.vue';
import SeekSearch from '../components/bencho/SeekSearch.vue';

const props = defineProps({ state: { type: Object, required: true } });
const emit = defineEmits(['create', 'edit', 'delete', 'review']);
const currentType = ref('all');
const currentSubject = ref('全部');
const search = ref('');
const dueOnly = ref(false);
const today = localDay();
const limit = ref(50);
watch([currentType, currentSubject, search, dueOnly], () => { limit.value = 50; });
const visible = computed(() => queryNotes(props.state.notes, { type: currentType.value, subject: currentSubject.value, query: search.value, dueOnly: dueOnly.value, day: today }));
const dueCount = computed(() => props.state.notes.filter(n => noteIsDue(n, today)).length);
const reviewed = computed(() => props.state.notes.filter(n => n.reviewed).length);
const tags = n => String(n.tags || '').split(',').filter(Boolean).slice(0, 6);
const typeTabs = [{ id: 'all', label: '全部' }, { id: 'mistake', label: '错题本' }, { id: 'note', label: '学习笔记' }];
</script>

<template>
  <div class="native-page notes-page">
    <header class="page-head">
      <div><h1>错题与笔记</h1></div>
      <div class="head-actions">
        <button type="button" class="sf-button primary" @click="emit('create')">＋ 新建学习记录</button>
      </div>
    </header>

    <div class="metric-grid note-metrics">
      <div class="metric-card"><div class="metric-caption">全部记录</div><strong><RollingCounter :value="state.notes.length" /></strong></div>
      <div class="metric-card"><div class="metric-caption">当前待复习</div><strong><RollingCounter :value="dueCount" /></strong></div>
      <div class="metric-card"><div class="metric-caption">已复习过</div><strong><RollingCounter :value="reviewed" /></strong></div>
    </div>

    <section class="sf-panel notes-panel">
      <div class="notes-filterbar">
        <div class="note-tabs">
          <button v-for="t in typeTabs" :key="t.id" type="button" :class="{ active: currentType === t.id }" @click="currentType = t.id">{{ t.label }}</button>
        </div>
        <div class="notes-search">
          <select v-model="currentSubject" class="subject-select" aria-label="科目筛选">
            <option>全部</option>
            <option v-for="s in SUBJECTS" :key="s">{{ s }}</option>
          </select>
          <SeekSearch v-model="search" placeholder="搜索知识点、标签…" aria-label="搜索学习记录" />
        </div>
      </div>

      <div class="notes-subfilter">
        <label class="due-toggle">
          <LiquidToggle v-model="dueOnly" aria-label="只看待复习" size="sm" />
          <span>只看待复习</span>
          <b>{{ dueCount }}</b>
        </label>
        <span class="notes-count">{{ visible.length }} 条记录</span>
      </div>

      <div v-if="!visible.length" class="empty-state">没有符合条件的记录，试试切换筛选条件或新建一条。</div>
      <div v-else class="notes-cards">
        <article v-for="note in visible.slice(0, limit)" :key="note.id" class="knowledge-card">
          <div class="knowledge-top">
            <span class="knowledge-type" :class="note.type"><i :style="{ background: SUBJECT_COLORS[note.subject] || 'var(--muted)' }"></i>{{ note.type === 'mistake' ? '错题' : '笔记' }} · {{ note.subject }}</span>
            <span v-if="noteIsDue(note, today)" class="knowledge-due">待复习</span>
            <span class="knowledge-date">{{ note.updated }}</span>
          </div>
          <h3>{{ note.title }}</h3>
          <p class="knowledge-preview">{{ note.content }}</p>
          <p v-if="note.reason" class="knowledge-reason">{{ note.reason }}</p>
          <div v-if="tags(note).length" class="knowledge-tags">
            <span v-for="tag in tags(note)" :key="tag">#{{ tag }}</span>
          </div>
          <div class="knowledge-footer">
            <small v-if="note.type === 'mistake'">{{ note.nextReview ? `下次复习 ${note.nextReview}` : '建议尽快复习' }} · 已复习 {{ note.reviewCount || 0 }} 次</small>
            <small v-else>随时可以回顾</small>
            <div>
              <button type="button" class="link-button" @click="emit('edit', note)">编辑</button>
              <button v-if="note.type === 'mistake'" type="button" class="link-button" @click="emit('review', note)">已复习 ✓</button>
              <button type="button" class="link-button note-delete" @click="emit('delete', note)">删除</button>
            </div>
          </div>
        </article>
      </div>
      <button v-if="visible.length > limit" type="button" class="sf-button secondary block-btn" @click="limit += 50">
        加载更多记录（已显示 {{ limit }} / {{ visible.length }}）
      </button>
    </section>
  </div>
</template>
