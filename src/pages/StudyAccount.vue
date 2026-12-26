<script setup>
import UserAvatar from '../components/UserAvatar.vue';
import { computed, ref, watch } from 'vue';

const props = defineProps({
  state: { type: Object, required: true },
  desktop: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  canLocalSignOut: { type: Boolean, default: false },
  cloudStatus: { type: Object, default: () => ({ configured: false, user: null }) },
  syncStatus: { type: Object, default: () => ({state:'idle',conflicts:[]}) },
  cloudHistory: { type: Array, default: () => [] },
});
const emit = defineEmits(['configure', 'signin', 'signup', 'send-code', 'restore', 'signout', 'push', 'pull', 'navigate','guest-import','password-code','password-change','recovery-code','recovery-link','password-reset','delete-code','delete-account','sync-now','history-refresh','history-restore','sync-resolve']);
const isPostgres=computed(()=>props.cloudStatus.provider==='postgres');
const directSignup=computed(()=>isPostgres.value);
const connectionProbe=ref(null),probeBusy=ref(false);
async function probeConnection(){
 if(probeBusy.value||props.busy||!window.studyflowDesktop?.cloudProbe)return;
 probeBusy.value=true;connectionProbe.value=null;
 try{connectionProbe.value=await window.studyflowDesktop.cloudProbe();}
 catch{connectionProbe.value={ok:false,error:'连接检查未完成，请稍后重试'};}
 finally{probeBusy.value=false;}
}
const email = ref('');
const password = ref('');
const verificationCode = ref('');
const authMode = ref('signin');
const confirmPassword = ref('');
const formError = ref('');
const passwordPanelOpen=ref(false);
const oldPassword=ref('');
const newPassword=ref('');
const newPasswordConfirm=ref('');
const passwordCode=ref('');
const recoveryCode=ref(''),recoveryLink=ref('');
watch(()=>props.cloudStatus.recoveryPending,pending=>{if(pending){authMode.value='recover';formError.value='';}},{immediate:true});
const recoveryPassword=ref('');
const recoveryConfirm=ref('');
const deletePanelOpen=ref(false);
const deleteCode=ref('');
const deleteConfirm=ref('');
const eraseLocal=ref(false);
const historyOpen=ref(false);
const conflictChoices=ref({});
function sendCode(){
  formError.value='';
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())){
    formError.value='请先填写有效邮箱';return;
  }
  emit('send-code',{email:email.value.trim()});
}

