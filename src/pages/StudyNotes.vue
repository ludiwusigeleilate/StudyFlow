<script setup>
import {inject} from 'vue';
import {documentExcerpt} from '../lib/study-document.mjs';
import {SUBJECTS_KEY,DEFAULT_SUBJECTS} from '../lib/subjects.mjs';
const subjects=inject(SUBJECTS_KEY,{value:DEFAULT_SUBJECTS});
import {useToday} from '../lib/day-clock.mjs';
import {computed,ref} from 'vue';
import {weakPoints,reviewTaskCandidates} from '../lib/learning.mjs';
import {noteIsDue,queryNotes} from '../lib/notes.mjs';
const props=defineProps({state:{type:Object,required:true}});
const emit=defineEmits(['open','create','edit','delete','review','review-due','review-plan']);
const currentType=ref('all'),currentSubject=ref('全部'),search=ref(''),dueOnly=ref(false);
const today=useToday();
const visible=computed(()=>queryNotes(props.state.notes,{type:currentType.value,subject:currentSubject.value,query:search.value,dueOnly:dueOnly.value,day:today.value}));
const visibleDue=computed(()=>visible.value.filter(n=>noteIsDue(n,today.value)));
const weaknesses=computed(()=>weakPoints(props.state,today.value).slice(0,5));
const reviewTasks=computed(()=>reviewTaskCandidates(props.state,today.value));
const dueCount=computed(()=>props.state.notes.filter(n=>noteIsDue(n,today.value)).length);
const tags=n=>String(n.tags||'').split(',').filter(Boolean).slice(0,6);
</script>
<template>
<div class="native-page notes-page"><header class="native-heading"><div><div class="eyebrow">学习资料 / 笔记</div><h1>错题与笔记</h1><p class="subtle">按科目管理错题、笔记和复习记录。</p></div><button class="sf-button primary" @click="emit('create')">＋ 新建学习记录</button></header>
 <div class="notes-review-toolbar"><span>{{state.notes.length}} 条记录<span v-if="dueCount"> · {{dueCount}} 道待复习</span></span><button v-if="visibleDue.length" class="sf-button primary" @click="emit('review-due',visibleDue.map(n=>n.id))">连续复习 {{visibleDue.length}} 道</button></div>
 <details v-if="weaknesses.length" class="notes-insights"><summary>薄弱知识点与复习安排</summary><section class="sf-panel prediction-panel"><div class="panel-heading"><div><h3>薄弱知识点与复习安排</h3><p>按到期数量和复习反馈排序，不依赖 AI 接口。</p></div><button class="sf-button secondary" :disabled="!reviewTasks.length" @click="emit('review-plan')">安排 {{reviewTasks.length}} 项今日复习</button></div><div class="insight-list"><p v-for="item in weaknesses" :key="item.key"><strong>{{item.subject}} · {{item.topic}}</strong>　{{item.count}} 道错题，{{item.due}} 道到期<span v-if="item.again">，{{item.again}} 道仍需巩固</span>。<br /><span v-if="item.reasons.length">错误提示：{{item.reasons.join('；')}}。</span>该科近 14 天记录 {{item.recentMinutes}} 分钟。</p></div></section></details>
 <section class="sf-panel"><div class="notes-filterbar"><div class="note-tabs"><button v-for="t in [{id:'all',label:'全部'},{id:'mistake',label:'错题本'},{id:'note',label:'学习笔记'}]" :key="t.id" :class="{active:currentType===t.id}" @click="currentType=t.id">{{t.label}}</button></div><div class="notes-search"><select v-model="currentSubject" aria-label="科目筛选"><option>全部</option><option v-for="s in subjects" :key="s">{{s}}</option></select><input v-model="search" type="search" placeholder="搜索知识点、标签、关键词…" aria-label="搜索学习记录" /></div></div>
 <div class="notes-subfilter"><button class="note-due-toggle" :class="{active:dueOnly}" @click="dueOnly=!dueOnly">{{dueOnly?'✓ ':''}}只看待复习 <b>{{dueCount}}</b></button><span>{{visible.length}} 条记录</span></div>
 <div v-if="!visible.length" class="empty-state">没有符合条件的记录，试试切换筛选条件或新建一条。</div>
 <div v-else class="notes-cards"><article v-for="note in visible" :key="note.id" class="knowledge-card"><div class="knowledge-top"><span class="knowledge-type" :class="note.type">{{note.type==='mistake'?'错题':'笔记'}} · {{note.subject}}</span><span v-if="noteIsDue(note,today)" class="knowledge-due">待复习</span><span class="knowledge-date">{{note.updated}}</span></div><h3><button class="note-open" @click="emit('open',note)">{{note.title}}</button></h3><p v-if="note.knowledgePoint" class="knowledge-reason">知识点：{{note.knowledgePoint}}</p><p v-if="note.attachments?.length" class="knowledge-reason">{{note.attachments.length}} 张图片</p><p class="knowledge-preview">{{documentExcerpt(note.content)}}</p><p v-if="note.reason" class="knowledge-reason">提示：{{note.reason}}</p><div class="knowledge-tags"><span v-for="tag in tags(note)" :key="tag">{{tag}}</span></div><div class="knowledge-footer"><small v-if="note.type==='mistake'">{{note.nextReview?`下次复习：${note.nextReview}`:'建议尽快复习'}} · 已复习 {{note.reviewCount||0}} 次</small><small v-else>随时可以回顾</small><div><button class="link-button" @click="emit('edit',note)">编辑</button><button v-if="note.type==='mistake'" class="link-button" @click="emit('review',note)">开始复习</button><button class="link-button note-delete" @click="emit('delete',note)">删除</button></div></div></article></div>
 </section>
</div>
</template>
