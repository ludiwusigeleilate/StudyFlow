<script setup>
import {inject} from 'vue';
import {SUBJECTS_KEY,DEFAULT_SUBJECTS} from '../lib/subjects.mjs';
const subjects=inject(SUBJECTS_KEY,{value:DEFAULT_SUBJECTS});
import {computed,ref} from 'vue';
const props=defineProps({date:{type:String,required:true}});
const emit=defineEmits(['add','add-many']);
const mobile=window.studyflowDesktop?.platform==='mobile';
const title=ref(''),subject=ref(subjects.value[0]),minutes=ref(30),composing=ref(false);
const batchText=ref(''),error=ref('');
const lines=computed(()=>batchText.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean));
function fields(name){return {title:name,subject:subject.value,minutes:minutes.value,due:props.date,priority:'中',start:'',end:''};}
function add(){if(composing.value||!title.value.trim())return;error.value='';emit('add',fields(title.value.trim()),message=>{error.value=message||'';if(!message)title.value='';});}
function addMany(){if(!lines.value.length)return;error.value='';emit('add-many',lines.value.map(fields),message=>{error.value=message||'';if(!message)batchText.value='';});}
</script>
<template><div class="quick-entry"><form class="quick-task" @submit.prevent="add"><input v-model="title" aria-label="快速添加任务" :placeholder="mobile?'添加今天要学的内容':'添加任务，按 Enter 保存'" maxlength="60" required @compositionstart="composing=true" @compositionend="composing=false" @keydown.enter="($event.isComposing||composing||$event.keyCode===229)&&$event.preventDefault()"><select v-model="subject" aria-label="快速任务科目"><option v-for="s in subjects" :key="s">{{s}}</option></select><select v-model.number="minutes" aria-label="快速任务预计时长"><option v-for="m in [15,30,45,60,90,120]" :key="m" :value="m">{{m}} 分钟</option></select><button class="sf-button secondary" :disabled="!title.trim()" type="submit">添加</button></form>
<details class="batch-entry"><summary>多行添加</summary><form @submit.prevent="addMany"><textarea v-model="batchText" rows="4" maxlength="10000" aria-label="批量任务名称" placeholder="粘贴任务清单，每行一项；沿用上方科目与时长。"></textarea><div class="batch-entry-actions"><span>{{lines.length}} 项 · {{date}} · {{subject}} · 每项 {{minutes}} 分钟</span><button class="sf-button secondary" :disabled="!lines.length" type="submit">添加 {{lines.length}} 项</button></div></form></details><p v-if="error" role="alert" class="form-error">{{error}}</p></div></template>
