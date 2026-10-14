<script setup>
import {ref,onMounted,onBeforeUnmount} from 'vue';
defineProps({note:{type:Object,required:true}});
const emit=defineEmits(['close','edit','review']);
const closeButton=ref(null),origin=document.activeElement;
onMounted(()=>closeButton.value?.focus());
onBeforeUnmount(()=>{if(origin?.isConnected)origin.focus();});
</script>
<template><div class="modal-overlay" @click.self="emit('close')"><section class="edit-dialog note-reader" role="dialog" aria-modal="true" aria-labelledby="note-reader-title"><div class="dialog-title"><h2 id="note-reader-title">{{note.title}}</h2><button ref="closeButton" class="icon-button" aria-label="关闭记录" @click="emit('close')">×</button></div><p class="subtle">{{note.subject}} · {{note.type==='mistake'?'错题':'笔记'}} · {{note.updated}}</p><p v-if="note.knowledgePoint" class="reader-topic">{{note.knowledgePoint}}</p><div class="reader-content">{{note.content}}</div><template v-if="note.reason"><h3>错误原因</h3><p class="reader-content reader-reason">{{note.reason}}</p></template><p v-if="note.tags" class="subtle">{{note.tags.split(',').map(t=>'#'+t).join('　')}}</p><div class="dialog-actions"><button class="sf-button secondary" @click="emit('edit',note)">编辑记录</button><button v-if="note.type==='mistake'" class="sf-button primary" @click="emit('review',note)">开始复习</button></div></section></div></template>
