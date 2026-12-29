<script setup>
import {taskRemainingMinutes} from '../lib/task-progress.mjs';
import {isTaskActive,taskStatus,taskBlocks,taskDayView} from '../lib/task-schedule.mjs';
import {subjectColor} from '../lib/subjects.mjs';
import {taskCategoryLabel} from '../lib/task-details.mjs';
import AppIcon from './AppIcon.vue';
import {localDay,shiftDay} from '../lib/planner.mjs';
import { computed, ref, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
const props=defineProps({ date:String, tasks: { type: Array, required: true }, showDate: { type: Boolean, default: false }, presentation:{type:String,default:'list'} });
const emit = defineEmits(['toggle', 'edit', 'delete', 'focus','batch','move','step','duplicate','navigate']);
const menu = ref(null),selecting=ref(false),selected=ref([]),moveDate=ref(localDay());
watch(()=>props.tasks,()=>{selected.value=selected.value.filter(id=>props.tasks.some(t=>t.id===id));});
const views=computed(()=>new Map(props.tasks.map(task=>[task.id,taskDayView(task,props.date)])));
function period(task){const start=views.value.get(task.id).start;return !start?{id:'flexible',label:'未定时 · 留一段从容的时间',page:'plan',link:'安排 →'}:start<'12:00'?{id:'morning',label:'上午 · 保留清醒的时间',page:'calendar',link:'日程 →'}:{id:'afternoon',label:'午后与晚间 · 稳稳地积累',page:'focus',link:'专注 →'};}
function batch(action){emit('batch',{ids:[...selected.value],action,date:moveDate.value});selected.value=[];selecting.value=false;}
const menuElement=ref(null);let menuOrigin=null;
function closeMenu(restore=false){const origin=menuOrigin;menu.value=null;menuOrigin=null;if(restore&&origin?.isConnected)origin.focus();}
async function openMenu(event,task){
 event.preventDefault();menuOrigin=event.currentTarget;
 const rect=menuOrigin.getBoundingClientRect();
 menu.value={task,x:event.clientX??rect.left+24,y:event.clientY??rect.top+24};
 await nextTick();if(!menu.value||!menuElement.value)return;
 const box=menuElement.value.getBoundingClientRect();
 menu.value={...menu.value,x:Math.max(8,Math.min(menu.value.x,window.innerWidth-box.width-8)),y:Math.max(8,Math.min(menu.value.y,window.innerHeight-box.height-8))};
 menuElement.value.querySelector('button')?.focus();
}
function act(action){const task=menu.value.task;closeMenu(true);emit(action,['focus','toggle'].includes(action)?task.id:task);}
function move(date){const id=menu.value.task.id;closeMenu(true);emit('move',{ids:[id],date});}
function menuKeys(event){
 const buttons=[...menuElement.value.querySelectorAll('button')],index=buttons.indexOf(document.activeElement);
 if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
  event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;buttons[next]?.focus();
 }else if(event.key==='Escape'||event.key==='Tab'){event.preventDefault();event.stopPropagation();closeMenu(true);}
}
const vCheckMotion={
 updated(el,{value,oldValue}){
  if(value!==oldValue)el.classList.toggle('just-checked',!!value);
 }
};
function dismiss(event){if(!event.target.closest('.task-context-menu'))closeMenu();}
function escape(event){if(menu.value&&event.key==='Escape')closeMenu(true);}
onMounted(()=>{document.addEventListener('pointerdown',dismiss);document.addEventListener('keydown',escape);});
onBeforeUnmount(()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('keydown',escape);});
</script>

