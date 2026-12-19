<script setup>
import {inject} from 'vue';
import {SUBJECTS_KEY,DEFAULT_SUBJECTS} from '../lib/subjects.mjs';
const subjects=inject(SUBJECTS_KEY,{value:DEFAULT_SUBJECTS});
import {ref} from 'vue';
const props=defineProps({date:{type:String,required:true}});
const emit=defineEmits(['add']);
const title=ref(''),subject=ref(''),minutes=ref(30),composing=ref(false),repeat=ref('none'),count=ref(7),error=ref('');
function add(){
 if(composing.value||!title.value.trim())return;error.value='';
 if(!Number.isInteger(Number(minutes.value))||Number(minutes.value)<5||Number(minutes.value)>600){error.value='预计时长需为 5–600 分钟。';return;}
 if(repeat.value!=='none'&&(!Number.isInteger(Number(count.value))||Number(count.value)<2||Number(count.value)>365)){error.value='重复次数需为 2–365 次。';return;}
 emit('add',{fields:{title:title.value.trim(),subject:subject.value,minutes:Number(minutes.value),due:props.date,priority:'中',start:'',end:''},repeat:repeat.value,count:repeat.value==='none'?1:Number(count.value)},message=>{error.value=message||'';if(!message)title.value='';});
}
</script>
<template><div class="quick-entry"><form class="quick-task" @submit.prevent="add"><input v-model="title" aria-label="快速添加任务" placeholder="记下今天要做的一件事" maxlength="60" required @compositionstart="composing=true" @compositionend="composing=false" @keydown.enter="($event.isComposing||composing||$event.keyCode===229)&&$event.preventDefault()"><button class="sf-button secondary" :disabled="!title.trim()" type="submit">添加任务</button></form>
<details class="quick-task-options"><summary>可选设置</summary><div class="quick-task-option-grid"><label class="field">科目（可不选）<select v-model="subject" aria-label="任务科目"><option value="">不指定科目</option><option v-for="s in subjects" :key="s">{{s}}</option></select></label><label class="field">预计时长（分钟）<input v-model.number="minutes" aria-label="预计时长（分钟）" type="number" min="5" max="600" step="5" required></label><label class="field">重复方式<select v-model="repeat" aria-label="重复方式"><option value="none">不重复</option><option value="daily">每天</option><option value="weekdays">每个工作日</option><option value="weekly">每周</option></select></label><label v-if="repeat!=='none'" class="field">重复次数（含首日，最多365次）<input v-model.number="count" type="number" min="2" max="365" required></label></div><div class="quick-duration-presets" aria-label="常用时长"><span>常用</span><button v-for="value in [25,45,60,90,120]" :key="value" type="button" :aria-pressed="minutes===value" @click="minutes=value">{{value===120?'2小时':`${value}分`}}</button></div><small>{{date}} · 时长可填 5–600 分钟，快捷选择仅作参考</small></details><p v-if="error" role="alert" class="form-error">{{error}}</p></div></template>
