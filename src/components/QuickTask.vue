<script setup>
import {ref} from 'vue';
import {SUBJECTS} from '../lib/planner.mjs';
const props=defineProps({date:{type:String,required:true}});
const emit=defineEmits(['add']);
const title=ref(''),subject=ref('408'),minutes=ref(30),composing=ref(false);
function add(){if(composing.value||!title.value.trim())return;emit('add',{title:title.value.trim(),subject:subject.value,minutes:minutes.value,due:props.date,priority:'中',start:'',end:''});title.value='';}
</script>
<template><form class="quick-task" @submit.prevent="add"><input v-model="title" aria-label="快速添加任务" placeholder="添加任务，按 Enter 保存" maxlength="60" required @compositionstart="composing=true" @compositionend="composing=false" @keydown.enter="($event.isComposing||composing||$event.keyCode===229)&&$event.preventDefault()"><select v-model="subject" aria-label="快速任务科目"><option v-for="s in SUBJECTS" :key="s">{{s}}</option></select><select v-model.number="minutes" aria-label="快速任务预计时长"><option v-for="m in [15,30,45,60,90,120]" :key="m" :value="m">{{m}} 分钟</option></select><button class="sf-button secondary" :disabled="!title.trim()" type="submit">添加</button></form></template>
