<script setup>
import {inject} from 'vue';
import {SUBJECTS_KEY,DEFAULT_SUBJECTS} from '../lib/subjects.mjs';
const subjects=inject(SUBJECTS_KEY,{value:DEFAULT_SUBJECTS});
import { reactive,watch } from 'vue';
const props=defineProps({note:{type:Object,default:null},error:{type:String,default:''}});
const emit=defineEmits(['close','save']);
const form=reactive({type:'mistake',subject:'408',title:'',content:'',reason:'',tags:'',knowledgePoint:''});
watch(()=>props.note,n=>Object.assign(form,{type:n?.type||'mistake',subject:n?.subject||subjects.value[0],title:n?.title||'',content:n?.content||'',reason:n?.reason||'',tags:n?.tags||'',knowledgePoint:n?.knowledgePoint||''}),{immediate:true});
</script>
<template>
 <div class="modal-overlay" @click.self="emit('close')"><section class="edit-dialog note-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="note-editor-title">
   <div class="dialog-title"><div><div class="eyebrow">YOUR KNOWLEDGE</div><h2 id="note-editor-title">{{ note?.id!=null ? '编辑学习记录' : '新建错题或笔记' }}</h2></div><button class="icon-button" @click="emit('close')" aria-label="关闭">×</button></div>
   <p class="muted-note">写下错误原因、复习提示与关键词，方便之后检索回顾。</p>
   <form class="task-form" @submit.prevent="emit('save',{...form,id:note?.id??null})">
     <div class="form-grid"><label class="field">记录类型<select v-model="form.type"><option value="mistake">错题</option><option value="note">知识笔记</option></select></label><label class="field">学习科目<select v-model="form.subject"><option v-for="subject in subjects" :key="subject">{{subject}}</option></select></label></div>
     <label class="field note-form-row">标题<input v-model="form.title" maxlength="80" required placeholder="例如：二叉树遍历顺序容易弄错" /></label>
     <label class="field note-form-row">正文<textarea v-model="form.content" rows="7" maxlength="50000" required placeholder="题目、错误分析、关键知识点与改正方法……"></textarea></label>
     <label class="field note-form-row">错误原因 / 复习提示<input v-model="form.reason" maxlength="1000" placeholder="例如：没有先检查链表为空的情况" /></label>
     <label class="field note-form-row">知识点<input v-model="form.knowledgePoint" maxlength="120" placeholder="例如：链表边界条件"></label>
     <label class="field note-form-row">标签（逗号分隔）<input v-model="form.tags" maxlength="500" placeholder="章节,知识点" /></label>
     <p v-if="error" role="alert" class="form-error">{{error}}</p>
     <div class="dialog-actions"><button type="button" class="sf-button secondary" @click="emit('close')">取消</button><button class="sf-button primary" type="submit">保存记录</button></div>
   </form>
 </section></div>
</template>
