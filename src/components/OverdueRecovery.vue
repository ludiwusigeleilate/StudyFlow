<script setup>
import {computed,onBeforeUnmount,ref,watch} from 'vue';
import {useToday} from '../lib/day-clock.mjs';
import {taskTimingState} from '../lib/task-schedule.mjs';
import {isTaskProtected} from '../lib/schedule-capacity.mjs';
import {suggestOverdueRecovery} from '../lib/overdue-recovery.mjs';
const props=defineProps({state:{type:Object,required:true},workspaceKey:Number,canUndo:Boolean});
const emit=defineEmits(['apply','undo','buffer']);
let alive=true;onBeforeUnmount(()=>{alive=false;});
const today=useToday(),mode=ref('reschedule'),date=ref(today.value),sessionMinutes=ref(30),selected=ref([]),proposal=ref(null),error=ref(''),message=ref(''),busy=ref(false);
const candidates=computed(()=>props.state.tasks.filter(t=>taskTimingState(t,today.value)==='overdue'&&!t.scheduleBlocks?.length&&!isTaskProtected(props.state,t)));
const buffer=ref(props.state.settings?.planningBufferPercent||0);
watch(()=>props.state.settings?.planningBufferPercent,value=>{buffer.value=value||0;});
watch(()=>[mode.value,date.value,sessionMinutes.value,selected.value.join(','),props.workspaceKey],()=>{proposal.value=null;error.value='';});
function preview(){
  try{error.value='';message.value='';proposal.value=suggestOverdueRecovery(props.state,{ids:[...selected.value],mode:mode.value,date:date.value,sessionMinutes:Number(sessionMinutes.value)});}
  catch(e){proposal.value=null;error.value=e.message;}
}
async function apply(){
  if(busy.value||!proposal.value)return;
  busy.value=true;error.value='';
  const scope=props.workspaceKey;
  await new Promise(resolve=>emit('apply',{proposal:proposal.value,scope,isCurrent:()=>alive&&scope===props.workspaceKey,done:result=>{
    if(scope===props.workspaceKey){if(result.error)error.value=result.error;else{message.value=result.message;proposal.value=null;selected.value=[];}}
    busy.value=false;resolve();
  }}));
}
</script>
<template>
  <section class="sf-panel overdue-recovery" aria-labelledby="overdue-title">
    <div class="panel-heading"><div><h3 id="overdue-title">逾期任务调整</h3><p>选出需要处理的任务，先预览再保存</p></div></div>
    <fieldset :disabled="busy">
      <label class="native-field">每日时间缓冲<select v-model.number="buffer" aria-label="每日时间缓冲" @change="emit('buffer',Number(buffer))"><option :value="0">不预留</option><option :value="10">预留 10%</option><option :value="20">预留 20%</option><option :value="30">预留 30%</option><option :value="40">预留 40%</option></select></label>
      <p class="setting-hint">缓冲会保存并用于普通排期、AI 规划和任务重排，给临时事项留出空间。</p>
      <p v-if="!candidates.length" class="empty-state">没有尚未开始的逾期灵活任务。</p>
      <div v-else class="recovery-candidates"><label v-for="task in candidates" :key="task.id" class="native-check"><input v-model="selected" type="checkbox" :value="task.id" :aria-label="`调整逾期任务 ${task.title}`"><span>{{task.title}} · {{task.minutes}} 分钟 · {{task.due}}</span></label></div>
      <div class="recovery-options"><label class="native-field">调整方式<select v-model="mode" aria-label="调整方式"><option value="reschedule">顺延到可用时段</option><option value="shrink">缩小本次学习量，保留剩余任务</option><option value="defer">暂缓到指定日期</option></select></label><label class="native-field">{{mode==='defer'?'暂缓到':'从这天开始安排'}}<input v-model="date" aria-label="逾期调整日期" type="date" :min="today"></label><label v-if="mode==='shrink'" class="native-field">本次学习时长（分钟）<input v-model.number="sessionMinutes" type="number" min="5" max="600" step="5"></label></div>
      <p class="setting-hint">顺延和缩小会在所选日期起七天内寻找空位。已开始、固定时段和已完成任务保持原样。暂缓保留为灵活任务，不占用固定时段。</p>
      <button type="button" class="sf-button secondary" :disabled="!selected.length" @click="preview">预览逾期调整</button>
      <div v-if="proposal" class="schedule-preview" role="region" aria-label="逾期调整预览">
        <h4>调整预览 · 尚未保存</h4><div v-for="change in proposal.changes" :key="change.id" class="recovery-change"><strong>{{change.after.title}}</strong><span>{{change.before.due}} → {{change.after.due}} {{change.after.start}}<template v-if="change.after.end">–{{change.after.end}}</template> · {{change.after.minutes}} 分钟</span><span v-for="remaining in proposal.added.filter(t=>change.addedIds.includes(t.id))" :key="remaining.id">剩余 {{remaining.minutes}} 分钟保留在 {{remaining.due}} {{remaining.start}}–{{remaining.end}}</span></div>
        <p v-for="item in proposal.skipped" :key="item.id" class="warning-note">{{item.title}}：{{item.reason}}</p>
        <div class="dialog-actions"><button type="button" class="sf-button secondary" @click="proposal=null">取消调整预览</button><button type="button" class="sf-button primary" :disabled="!proposal.changes.length" @click="apply">确认逾期调整</button></div>
      </div>
      <p v-if="error" class="form-error" role="alert">{{error}}</p><p v-if="message" class="good-status" role="status">{{message}}</p>
      <button v-if="canUndo" type="button" class="link-button" @click="emit('undo')">撤销上次逾期调整</button>
    </fieldset>
  </section>
</template>
<style scoped>
fieldset{border:0;padding:0;margin:0;min-width:0}.recovery-candidates{max-height:240px;overflow:auto;margin:16px 0}.recovery-candidates label{display:flex;align-items:flex-start;gap:10px;overflow-wrap:anywhere}.recovery-options{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));margin:16px 0}.recovery-options input,.recovery-options select{width:100%;min-width:0;max-width:100%;box-sizing:border-box}.recovery-change{display:grid;gap:6px;padding:12px 0;border-bottom:1px solid var(--line);font-size:13px;overflow-wrap:anywhere}.recovery-change span{color:var(--muted)}.dialog-actions{flex-wrap:wrap}input[type=checkbox]{min-width:18px;min-height:18px}@media(max-width:640px){.recovery-options{grid-template-columns:1fr}.native-field input,.native-field select{font-size:16px}}
</style>
