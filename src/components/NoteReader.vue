<script setup>
import {ref,onMounted,onBeforeUnmount} from 'vue';
import StudyDocument from './StudyDocument.vue';
import NoteImages from './NoteImages.vue';
import {practiceRequest,parsePractice} from '../lib/notes.mjs';
const practice=ref(null),busy=ref(false),error=ref(''),shown=ref(false),attempt=ref('');
async function generate(){
 if(busy.value)return;
 busy.value=true;error.value='';
 try{
  const api=window.studyflowDesktop;
  const status=await api?.aiStatus?.();
  const provider=['deepseek','qwen','openai','custom'].find(id=>status?.providers?.[id]?.configured);
  if(!provider)throw Error('请先在设置中连接模型。');
  const result=await api.askAI({provider,purpose:'note_practice',answerTemplate:'auto',question:practiceRequest(props.note),images:(props.note.attachments||[]).slice(0,2).map(a=>a.data)});
  if(!result?.ok)throw Error(result?.error||'生成失败，请重试。');
  practice.value=parsePractice(result.answer);attempt.value='';shown.value=false;
 }catch(e){error.value=e.message;}finally{busy.value=false;}
}
const props=defineProps({note:{type:Object,required:true}});
const emit=defineEmits(['close','edit','review']);
const closeButton=ref(null),origin=document.activeElement;
onMounted(()=>closeButton.value?.focus());
onBeforeUnmount(()=>{if(origin?.isConnected)origin.focus();});
</script>
<template><div class="modal-overlay" @click.self="emit('close')"><section class="edit-dialog note-reader" role="dialog" aria-modal="true" aria-labelledby="note-reader-title"><div class="dialog-title"><h2 id="note-reader-title">{{note.title}}</h2><button ref="closeButton" class="icon-button" aria-label="关闭记录" @click="emit('close')">×</button></div><p class="subtle">{{note.subject}} · {{note.type==='mistake'?'错题':'笔记'}} · {{note.updated}}</p><p v-if="note.textbook||note.chapter||note.knowledgePoint" class="reader-topic">{{[note.textbook,note.chapter,note.knowledgePoint].filter(Boolean).join(' / ')}}</p><StudyDocument v-if="note.content?.trim()" class="reader-content note-paper" :content="note.content" /><NoteImages :attachments="note.attachments||[]" /><template v-if="note.reason"><h3 class="reader-reason-title">{{note.type==='mistake'?'错误原因与复习提示':'复习提示'}}</h3><p class="reader-content reader-reason">{{note.reason}}</p></template><div v-if="note.tags" class="reader-tags"><span v-for="tag in note.tags.split(',').filter(Boolean)" :key="tag">{{tag}}</span></div><details class="practice-sheet"><summary>举一反三</summary>
 <p class="setting-hint">生成时向已连接的模型发送本条记录的内容和前两张图。练习仅本次可见，解析请自行核对。</p>
 <button class="sf-button secondary" :disabled="busy" @click="generate">{{busy?'正在出题…':practice?'换一道题':'生成同类题'}}</button>
 <p role="alert" v-if="error">{{error}}</p>
 <template v-if="practice"><StudyDocument :content="practice.question"/>
 <textarea v-model="attempt" aria-label="我的解答" placeholder="先写下你的思路…" rows="3"/>
 <button class="link-button" @click="shown=!shown">{{shown?'收起解析':'查看解析'}}</button>
 <StudyDocument v-if="shown" :content="practice.solution"/></template>
 </details><div class="dialog-actions"><button class="sf-button secondary" @click="emit('edit',note)">编辑记录</button><button v-if="note.type==='mistake'" class="sf-button primary" @click="emit('review',note)">开始复习</button></div></section></div></template>

<style>
.note-reader .note-paper{margin:22px 0;padding:24px;border:1px solid var(--line);border-radius:10px;background:var(--surface)}.note-reader .dialog-title h2{font-size:24px;line-height:1.5;overflow-wrap:anywhere}.reader-reason-title{font-size:13px;color:var(--muted);margin:24px 0 8px}.reader-tags{display:flex;flex-wrap:wrap;gap:8px;margin:20px 0}.reader-tags span{font-size:12px;padding:5px 10px;background:var(--wash);color:var(--blue);border-radius:5px}.note-reader .reader-reason{font-size:14px;line-height:1.8}@media(max-width:640px){.note-reader .note-paper{padding:18px 14px}.note-reader .dialog-title h2{font-size:21px}}
</style>
