<script setup>
import {inject} from 'vue';
import {documentExcerpt} from '../lib/study-document.mjs';
import {SUBJECTS_KEY,DEFAULT_SUBJECTS} from '../lib/subjects.mjs';
const subjects=inject(SUBJECTS_KEY,{value:DEFAULT_SUBJECTS});
import {useToday} from '../lib/day-clock.mjs';
import AppIcon from '../components/AppIcon.vue';
import {computed,ref,watch} from 'vue';
import {weakPoints,reviewTaskCandidates} from '../lib/learning.mjs';
import {noteIsDue,queryNotes} from '../lib/notes.mjs';
const props=defineProps({state:{type:Object,required:true}});
const emit=defineEmits(['open','create','edit','delete','review','review-due','review-plan']);
const currentType=ref('all'),currentSubject=ref('全部'),search=ref(''),dueOnly=ref(false);
const today=useToday();
const chapter=ref(''),point=ref('');
const catalog=computed(()=>props.state.notes.filter(n=>currentSubject.value==='全部'||n.subject===currentSubject.value));
const chapters=computed(()=>[...new Set(catalog.value.map(n=>n.chapter).filter(Boolean))]);
const points=computed(()=>[...new Set(catalog.value.filter(n=>!chapter.value||n.chapter===chapter.value).map(n=>n.knowledgePoint).filter(Boolean))]);
watch(currentSubject,()=>{chapter.value='';point.value='';});
watch(chapter,()=>{point.value='';});
watch(chapters,list=>{if(!list.includes(chapter.value))chapter.value='';});
watch(points,list=>{if(!list.includes(point.value))point.value='';});
function reset(){currentSubject.value='全部';currentType.value='all';chapter.value='';point.value='';search.value='';dueOnly.value=false;}
const visible=computed(()=>queryNotes(props.state.notes,{type:currentType.value,subject:currentSubject.value,chapter:chapter.value,point:point.value,query:search.value,dueOnly:dueOnly.value,day:today.value}));
const visibleDue=computed(()=>visible.value.filter(n=>noteIsDue(n,today.value)));
const weaknesses=computed(()=>weakPoints(props.state,today.value).slice(0,5));
const reviewTasks=computed(()=>reviewTaskCandidates(props.state,today.value,7));
const tags=n=>String(n.tags||'').split(',').filter(Boolean).slice(0,6);
</script>
<template>
<div class="native-page notes-page"><header class="folio-heading">
  <h1>错题与笔记</h1>
  <div><button class="sf-button secondary" @click="emit('create')">＋ 新建学习记录</button>
  <button class="sf-button primary" @click="emit('create','ai')"><AppIcon name="ai"/>图片 / AI 整理</button></div>
 </header>

 <section class="notes-library"><div class="notes-filterbar"><div class="note-tabs"><button v-for="t in [{id:'all',label:'全部'},{id:'mistake',label:'错题本'},{id:'note',label:'学习笔记'}]" :key="t.id" :class="{active:currentType===t.id}" @click="currentType=t.id">{{t.label}}</button></div></div><div class="folio-filters"><select v-model="currentSubject" aria-label="科目筛选"><option value="全部">全部科目</option><option v-for="s in subjects" :key="s">{{s}}</option></select>
 <select v-model="chapter" aria-label="章节筛选"><option value="">全部章节</option><option v-for="c in chapters" :key="c">{{c}}</option></select>
 <select v-model="point" aria-label="知识点筛选"><option value="">全部知识点</option><option v-for="p in points" :key="p">{{p}}</option></select>
 <input v-model="search" type="search" placeholder="搜索知识点、标签、关键词…" aria-label="搜索学习记录" /></div>
 <div class="notes-subfilter"><button class="note-due-toggle" :class="{active:dueOnly}" :aria-pressed="dueOnly" @click="dueOnly=!dueOnly">{{dueOnly?'✓ ':''}}只看待复习</button><button v-if="visibleDue.length" class="link-button" @click="emit('review-due',visibleDue.map(n=>n.id))">连续复习</button></div>
 <div v-if="!visible.length" class="empty-state"><template v-if="state.notes.length">没有符合条件的记录。<button class="link-button" @click="reset">清空筛选</button></template><template v-else><AppIcon name="notes"/><h3>从一张题目截图开始</h3>上传题目或课堂笔记，小砚会整理正文并建议章节和知识点。<br>核对后保存，就能按分类找到它。</template></div>
 <div v-else class="folio-list"><article v-for="note in visible" :key="note.id" class="knowledge-card"><button v-if="note.attachments?.length" class="folio-photo" aria-label="打开含图记录" @click="emit('open',note)"><img loading="lazy" :src="note.attachments[0].data" alt="原图"></button><div class="knowledge-top"><span class="knowledge-type" :class="note.type">{{note.type==='mistake'?'错题':'笔记'}} · {{note.subject}}</span><span v-if="noteIsDue(note,today)" class="knowledge-due">待复习</span><span class="knowledge-date">{{note.updated}}</span></div><h3><button class="note-open" @click="emit('open',note)">{{note.title}}</button></h3><p v-if="note.chapter||note.knowledgePoint" class="folio-path"><button v-if="note.chapter" @click="chapter=note.chapter">{{note.chapter}}</button><span v-if="note.chapter&&note.knowledgePoint"> / </span><button v-if="note.knowledgePoint" @click="point=note.knowledgePoint">{{note.knowledgePoint}}</button></p><p class="knowledge-preview">{{documentExcerpt(note.content)}}</p><p v-if="note.reason" class="knowledge-reason">提示：{{note.reason}}</p><div class="knowledge-tags"><span v-for="tag in tags(note)" :key="tag">{{tag}}</span></div><div class="knowledge-footer"><small v-if="note.type==='mistake'">{{note.nextReview?`下次复习：${note.nextReview}`:'建议尽快复习'}} · 已复习 {{note.reviewCount||0}} 次</small><small v-else>随时可以回顾</small><div><button class="link-button" @click="emit('edit',note)">编辑</button><button v-if="note.type==='mistake'" class="link-button" @click="emit('review',note)">开始复习</button><button class="link-button note-delete" @click="emit('delete',note)">删除</button></div></div></article></div>
 </section>
 <details v-if="weaknesses.length" class="notes-insights"><summary>薄弱知识点与复习安排</summary><section class="sf-panel prediction-panel"><div class="panel-heading"><div><h3>薄弱知识点与复习安排</h3><p>按掌握情况安排未来七天（含今天），每次最多 10 项。</p></div><button class="sf-button secondary" :disabled="!reviewTasks.length" @click="emit('review-plan')">预览 {{reviewTasks.length}} 项复习</button></div>
 <p v-for="task in reviewTasks" :key="task.noteId" class="setting-hint">{{task.due}} · {{task.title}} · {{task.minutes}} 分钟</p><div class="insight-list"><p v-for="item in weaknesses" :key="item.key"><strong>{{item.subject}} · {{item.topic}}</strong>　{{item.count}} 道错题，{{item.due}} 道到期<span v-if="item.again">，{{item.again}} 道仍需巩固</span>。<br /><span v-if="item.reasons.length">错误提示：{{item.reasons.join('；')}}。</span>该科近 14 天记录 {{item.recentMinutes}} 分钟。</p></div></section></details>
</div>
</template>
