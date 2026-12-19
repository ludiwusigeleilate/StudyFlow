<script setup>
import {computed,ref,onMounted,onBeforeUnmount,nextTick} from 'vue';
import AppIcon from './AppIcon.vue';
import {AGENT_SKILLS} from '../lib/agent-skills.mjs';
defineProps({disabled:Boolean});
const emit=defineEmits(['choose','example','image','guide']);
const open=ref(false),root=ref(null),trigger=ref(null);
const groups=[
 {id:'plan',label:'任务与计划',skills:['task','plan','reschedule','check']},
 {id:'timetable',label:'课表',skills:['timetable']},
 {id:'notes',label:'错题与笔记',skills:['organize-notes']},
 {id:'review',label:'学习复盘',skills:['review']},
];
const group=ref(groups[0]);
const skills=computed(()=>group.value.skills.map(id=>AGENT_SKILLS.find(skill=>skill.id===id)));
function choose(event,value){open.value=false;trigger.value?.focus();emit(event,value);}
function outside(event){if(!root.value?.contains(event.target))open.value=false;}
function keydown(event){if(event.key==='Escape'){event.preventDefault();event.stopPropagation();open.value=false;trigger.value?.focus();}if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();if(!open.value){toggle();return;}const nodes=[...root.value.querySelectorAll('.skill-menu-panel button')];const index=nodes.indexOf(document.activeElement);nodes[(index+(event.key==='ArrowDown'?1:-1)+nodes.length)%nodes.length]?.focus();}}
async function toggle(){open.value=!open.value;if(open.value){await nextTick();root.value.querySelector('.skill-menu-panel button')?.focus();}}
onMounted(()=>document.addEventListener('pointerdown',outside));onBeforeUnmount(()=>document.removeEventListener('pointerdown',outside));
</script>
<template><div ref="root" class="skill-menu" @keydown="keydown"><button ref="trigger" type="button" class="skill-menu-trigger" aria-label="添加附件或选择能力" :aria-expanded="open" aria-controls="agent-skill-menu" :disabled="disabled" @click="toggle"><AppIcon name="plus"/></button><section v-if="open" id="agent-skill-menu" class="skill-menu-panel" aria-label="智能体能力与附件"><header><strong>想让助手做什么？</strong><small>选一个能力，或直接输入你的需求</small></header><button type="button" class="skill-menu-action" @click="choose('image')"><AppIcon name="image"/><span>添加图片</span><small>图片</small></button><div class="skill-menu-groups" role="group" aria-label="能力分类"><button v-for="item in groups" :key="item.id" type="button" :aria-pressed="group.id===item.id" @click="group=item">{{item.label}}</button></div><div class="skill-menu-list"><article v-for="skill in skills" :key="skill.id"><button type="button" class="skill-menu-action" @click="choose('choose',skill)"><AppIcon :name="skill.icon"/><span><strong>{{skill.title}}</strong><small>{{skill.hint}}</small></span><code>/{{skill.command}}</code></button><button type="button" class="skill-example-button" :aria-label="`填入${skill.title}示例`" @click="choose('example',skill)">示例 ↗</button></article></div><footer><button type="button" @click="choose('guide')">使用手册</button></footer></section></div></template>
<style scoped>
.skill-menu{position:relative;flex-shrink:0}.skill-menu-trigger{height:40px;width:40px;display:grid;place-items:center;border-radius:12px;border:1px solid var(--line);color:var(--agent-accent);background:var(--agent-tint)}.skill-menu-trigger svg{width:20px;height:20px}.skill-menu-panel{position:absolute;bottom:calc(100% + 12px);left:-8px;width:355px;max-width:calc(100vw - 54px);max-height:min(590px,65dvh);overflow:auto;z-index:12;background:var(--surface);border:1px solid var(--line);border-radius:18px;box-shadow:0 16px 50px #0002;padding:14px}.skill-menu-panel header{padding:6px 8px 13px}.skill-menu-panel header strong{display:block;font-size:14px;font-weight:600}.skill-menu-panel header small{display:block;font-size:10px;color:var(--muted);margin-top:6px}.skill-menu-action{display:flex;align-items:center;gap:11px;width:100%;padding:11px 8px;text-align:left;background:transparent;border:0;border-radius:10px;color:var(--ink)}.skill-menu-action:hover,.skill-menu-action:focus-visible{background:var(--agent-tint)}.skill-menu-action>svg{width:18px;height:18px;color:var(--agent-accent);flex-shrink:0}.skill-menu-action>span{flex:1}.skill-menu-action strong{font-size:12px;font-weight:500;display:block}.skill-menu-action small{font-size:10px;color:var(--muted);display:block;margin-top:4px}.skill-menu-action code{font-family:inherit;font-size:10px;color:var(--agent-accent)}.skill-menu-list{border-top:1px solid var(--line);margin-top:4px}.skill-menu-list article{position:relative;border-bottom:1px solid var(--line);padding-bottom:5px}.skill-example-button{border:0;background:transparent;color:var(--agent-accent);font-size:10px;margin:0 0 5px 37px;padding:4px 0}.skill-menu-panel footer{display:flex;justify-content:space-between;gap:10px;padding:14px 4px 3px}.skill-menu-panel footer button{background:transparent;border:0;color:var(--muted);font-size:10px;min-height:30px}@media(max-width:760px){.skill-menu-trigger{width:44px;height:44px}.skill-menu-action{min-height:44px}.skill-example-button{min-height:32px}}
</style>
<style scoped>
.skill-menu-groups{display:flex;flex-shrink:0;gap:4px;margin:6px 0 2px}
.skill-menu-groups button{flex:1;min-width:0;padding:8px 3px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--muted);font-size:11px}
.skill-menu-groups button[aria-pressed=true]{background:var(--agent-tint);border-color:var(--line);color:var(--ink)}
.skill-menu-panel{display:flex;flex-direction:column;max-height:min(520px,52dvh);overflow:hidden}.skill-menu-panel header,.skill-menu-panel>.skill-menu-action,.skill-menu-panel footer{flex-shrink:0}.skill-menu-list{overflow:auto;min-height:0;flex:1}.skill-menu-panel footer{border-top:1px solid var(--line);background:var(--surface)}
</style>
