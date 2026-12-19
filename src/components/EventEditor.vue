<script setup>
import {reactive,watch} from 'vue';
const props=defineProps({event:{type:Object,default:null},date:{type:String,required:true},error:{type:String,default:''}});
const emit=defineEmits(['close','save']);
const form=reactive({title:'',date:'',time:'',minutesBefore:10,sound:true,done:false});
watch(()=>[props.event,props.date],()=>Object.assign(form,{title:props.event?.title||'',date:props.event?.date||props.date,time:props.event?.time||'09:00',minutesBefore:props.event?.minutesBefore??10,sound:props.event?.sound!==false,done:props.event?.done===true}),{immediate:true});
function save(){emit('save',{...form,title:form.title.trim(),id:props.event?.id||crypto.randomUUID()});}
</script>
<template>
 <div class="modal-overlay" @click.self="emit('close')"><section class="edit-dialog" role="dialog" aria-modal="true" aria-labelledby="event-heading">
  <div class="dialog-title"><div><div class="eyebrow">CALENDAR EVENT</div><h2 id="event-heading">{{event?'编辑日历事件':'添加日历事件'}}</h2></div><button class="icon-button" type="button" aria-label="关闭" @click="emit('close')">×</button></div>
  <p class="muted-note">记录生活待办和日常事务；事件不会计入学习任务或专注统计。</p>
  <form class="task-form" @submit.prevent="save">
   <label class="field full">事件名称<input v-model.trim="form.title" maxlength="120" required autofocus placeholder="例如：交材料、看牙、缴费" /></label>
   <div class="form-grid"><label class="field">日期<input v-model="form.date" type="date" required /></label><label class="field">时间<input v-model="form.time" type="time" required /></label>
    <label class="field">提醒时间<select v-model.number="form.minutesBefore"><option :value="0">准时提醒</option><option :value="5">提前 5 分钟</option><option :value="10">提前 10 分钟</option><option :value="15">提前 15 分钟</option><option :value="30">提前 30 分钟</option><option :value="60">提前 1 小时</option><option :value="120">提前 2 小时</option></select></label>
   </div>
   <label class="native-check"><input v-model="form.sound" type="checkbox">提醒时播放提示音</label><p class="setting-hint">手机端请允许 StudyFlow 发送通知，提醒才能按时送达。</p>
   <label v-if="event" class="native-check"><input v-model="form.done" type="checkbox">标记为已完成</label>
   <p v-if="error" class="form-error" role="alert">{{error}}</p>
   <footer class="dialog-actions"><button type="button" class="sf-button secondary" @click="emit('close')">取消</button><button type="submit" class="sf-button primary">保存事件</button></footer>
  </form>
 </section></div>
</template>
