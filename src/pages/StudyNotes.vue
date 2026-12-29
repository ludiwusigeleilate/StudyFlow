<script setup>
import NoteTree from '../components/NoteTree.vue';
import {documentExcerpt} from '../lib/study-document.mjs';
import {useToday} from '../lib/day-clock.mjs';
import AppIcon from '../components/AppIcon.vue';
import {computed,ref,watch} from 'vue';
import {weakPoints,reviewTaskCandidates} from '../lib/learning.mjs';
import {noteIsDue,queryNotes,noteTree,notePath} from '../lib/notes.mjs';
const props=defineProps({state:{type:Object,required:true}});
const emit=defineEmits(['open','create','edit','delete','review','review-due','review-plan']);
const currentType=ref('all'),search=ref(''),dueOnly=ref(false);
const today=useToday();
const selection=ref([]),treeOpen=ref(false);
const tree=computed(()=>noteTree(props.state.notes));
const scoped=computed(()=>props.state.notes.filter(n=>selection.value.every((v,i)=>notePath(n)[i]===v)));
watch(scoped,items=>{if(selection.value.length&&!items.length)selection.value=[];});
function reset(){selection.value=[];currentType.value='all';search.value='';dueOnly.value=false;}
function select(path){selection.value=path;if(path.length===4)treeOpen.value=false;}
const visible=computed(()=>queryNotes(scoped.value,{type:currentType.value,query:search.value,dueOnly:dueOnly.value,day:today.value}));
const visibleDue=computed(()=>visible.value.filter(n=>noteIsDue(n,today.value)));
const reviewState=computed(()=>({...props.state,notes:visible.value}));
const weaknesses=computed(()=>weakPoints(reviewState.value,today.value).slice(0,5));
const reviewTasks=computed(()=>reviewTaskCandidates(reviewState.value,today.value,7));
const tags=n=>String(n.tags||'').split(',').filter(Boolean).slice(0,6);
</script>
<template>
<div class="native-page notes-page"><header class="folio-heading">
  <h1>错题与笔记</h1>
  <div><button class="sf-button secondary" @click="emit('create')">＋ 新建学习记录</button>
  <button class="sf-button primary" @click="emit('create','ai')"><AppIcon name="ai"/>图片 / AI 整理</button></div>
 </header>

 <div class="shelf-layout">
 <button class="shelf-toggle" :aria-expanded="treeOpen" @click="treeOpen=!treeOpen"><AppIcon name="panel"/> {{selection.join(' / ')||'教材目录'}} <span>{{treeOpen?'收起':'展开'}}</span></button>
 <aside class="shelf" :class="{expanded:treeOpen}" aria-label="教材目录">
  <h2>教材目录</h2>
  <button class="shelf-all" :class="{selected:!selection.length}" @click="selection=[];treeOpen=false">所有记录</button>
  <NoteTree :nodes="tree" :selected="selection" @choose="select"/>
  <p v-if="!tree.size" class="setting-hint">保存后按教材自动归档</p>
 </aside>
 <div class="shelf-main">
 <section class="notes-library"><div class="notes-filterbar"><div v-glide class="note-tabs glide"><button v-for="t in [{id:'all',label:'全部'},{id:'mistake',label:'错题本'},{id:'note',label:'学习笔记'}]" :key="t.id" :aria-pressed="currentType===t.id" :class="{active:currentType===t.id}" @click="currentType=t.id">{{t.label}}</button></div></div><div class="folio-filters"><input v-model="search" type="search" placeholder="搜索知识点、标签、关键词…" aria-label="搜索学习记录" /></div>
 <div class="notes-subfilter"><button class="note-due-toggle" :class="{active:dueOnly}" :aria-pressed="dueOnly" @click="dueOnly=!dueOnly">{{dueOnly?'✓ ':''}}只看待复习</button><button v-if="visibleDue.length" class="link-button" @click="emit('review-due',visibleDue.map(n=>n.id))">连续复习</button></div>
 <div v-if="!visible.length" class="empty-state"><template v-if="state.notes.length">没有符合条件的记录。<button class="link-button" @click="reset">清空筛选</button></template><template v-else><AppIcon name="notes"/><h3>从一张题目截图开始</h3>上传题目或课堂笔记，小砚会整理正文并建议章节和知识点。<br>核对后保存，就能按分类找到它。</template></div>
 <div v-else class="folio-list"><article v-for="note in visible" :key="note.id" class="knowledge-card"><button v-if="note.attachments?.length" class="folio-photo" aria-label="打开含图记录" @click="emit('open',note)"><img loading="lazy" :src="note.attachments[0].data" alt="原图"></button><div class="knowledge-top"><span class="knowledge-type" :class="note.type">{{note.type==='mistake'?'错题':'笔记'}} · {{note.subject}}</span><span v-if="noteIsDue(note,today)" class="knowledge-due">待复习</span><span class="knowledge-date">{{note.updated}}</span></div><h3><button class="note-open" @click="emit('open',note)">{{note.title}}</button></h3><p v-if="note.chapter||note.knowledgePoint" class="folio-path"><button v-if="note.chapter" @click="select(notePath(note).slice(0,3))">{{note.chapter}}</button><span v-if="note.chapter&&note.knowledgePoint"> / </span><button v-if="note.knowledgePoint" @click="select(notePath(note))">{{note.knowledgePoint}}</button></p><p class="knowledge-preview">{{documentExcerpt(note.content)}}</p><p v-if="note.reason" class="knowledge-reason">提示：{{note.reason}}</p><div class="knowledge-tags"><span v-for="tag in tags(note)" :key="tag">{{tag}}</span></div><div class="knowledge-footer"><small v-if="note.type==='mistake'">{{note.nextReview?`下次复习：${note.nextReview}`:'建议尽快复习'}} · 已复习 {{note.reviewCount||0}} 次</small><small v-else>随时可以回顾</small><div><button class="link-button" @click="emit('edit',note)">编辑</button><button v-if="note.type==='mistake'" class="link-button" @click="emit('review',note)">开始复习</button><button class="link-button note-delete" @click="emit('delete',note)">删除</button></div></div></article></div>
 </section>
 <details v-if="weaknesses.length" class="notes-insights"><summary>薄弱知识点与复习安排</summary><section class="sf-panel prediction-panel"><div class="panel-heading"><div><h3>薄弱知识点与复习安排</h3><p>按掌握情况安排未来七天（含今天），每次最多 10 项。</p></div><button class="sf-button secondary" :disabled="!reviewTasks.length" @click="emit('review-plan',visible.map(n=>n.id))">预览 {{reviewTasks.length}} 项复习</button></div>
 <p v-for="task in reviewTasks" :key="task.noteId" class="setting-hint">{{task.due}} · {{task.title}} · {{task.minutes}} 分钟 · {{task.reason}}</p><div class="insight-list"><p v-for="item in weaknesses" :key="item.key"><strong>{{item.subject}} · {{item.topic}}</strong>　{{item.count}} 道错题，{{item.due}} 道到期<span v-if="item.again">，{{item.again}} 道仍需巩固</span>。<br /><span v-if="item.reasons.length">错误提示：{{item.reasons.join('；')}}。</span>该科近 14 天记录 {{item.recentMinutes}} 分钟。</p></div></section></details>
 </div></div>
</div>
</template>
