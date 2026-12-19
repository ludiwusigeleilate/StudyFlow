<script setup>
import { onMounted, onBeforeUnmount, ref } from 'vue';
import AppIcon from './AppIcon.vue';
import UserAvatar from './UserAvatar.vue';

defineProps({ profile: {type:Object,required:true}, disabled:Boolean, desktop:Boolean });
const emit=defineEmits(['open']);
const root=ref(null),trigger=ref(null),visible=ref(false),pinned=ref(false);
const sections=[
  ['profile','account','个人资料'],
  ['account','account','账号与同步'],
  ['appearance','growth','外观与主题'],
  ['models','ai','模型连接'],
  ['preferences','settings','学习与提醒'],
];

function close(){
  visible.value=false;
  pinned.value=false;
}
function toggle(){
  if(pinned.value)close();
  else visible.value=pinned.value=true;
}
function enter(event){
  if(event.pointerType==='mouse'&&!trigger.value?.disabled)visible.value=true;
}
function leave(){
  if(!pinned.value&&!root.value?.contains(document.activeElement))close();
}
function onOutside(event){
  if(!root.value?.contains(event.target))close();
}
function choose(id){
  close();
  emit('open',id);
}
function escape(event){
  if(!visible.value)return;
  event.stopPropagation();
  close();
  trigger.value?.focus();
}
onMounted(()=>document.addEventListener('pointerdown',onOutside));
onBeforeUnmount(()=>document.removeEventListener('pointerdown',onOutside));
</script>

<template>
  <div ref="root" class="desktop-account-actions" @pointerenter="enter" @pointerleave="leave"
    @focusout="event=>{if(!root?.contains(event.relatedTarget))close()}" @keydown.esc="escape">
    <button ref="trigger" type="button" class="topbar-account-button" aria-label="个人菜单"
      aria-controls="desktop-account-panel" :aria-expanded="visible" :disabled="disabled" @click="toggle">
      <UserAvatar :src="profile.avatar" :name="profile.nickname" :size="29" />
    </button>
    <div v-show="visible&&!disabled" class="account-panel-position">
      <section id="desktop-account-panel" class="account-menu-panel" aria-label="个人菜单快捷入口">
        <header>
          <UserAvatar :src="profile.avatar" :name="profile.nickname" :size="40" />
          <div><strong>{{profile.nickname}}</strong><small>个人空间</small></div>
        </header>
        <button v-for="[id,icon,label] in sections" :key="id" type="button" @click="choose(id)">
          <AppIcon :name="icon"/>{{label}}
        </button>
        <button v-if="desktop" type="button" @click="choose('widget')"><AppIcon name="panel"/>桌面浮窗</button>
        <button class="all-settings" type="button" @click="choose('settings')"><AppIcon name="settings"/>全部设置</button>
      </section>
    </div>
  </div>
</template>

<style scoped>
.desktop-account-actions{position:relative}
.account-panel-position{position:absolute;z-index:70;inset-block-start:100%;inset-inline-end:0;padding-block-start:8px}
.account-menu-panel{width:218px;padding:8px;background:var(--surface);border:1px solid var(--line);border-radius:14px;box-shadow:0 10px 28px #24374e20}
.account-menu-panel header{display:flex;align-items:center;gap:10px;padding:8px 8px 12px;margin-bottom:4px;border-bottom:1px solid var(--line)}
.account-menu-panel header div{display:grid;gap:3px;min-width:0}
.account-menu-panel header strong{overflow-wrap:anywhere;font-size:14px}
.account-menu-panel header small{color:var(--muted);font-size:11px}
.account-menu-panel button{display:flex;align-items:center;gap:9px;width:100%;min-height:36px;padding:6px 9px;border:0;border-radius:8px;background:transparent;text-align:left;color:var(--ink);font-size:12px}
.account-menu-panel button:hover,.account-menu-panel button:focus-visible{background:var(--wash)}
.account-menu-panel .app-icon{width:16px;height:16px;color:var(--muted)}
.account-menu-panel .all-settings{margin-top:5px;border-top:1px solid var(--line);border-radius:0 0 8px 8px}
</style>
