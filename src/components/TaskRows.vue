<script setup>
import {subjectColor} from '../lib/subjects.mjs';
import AppIcon from './AppIcon.vue';
import {localDay,shiftDay} from '../lib/planner.mjs';
import { ref, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
const props=defineProps({ tasks: { type: Array, required: true }, showDate: { type: Boolean, default: false } });
const emit = defineEmits(['toggle', 'edit', 'delete', 'focus','batch','move','step','duplicate']);
const menu = ref(null),selecting=ref(false),selected=ref([]),moveDate=ref(localDay());
watch(()=>props.tasks,()=>{selected.value=selected.value.filter(id=>props.tasks.some(t=>t.id===id));});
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
function dismiss(event){if(!event.target.closest('.task-context-menu'))closeMenu();}
function escape(event){if(menu.value&&event.key==='Escape')closeMenu(true);}
onMounted(()=>{document.addEventListener('pointerdown',dismiss);document.addEventListener('keydown',escape);});
onBeforeUnmount(()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('keydown',escape);});
</script>

<template>
  <div v-if="!tasks.length" class="empty-state">还没有任务。点右上角的「新建任务」开始安排吧。</div>
  <div v-else class="task-rows"><div class="task-selection-bar"><button class="link-button" @click="selecting=!selecting;selected=[]">{{selecting?'取消选择':'批量操作'}}</button><template v-if="selecting"><label><input type="checkbox" :checked="selected.length===tasks.length" @change="selected=$event.target.checked?tasks.map(t=>t.id):[]">全选</label><span>已选 {{selected.length}} 项</span><input v-model="moveDate" type="date" aria-label="批量改期日期"><button class="tiny-action" :disabled="!selected.length||!moveDate" @click="batch('move')">改期</button><button class="tiny-action" :disabled="!selected.length" @click="batch('done')">标记完成</button><button class="tiny-action danger-hover" :disabled="!selected.length" @click="batch('delete')">删除</button></template></div>
    <article v-for="task in tasks" :key="task.id" class="sf-task-row" tabindex="0" @contextmenu="openMenu($event,task)" @keydown.shift.f10="openMenu($event,task)">
      <input v-if="selecting" v-model="selected" type="checkbox" :value="task.id" :aria-label="`选择 ${task.title}`">
      <button class="task-checkbox" :class="{ checked: task.done }" :aria-label="task.done ? '取消完成' : '标记完成'" @click="emit('toggle', task.id)">{{ task.done ? '✓' : '' }}</button>
      <div class="task-detail"><button class="task-name task-title-button" :class="{ completed: task.done }" @click="emit('edit',task)">{{ task.title }}</button><div class="task-subline"><span><i class="subject-indicator" :style="{ background: subjectColor(task.subject) || '#999' }"></i>{{ task.subject }}</span><span>{{ task.minutes }} 分钟</span><span v-if="task.start && task.end">{{ task.start }}—{{ task.end }}</span><span v-else-if="showDate">{{ task.due }}</span><span v-if="task.checklist?.length">步骤 {{task.checklist.filter(s=>s.done).length}}/{{task.checklist.length}}</span><span v-if="task.priority === '高'" class="priority-chip">优先</span></div><p v-if="task.description" class="task-description">{{task.description}}</p><details v-if="task.checklist?.length" class="task-step-details"><summary>查看步骤</summary><label v-for="step in task.checklist" :key="step.id" class="task-step"><input type="checkbox" :checked="step.done" :aria-label="`完成 ${task.title} 的步骤 ${step.title}`" @change="emit('step',{taskId:task.id,stepId:step.id})"><span :class="{completed:step.done}">{{step.title}}</span></label></details></div>
      <div class="task-row-actions"><button class="mobile-task-menu" :aria-label="`更多操作 ${task.title}`" @click="openMenu($event,task)">⋯</button><button type="button" class="tiny-action" title="编辑" :aria-label="`编辑 ${task.title}`" @click="emit('edit', task)">编辑</button><button v-if="!task.done" type="button" class="tiny-play" title="专注学习" :aria-label="`专注学习 ${task.title}`" @click="emit('focus', task.id)"><AppIcon name="play"/></button></div>
    </article>
  </div>
  <Teleport to="body"><div v-if="menu" ref="menuElement" class="task-context-menu" role="menu" aria-label="任务操作" @keydown="menuKeys" :style="{left:`${menu.x}px`,top:`${menu.y}px`}"><button role="menuitem" @click="act('edit')">编辑任务</button><button role="menuitem" @click="act('toggle')">{{menu.task.done?'标记未完成':'标记完成'}}</button><button v-if="!menu.task.done" role="menuitem" @click="act('focus')">开始专注</button><button v-if="!menu.task.done" role="menuitem" @click="move(localDay())">移至今天</button><button v-if="!menu.task.done" role="menuitem" @click="move(shiftDay(localDay(),1))">移至明天</button><button role="menuitem" @click="act('duplicate')">复制为新任务</button><button role="menuitem" @click="act('delete')">删除任务</button></div></Teleport>
</template>
