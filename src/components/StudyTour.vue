<script setup>
import {computed,nextTick,onBeforeUnmount,onMounted,ref,watch} from 'vue';
const props=defineProps({step:{type:Number,default:0},ready:{type:Boolean,default:true}});
const emit=defineEmits(['next','close','dismiss']);
const steps=[
 {title:'先从一项小任务开始',text:'我会带你在真正的页面里操作。示例任务会保存到你的计划中，你可以随时修改或删除。',selector:null},
 {title:'点这里创建任务',text:'进入任务安排后，点击“新建任务”。箭头会继续指向需要填写的位置。',selector:'[data-tour="create-task"]',page:'plan'},
 {title:'写下任务名称',text:'例如“高数第三章复习”。再选科目、日期和时长，点下一步继续。',selector:'.edit-dialog .field.full input',page:'plan',requiresTitle:true},
 {title:'保存这项任务',text:'检查名称后点击“创建任务”。保存后它会出现在你的真实计划里。',selector:'.edit-dialog button[type="submit"]',page:'plan'},
 {title:'从这里调用学习能力',text:'点左下角“＋”查看能力和示例。连接模型后，可以输入 /整理 来整理错题和笔记。',selector:'.skill-menu-trigger',page:'home'},
 {title:'你已经完成第一次操作',text:'任务已创建。之后可以在设置中重看互动指引，或打开完整说明书查找每项功能。',selector:null},
];
const card=ref(null),target=ref(null),rect=ref(null),position=ref(null),arrow=ref(''),titleReady=ref(false);
let observer=null,timer=null;
const current=computed(()=>steps[props.step]||steps.at(-1));
function clearTarget(){target.value?.classList.remove('study-tour-target');target.value=null;rect.value=null;position.value=null;arrow.value='';}
function measure(){
 if(!target.value||!card.value)return;
 const r=target.value.getBoundingClientRect(),{width,height}=card.value.getBoundingClientRect();
 rect.value={left:r.left,top:r.top,width:r.width,height:r.height};
 const left=Math.max(16,Math.min(innerWidth-width-16,r.left+r.width/2-width/2));
 const below=innerHeight-r.bottom>=height+36||innerHeight-r.bottom>r.top;
 const top=below?r.bottom+20:r.top-height-20;
 arrow.value=below?'up':'down';
 position.value={left:left+'px',top:Math.max(12,Math.min(top,innerHeight-height-12))+'px'};
}
function locate(){clearTarget();if(!current.value.selector)return;const find=()=>document.querySelector(current.value.selector);target.value=find();if(!target.value){timer=setTimeout(locate,120);return;}target.value.classList.add('study-tour-target');target.value.scrollIntoView({block:'center',inline:'nearest',behavior:'smooth'});measure();observer=new ResizeObserver(measure);observer.observe(target.value);observer.observe(card.value);window.addEventListener('resize',measure);window.addEventListener('scroll',measure,true);handleInput();}
watch(()=>props.step,async()=>{clearTimeout(timer);clearTarget();observer?.disconnect();window.removeEventListener('resize',measure);window.removeEventListener('scroll',measure,true);await nextTick();locate();},{immediate:true});
function handleInput(){titleReady.value=!!target.value?.value?.trim();}
function advance(){if(current.value.requiresTitle&&!target.value?.value?.trim()||!props.ready)return;emit('next');}
function targetClick(event){if(!current.value.selector)return;const hit=event.target?.closest?.(current.value.selector);if(hit&&props.step===4)emit('next');}
onMounted(()=>{document.addEventListener('input',handleInput,true);document.addEventListener('click',targetClick,true);});
onBeforeUnmount(()=>{clearTimeout(timer);clearTarget();observer?.disconnect();window.removeEventListener('resize',measure);window.removeEventListener('scroll',measure,true);document.removeEventListener('input',handleInput,true);document.removeEventListener('click',targetClick,true);});
</script>
<template><Teleport to="body"><div class="study-tour" role="presentation"><div v-if="rect" class="study-tour-spotlight" :style="{left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px'}" aria-hidden="true"><span>↓</span></div><section ref="card" class="study-tour-card" role="dialog" aria-modal="false" aria-label="互动使用指引" :class="arrow" :style="position"><div class="study-tour-count">互动指引 · {{Math.min(step+1,steps.length)}} / {{steps.length}}</div><h2>{{current.title}}</h2><p>{{current.text}}</p><footer><button class="link-button" @click="emit('close')">稍后继续</button><button class="link-button" @click="emit('dismiss')">不再提示</button><button v-if="ready" class="sf-button primary" :disabled="current.requiresTitle&&!titleReady" @click="advance">{{step===steps.length-1?'完成指引':'下一步'}}</button></footer></section></div></Teleport></template>
<style>
.study-tour{position:fixed;inset:0;z-index:2400;pointer-events:none}.study-tour-spotlight{position:fixed;border:2px solid #e6a34c;border-radius:14px;box-shadow:0 0 0 9999px #1720199c,0 0 0 6px #e6a34c45;pointer-events:none;transition:all .22s ease}.study-tour-spotlight span{position:absolute;left:50%;top:-30px;transform:translateX(-50%);font-size:25px;line-height:1;color:#f0ad4c;text-shadow:0 2px 5px #263027;animation:tour-bob 1s ease-in-out infinite alternate}.study-tour-target{position:relative!important;z-index:2401!important;scroll-margin:90px}.study-tour-card{position:fixed;width:min(370px,calc(100vw - 32px));padding:20px 22px;border-radius:18px;background:var(--surface,#fffdf6);border:1px solid var(--line,#d9dfcf);box-shadow:0 20px 70px #09120d42;color:var(--ink,#344537);pointer-events:auto}.study-tour-card:not(.up,.down){left:50%;top:50%;transform:translate(-50%,-50%)}.study-tour-card:not(.up,.down):before{display:none}.study-tour-card:before{content:'';position:absolute;left:50%;width:14px;height:14px;background:var(--surface,#fffdf6);border-left:1px solid var(--line,#d9dfcf);border-top:1px solid var(--line,#d9dfcf);transform:translateX(-50%) rotate(45deg)}.study-tour-card.up:before{top:-8px}.study-tour-card.down:before{bottom:-8px;transform:translateX(-50%) rotate(225deg)}.study-tour-count{font-size:11px;letter-spacing:.04em;color:var(--agent-accent,#688c70)}.study-tour-card h2{font-size:20px;margin:9px 0 6px}.study-tour-card p{font-size:13px;line-height:1.8;color:var(--muted,#687768);margin:0}.study-tour-card footer{display:flex;flex-wrap:wrap;gap:4px;justify-content:space-between;align-items:center;margin-top:15px}.study-tour-card footer .sf-button{min-width:92px}.study-tour-card button:disabled{opacity:.48}@keyframes tour-bob{to{transform:translate(-50%,6px)}}@media(max-width:600px){.study-tour-card{padding:16px 17px}.study-tour-card h2{font-size:18px}.study-tour-spotlight{border-radius:12px}}
</style>