<template>
  <div v-if="!tasks.length" class="empty-state">还没有任务。点右上角的「新建任务」开始安排吧。</div>
  <div v-else class="task-rows"><div class="task-selection-bar"><button class="link-button" @click="selecting=!selecting;selected=[]">{{selecting?'取消选择':'批量操作'}}</button><template v-if="selecting"><label><input type="checkbox" :checked="selected.length===tasks.length" @change="selected=$event.target.checked?tasks.map(t=>t.id):[]">全选</label><span>已选 {{selected.length}} 项</span><input v-model="moveDate" type="date" aria-label="批量改期日期"><button class="tiny-action" :disabled="!selected.length||!moveDate" @click="batch('move')">改期</button><button class="tiny-action" :disabled="!selected.length" @click="batch('done')">标记完成</button><button class="tiny-action danger-hover" :disabled="!selected.length" @click="batch('delete')">删除</button></template></div>
    <template v-for="(task,index) in tasks" :key="task.id"><header v-if="presentation==='journal'&&!showDate&&(index===0||period(task).id!==period(tasks[index-1]).id)" class="journal-period"><span>{{period(task).label}}</span><button class="link-button" @click="emit('navigate',period(task).page)">{{period(task).link}}</button></header><article class="sf-task-row" :class="{'journal-task':presentation==='journal','story-task':presentation==='story'}" tabindex="0" @contextmenu="openMenu($event,task)" @keydown.shift.f10="openMenu($event,task)">
      <span v-if="presentation==='journal'" class="task-time">{{views.get(task.id).start||'待定'}}</span>
      <input v-if="selecting" v-model="selected" type="checkbox" :value="task.id" :aria-label="`选择 ${task.title}`">
      <button v-check-motion="task.done" class="task-checkbox" :class="{ checked: task.done }" :aria-label="task.done ? '取消完成' : '标记完成'" @click="emit('toggle',task.id)" :aria-pressed="task.done"><svg viewBox="0 0 20 20" aria-hidden="true"><path pathLength="1" d="M4 10.5 8.25 14.5 16.5 5.5"/></svg></button>
      <span v-if="presentation!=='list'" class="task-subject-icon" :data-subject="task.subject"><AppIcon :name="/数学/.test(task.subject)?'math':/英语/.test(task.subject)?'language':/408|计算机/.test(task.subject)?'code':'notes'"/></span>
      <div class="task-detail"><button class="task-name task-title-button" :class="{ completed: task.done }" :aria-label="task.title" @click="emit('edit',task)"><span v-if="presentation!=='list'&&task.subject&&!task.title.startsWith(task.subject)" class="task-title-subject">{{task.subject}} · </span><span class="task-title-text">{{ task.title }}</span></button><div class="task-subline"><span><i class="subject-indicator" :style="{ background: subjectColor(task.subject) || '#999' }"></i>{{ task.subject||taskCategoryLabel(task) }}</span><span>{{ views.get(task.id).minutes }} 分钟</span><span v-if="!task.done&&(task.remainingMinutes!==undefined||task.actual>0)">{{task.scheduleBlocks?.length?'总':''}}剩余 {{taskRemainingMinutes(task)}} 分钟</span><span v-if="views.get(task.id).slots && !showDate" class="task-slot">{{ views.get(task.id).slots }}</span><span v-else-if="showDate">{{ task.due }}{{ task.start ? ' · '+task.start : '' }}</span><span v-if="taskStatus(task)==='paused'||taskStatus(task)==='skipped'">{{taskStatus(task)==='paused'?'已暂停':'已跳过'}} · 编辑可恢复</span><span v-if="task.scheduleBlocks?.length">{{task.scheduleBlocks.length}} 个学习时段</span><span v-if="task.checklist?.length">步骤 {{task.checklist.filter(s=>s.done).length}}/{{task.checklist.length}}</span><span v-if="task.priority === '高'" class="priority-chip">优先</span><span v-if="presentation!=='list'&&task.description" class="task-inline-description">{{task.description}}</span></div><details v-if="task.scheduleBlocks?.length"><summary>查看分段安排</summary><p v-for="block in taskBlocks(task)" :key="block.id" class="setting-hint">{{block.date}} · {{block.start}}—{{block.end}}</p></details><p v-if="presentation==='list'&&task.description" class="task-description">{{task.description}}</p><details v-if="task.checklist?.length" class="task-step-details"><summary>查看步骤</summary><label v-for="step in task.checklist" :key="step.id" class="task-step"><input type="checkbox" :checked="step.done" :aria-label="`完成 ${task.title} 的步骤 ${step.title}`" @change="emit('step',{taskId:task.id,stepId:step.id})"><span :class="{completed:step.done}">{{step.title}}</span></label></details></div>
      <div class="task-row-actions"><button class="mobile-task-menu" :aria-label="`更多操作 ${task.title}`" @click="openMenu($event,task)">⋯</button><button type="button" class="tiny-action" title="编辑" :aria-label="`编辑 ${task.title}`" @click="emit('edit', task)">编辑</button><button v-if="isTaskActive(task)" type="button" class="tiny-play" title="专注学习" :aria-label="`专注学习 ${task.title}`" @click="emit('focus', task.id)"><AppIcon name="play"/></button></div>
    </article></template>
  </div>
  <Teleport to="body"><div v-if="menu" ref="menuElement" class="task-context-menu" role="menu" aria-label="任务操作" @keydown="menuKeys" :style="{left:`${menu.x}px`,top:`${menu.y}px`}"><button role="menuitem" @click="act('edit')">编辑任务</button><button role="menuitem" @click="act('toggle')">{{menu.task.done?'标记未完成':'标记完成'}}</button><button v-if="isTaskActive(menu.task)" role="menuitem" @click="act('focus')">开始专注</button><button v-if="isTaskActive(menu.task)" role="menuitem" @click="move(localDay())">移至今天</button><button v-if="isTaskActive(menu.task)" role="menuitem" @click="move(shiftDay(localDay(),1))">移至明天</button><button v-if="presentation!=='list'" role="menuitem" @click="selecting=true;selected=[];closeMenu(true)">批量操作</button><button role="menuitem" @click="act('duplicate')">复制为新任务</button><button role="menuitem" @click="act('delete')">删除任务</button></div></Teleport>
</template>