function authenticate() {
  formError.value = '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) {
    formError.value = '请输入有效的邮箱';
    return;
  }
  if (password.value.length < (isPostgres.value?8:6)) {
    formError.value = isPostgres.value?'密码至少需要 8 位':'密码至少需要 6 位';
    return;
  }
  if (authMode.value === 'signup' && password.value !== confirmPassword.value) {
    formError.value = '两次输入的密码不一致';
    return;
  }
  if(authMode.value==='signup'&&!directSignup.value&&!/^\d{6}$/.test(verificationCode.value)){
    formError.value='请输入邮箱收到的 6 位验证码';return;
  }
  emit(authMode.value, { email: email.value.trim(), password: password.value,
    ...(authMode.value==='signup'&&!directSignup.value?{verificationCode:verificationCode.value}:{}) });
  password.value = '';
  confirmPassword.value = '';
}
function requestPasswordCode(){formError.value='';emit('password-code');}
function updatePassword(){
  formError.value='';
  if(newPassword.value.length<8||newPassword.value!==newPasswordConfirm.value){formError.value='新密码至少 8 位，且两次输入必须相同';return;}
  if(oldPassword.value.length<6||!/^\d{6}$/.test(passwordCode.value)){formError.value='请填写原密码及 6 位邮箱验证码';return;}
  emit('password-change',{oldPassword:oldPassword.value,newPassword:newPassword.value,verificationCode:passwordCode.value});
  oldPassword.value='';newPassword.value='';newPasswordConfirm.value='';passwordCode.value='';
}
function requestRecovery(){
  formError.value='';
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())){formError.value='请输入有效的注册邮箱';return;}
  emit('recovery-code',{email:email.value.trim()});
}
function openRecoveryLink(){formError.value='';if(!recoveryLink.value.trim()){formError.value='请粘贴邮件中的完整重置链接';return;}emit('recovery-link',{url:recoveryLink.value.trim()});recoveryLink.value='';}
function resetPassword(){
  formError.value='';
  if(recoveryPassword.value.length<8||recoveryPassword.value!==recoveryConfirm.value){
    formError.value='请输入至少 8 位、两次相同的新密码';return;
  }
  if(directSignup.value){emit('password-reset',{newPassword:recoveryPassword.value});recoveryPassword.value='';recoveryConfirm.value='';return;}
  if(!/^\d{6}$/.test(recoveryCode.value)){formError.value='请输入 6 位邮件验证码';return;}
  emit('password-reset',{email:email.value.trim(),verificationCode:recoveryCode.value,newPassword:recoveryPassword.value});
  recoveryCode.value='';recoveryPassword.value='';recoveryConfirm.value='';
}
function deleteAccount(){
  if(deleteConfirm.value!==props.cloudStatus.user?.email||!/^\d{6}$/.test(deleteCode.value)){
    formError.value='请完整输入当前账号邮箱和 6 位注销验证码';return;
  }
  formError.value='';emit('delete-account',{verificationCode:deleteCode.value,eraseLocal:eraseLocal.value});
}
const conflictsReady=computed(()=>props.syncStatus.conflicts?.every(item=>['local','remote'].includes(conflictChoices.value[item.key])));
watch(()=>props.syncStatus.conflicts,(items,previous)=>{
  const old=new Map((previous||[]).map(item=>[item.key,item]));
  for(const item of items||[]){
    if(JSON.stringify(old.get(item.key))!==JSON.stringify(item))delete conflictChoices.value[item.key];
  }
  if(!items?.length)conflictChoices.value={};
});
const fieldNames={title:'标题',due:'日期',minutes:'预计时长',remainingMinutes:'剩余时间',start:'开始时间',end:'结束时间',status:'状态',done:'完成状态',subject:'科目',priority:'优先级',content:'内容'};
function conflictLabel(item){
  const field=item.key.split(':').at(-1);
  return fieldNames[field]&&item.label.endsWith(' · '+field)?item.label.slice(0,-field.length)+fieldNames[field]:item.label;
}
function conflictValue(key,value){
  if(value==null)return '已删除';
  if(value==='')return '未填写';
  if(typeof value==='boolean')return value?'是':'否';
  if(/:(minutes|remainingMinutes)$/.test(key))return value+' 分钟';
  return typeof value==='object'?JSON.stringify(value,null,2):String(value);
}
function resolveSync(){
  if(conflictsReady.value)emit('sync-resolve',{...conflictChoices.value});
}
</script>

<template>
  <div class="native-page account-page">
    <header class="native-heading"><div><div class="eyebrow">云端账户 / 同步</div><h1>账号中心</h1><p class="subtle">注册、登录、管理云端学习备份；不登录也可以本地学习。</p></div><span class="soft-pill">{{cloudStatus.user?'已登录':cloudStatus.configured?'可登录':'本地访客'}}</span></header>
    <section class="settings-section cloud-network-notice" role="note"><strong>使用内置学习服务器</strong><p class="setting-hint">云端地址已内置，无需填写或切换。注册、登录和同步需要联网；本地任务、课表、笔记和专注可离线使用。</p><p v-if="cloudStatus.connection?.url?.startsWith('http:')" class="account-validation">当前连接使用 HTTP，传输未加密。账号密码和同步内容可能被他人读取，建议先使用本地功能。</p></section>
    <details class="account-connection settings-section"><summary>云端服务状态</summary><p class="setting-hint">当前服务器：{{cloudStatus.connection?.url||'未配置'}}</p><p v-if="cloudStatus.setupError" class="account-validation" role="alert">{{cloudStatus.setupError}}</p><button class="sf-button secondary" :disabled="busy||probeBusy||!desktop" @click="probeConnection">{{probeBusy?'检查中…':'检查服务器连接'}}</button><p v-if="connectionProbe" class="connection-probe" :class="{success:connectionProbe.ok}" role="status">{{connectionProbe.error||connectionProbe.message||'检查完成'}}</p></details>
    <div class="account-grid">
      <section class="sf-panel account-main-panel">
        <template v-if="cloudStatus.user&&!cloudStatus.requiresLogin&&!cloudStatus.recoveryPending">
          <div class="account-emblem">✓</div>
          <h2>欢迎回来</h2>
          <p class="subtle">{{ cloudStatus.user.email }}</p>
          <p class="setting-hint">当前账号有独立的本地学习空间，不会与其他登录账号或访客记录混在一起。本地修改立即保存，联网后后台自动同步，断网期间可以继续学习。</p>
          <div class="account-sync-panel">
            <div class="settings-actions"><span class="soft-pill">{{syncStatus.state==='synced'?'已同步':syncStatus.state==='syncing'?'正在同步':syncStatus.state==='conflict'?'等待处理冲突':syncStatus.state==='pending'?'已保存到本机，等待上传':syncStatus.state==='offline'?'等待网络':syncStatus.state==='error'?'稍后自动重试':'等待同步'}}</span><button class="sf-button secondary" :disabled="busy||syncStatus.state==='syncing'" @click="emit('sync-now')">重新检查</button></div>
            <p class="setting-hint" v-if="syncStatus.lastSuccess">上次成功：{{new Date(syncStatus.lastSuccess).toLocaleString('zh-CN')}}</p>
            <p v-if="cloudStatus.offlineSession" class="setting-hint">已打开此账号的本地记录，连接网络后自动恢复云端会话。</p><p class="account-validation" v-if="syncStatus.error" role="status">{{syncStatus.error}}</p>
            <section v-if="syncStatus.conflicts?.length" class="account-conflicts">
              <h3>需要处理 {{syncStatus.conflicts.length}} 项冲突</h3>
              <p class="setting-hint">请选择每项要保留的版本。内容有变化时，请重新选择。</p>
              <fieldset class="conflict-choice" v-for="item in syncStatus.conflicts" :key="item.key">
                <legend>{{conflictLabel(item)}}</legend>
                <label v-for="side in ['local','remote']" :key="side">
                  <input v-model="conflictChoices[item.key]" type="radio" :name="item.key" :value="side">
                  <strong>{{side==='local'?'本机':'云端'}}</strong>
                  <template v-if="item.key==='field:profile.avatar'"><UserAvatar :src="typeof item[side]==='string'?item[side]:''" :size="28"/>{{item[side]?'头像已设置':'无头像'}}</template>
                  <span v-else>{{conflictValue(item.key,item[side])}}</span>
                </label>
              </fieldset>
              <button class="sf-button primary" :disabled="busy||!conflictsReady" @click="resolveSync">合并已选版本</button>
            </section>
          </div>

          <button class="link-button" :disabled="busy" @click="emit('guest-import')">复制旧版／访客区学习记录到当前账号…</button>
          <button class="link-button" :disabled="busy" @click="historyOpen=!historyOpen;if(historyOpen)emit('history-refresh')">{{historyOpen?'收起云端历史版本':'查看云端历史版本（最近 30 条）'}}</button>
          <div v-if="historyOpen" class="account-form"><p v-if="!cloudHistory.length" class="setting-hint">没有可用的历史记录。请确认已执行最新建表升级 SQL。</p><div class="history-row" v-for="item in cloudHistory" :key="item.id"><span>{{new Date(item.created_at).toLocaleString('zh-CN')}}</span><button class="sf-button secondary" :disabled="busy" @click="emit('history-restore',item.id)">恢复此版本</button></div><button class="link-button" :disabled="busy" @click="emit('history-refresh')">刷新历史列表</button></div>
          <button v-if="cloudStatus.capabilities?.passwordManagement!==false" class="link-button" :disabled="busy" @click="passwordPanelOpen=!passwordPanelOpen">{{passwordPanelOpen?'收起账号安全设置':'修改账号密码'}}</button>
          <form v-if="passwordPanelOpen&&cloudStatus.capabilities?.passwordManagement!==false" class="account-form password-change-form" @submit.prevent="updatePassword"><h3>修改登录密码</h3><p class="setting-hint">先发送验证邮件，再输入原密码与新密码。邮件能否送达取决于服务器的发信配置。</p><button type="button" class="sf-button secondary" :disabled="busy" @click="requestPasswordCode">向账号邮箱发送验证码</button><label class="native-field">邮件验证码<input v-model="passwordCode" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6 位数字"></label><label class="native-field">原密码<input v-model="oldPassword" type="password" autocomplete="current-password"></label><label class="native-field">新密码<input v-model="newPassword" type="password" autocomplete="new-password" minlength="8"></label><label class="native-field">确认新密码<input v-model="newPasswordConfirm" type="password" autocomplete="new-password" minlength="8"></label><p v-if="formError" class="account-validation" role="alert">{{formError}}</p><button type="submit" class="sf-button primary" :disabled="busy">更新密码</button></form>
          <button v-if="cloudStatus.capabilities?.accountDeletion!==false" class="link-button account-danger-link" :disabled="busy" @click="deletePanelOpen=!deletePanelOpen">{{deletePanelOpen?'取消注销':'注销账号并删除云端数据…'}}</button>
          <div v-if="deletePanelOpen&&cloudStatus.capabilities?.accountDeletion!==false" class="account-form delete-account-form"><h3>永久注销账号</h3><p class="account-validation">此操作会删除腾讯云账号、云端学习快照与历史版本，无法恢复。请先在「设置与数据」导出 JSON 备份。</p><button class="sf-button secondary" :disabled="busy" @click="emit('delete-code')">发送注销验证码到邮箱</button><label class="native-field">邮箱验证码<input v-model="deleteCode" autocomplete="one-time-code" maxlength="6" inputmode="numeric"></label><label class="native-field">输入完整账号邮箱以确认<input v-model="deleteConfirm" autocomplete="off" placeholder="输入当前登录邮箱"></label><label class="native-check"><input v-model="eraseLocal" type="checkbox">同时永久删除本机该账号的 SQLite 和历史备份（不影响访客数据）</label><p v-if="formError" class="account-validation">{{formError}}</p><button class="sf-button danger" :disabled="busy" @click="deleteAccount">永久注销账号和云端数据</button></div>
        </template>
        <template v-else-if="cloudStatus.configured">
          <div class="account-emblem">S</div>
          <h2>{{authMode==='signin'?'登录 StudyFlow':authMode==='signup'?'创建学习账号':'找回密码'}}</h2>
          <p class="subtle">StudyFlow 云端账号 · {{cloudStatus.envId}}</p>
          <div class="account-mode-tabs"><button :class="{active:authMode==='signin'}" @click="authMode='signin';formError=''">登录</button><button :class="{active:authMode==='signup'}" @click="authMode='signup';formError=''">注册</button><button v-if="cloudStatus.capabilities?.passwordRecovery==='email-link'||cloudStatus.capabilities?.passwordManagement!==false" :class="{active:authMode==='recover'}" @click="authMode='recover';formError=''">忘记密码</button></div>
          <form v-if="authMode==='recover'&&directSignup" class="account-form" @submit.prevent="cloudStatus.recoveryPending?resetPassword():requestRecovery()"><template v-if="!cloudStatus.recoveryPending"><p class="setting-hint">填写注册邮箱，发送重置密码邮件。点击邮件链接后，在软件内设置新密码；不会发送原密码，也不需要输入验证码。</p><label class="native-field">注册邮箱<input v-model.trim="email" type="email" required autocomplete="username" maxlength="250"></label><button type="submit" class="sf-button primary" :disabled="busy||!desktop">发送重置密码邮件</button><details><summary>邮件链接无法打开软件？</summary><label class="native-field">重置密码链接<input v-model.trim="recoveryLink" type="password" autocomplete="off" spellcheck="false" placeholder="粘贴邮件中的完整重置链接"></label><button type="button" class="sf-button secondary" :disabled="busy||!desktop" @click="openRecoveryLink">打开重置链接</button></details></template><template v-else><p class="setting-hint">已收到重置链接，请设置邮件对应账号的新密码。重置成功后会打开该账号的学习空间。</p><label class="native-field">新密码<input v-model="recoveryPassword" type="password" required autocomplete="new-password" minlength="8" maxlength="200"></label><label class="native-field">确认新密码<input v-model="recoveryConfirm" type="password" required autocomplete="new-password" minlength="8" maxlength="200"></label><button type="submit" class="sf-button primary" :disabled="busy||!desktop">保存新密码并登录</button><button type="button" class="link-button" :disabled="busy" @click="emit('recovery-link',{cancel:true})">链接过期？重新发送邮件</button></template><p v-if="formError" class="account-validation" role="alert">{{formError}}</p></form>
          <form v-else-if="authMode==='recover'" class="account-form" @submit.prevent="resetPassword"><p class="setting-hint">填写注册邮箱，发送重置验证码。验证码只用于设置新密码。</p><label class="native-field">注册邮箱<input v-model="email" type="email" required autocomplete="username" maxlength="250"></label><button type="button" class="sf-button secondary" :disabled="busy" @click="requestRecovery">发送找回验证码</button><label class="native-field">邮件验证码<input v-model="recoveryCode" inputmode="numeric" maxlength="6" required autocomplete="one-time-code"></label><label class="native-field">新密码<input v-model="recoveryPassword" type="password" autocomplete="new-password" minlength="8" required></label><label class="native-field">确认密码<input v-model="recoveryConfirm" type="password" autocomplete="new-password" minlength="8" required></label><p v-if="formError" class="account-validation" role="alert">{{formError}}</p><button type="submit" class="sf-button primary" :disabled="busy">重设密码</button></form>
          <form v-else class="account-form" @submit.prevent="authenticate"><label class="native-field">邮箱<input v-model="email" type="email" required autocomplete="username" maxlength="250" placeholder="you@example.com"></label><label class="native-field">密码<input v-model="password" type="password" required :minlength="isPostgres?8:6" :autocomplete="authMode==='signin'?'current-password':'new-password'" :placeholder="isPostgres?'至少 8 位':'至少 6 位'"></label><label v-if="authMode==='signup'" class="native-field">确认密码<input v-model="confirmPassword" type="password" required :minlength="isPostgres?8:6" autocomplete="new-password" placeholder="再次输入密码"></label><template v-if="authMode==='signup'&&!directSignup"><button type="button" class="sf-button secondary" :disabled="busy||!desktop" @click="sendCode">发送邮箱验证码</button><label class="native-field">邮箱验证码<input v-model="verificationCode" inputmode="numeric" maxlength="6" placeholder="6 位数字验证码"></label></template><p v-if="formError" class="account-validation" role="alert">{{formError}}</p><button class="sf-button primary" type="submit" :disabled="busy||!desktop">{{busy?'请稍候…':authMode==='signin'?'登录账号':'注册账号'}}</button></form>

          <p class="setting-hint">{{directSignup?'注册无需邮箱验证码；忘记密码可通过注册邮箱重置。':'注册时请先发送邮箱验证码。'}}{{cloudStatus.canRemember?'系统会安全保存本次登录凭据；退出账号会清除。':'此环境无法安全记住登录，重新打开软件后需要再次登录。'}}</p>
          <button v-if="cloudStatus.canRestore" class="link-button" :disabled="busy" @click="emit('restore')">重新尝试恢复上次登录</button>
        </template>
        <template v-else>
          <div class="account-emblem">♙</div>
          <h2>欢迎来到 StudyFlow</h2>
          <p class="subtle">可以先用本地访客模式。云端账号使用内置的学习服务器。</p>
          <div class="settings-actions"><button class="sf-button primary" @click="emit('navigate','home')">先使用本地模式</button></div>
          <p v-if="cloudStatus.setupError" class="account-validation" role="alert">{{cloudStatus.setupError}}</p><p class="setting-hint">学习服务器地址已内置，若暂时连接不上，请稍后检查网络或服务器状态。</p>
        </template>
        <button v-if="cloudStatus.user" class="link-button" :disabled="busy&&!canLocalSignOut" @click="emit('signout')">退出登录</button>
      </section>
      <aside class="sf-panel account-aside"><h3>数据保存方式</h3><div class="account-feature"><span>▣</span><div><strong>本地访客</strong><p>无需登录，数据保存在独立访客区的 SQLite。支持手动备份和恢复。</p></div></div><div class="account-feature"><span>☁</span><div><strong>云端同步</strong><p>每个账号有独立的本地工作区。自动同步可在离线时继续学习；联网后重试。</p></div></div><div class="account-feature"><span>◎</span><div><strong>版本保护</strong><p>远端写入保留最近 30 个版本。遇到同一记录的并发修改会要求人工选择，并保留本地恢复点。</p></div></div><p class="setting-hint">如果收不到重置邮件，请检查垃圾邮件，并联系管理员检查服务器发信配置。</p></aside>
    </div>
  </div>
</template>
