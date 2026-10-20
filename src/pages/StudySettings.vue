<script setup>
import {getSubjects} from '../lib/subjects.mjs';
import { ref, watch } from 'vue';
import UserAvatar from '../components/UserAvatar.vue';
import {prepareAvatar} from '../lib/avatar.mjs';
const mobile=window.studyflowDesktop?.platform==='mobile';
const props=defineProps({state:{type:Object,required:true},desktop:{type:Boolean,default:false},busy:{type:Boolean,default:false},backups:{type:Array,default:()=>[]},cloudStatus:{type:Object,default:()=>({configured:false,user:null})},syncStatus:{type:Object,default:()=>({state:'idle'})},updateStatus:{type:Object,default:()=>({configured:false,state:'unavailable'})}});
const emit=defineEmits(['subjects','widget','theme','settings','profile','exam','preview','export','import','restore-backup','refresh-backups','cloud-configure','cloud-signin','cloud-signup','cloud-signout','cloud-push','cloud-pull','navigate','update-check','update-download','update-install']);
const reminderEnabled=ref(!!props.state.settings?.reminderEnabled);
const reminderTime=ref(props.state.settings?.reminderTime||'10:00');
const dailyBudget=ref(props.state.settings?.dailyBudget||360);
const autoStart=ref(!!props.state.settings?.autoStart);
const nickname=ref(props.state.profile?.nickname||'考研同学');
const avatar=ref(props.state.profile?.avatar||''),avatarError=ref(''),avatarBusy=ref(false),avatarInput=ref(null);
let avatarRequest=0;
async function changeAvatar(event){
 const file=event.target.files?.[0];event.target.value='';if(!file)return;
 const request=++avatarRequest;avatarBusy.value=true;avatarError.value='';
 try{const value=await prepareAvatar(file);if(request===avatarRequest)avatar.value=value;}catch(error){if(request===avatarRequest)avatarError.value=error.message;}finally{if(request===avatarRequest)avatarBusy.value=false;}
}
function removeAvatar(){avatarRequest++;avatar.value='';avatarBusy.value=false;avatarError.value='';}
const examYear=ref(props.state.profile?.examYear||2028);
const examDate=ref(props.state.examDate||'');
const backupSelection=ref('');
const subjectRows=ref(getSubjects(props.state).map(name=>({original:name,name})));
watch(()=>props.state.subjects,()=>{subjectRows.value=getSubjects(props.state).map(name=>({original:name,name}));});
function addSubject(){if(subjectRows.value.length<30)subjectRows.value.push({original:'',name:''});}
watch(()=>props.state.settings,settings=>{reminderEnabled.value=!!settings?.reminderEnabled;reminderTime.value=settings?.reminderTime||'10:00';autoStart.value=!!settings?.autoStart;dailyBudget.value=settings?.dailyBudget||360;});
function saveReminder(){emit('settings',{reminderEnabled:reminderEnabled.value,reminderTime:reminderTime.value,autoStart:autoStart.value,dailyBudget:Number(dailyBudget.value)});}
function saveProfile(){emit('profile',{nickname:nickname.value.slice(0,24).trim()||'考研同学',examYear:Number(examYear.value),avatar:avatar.value});emit('exam',examDate.value);}
</script>

<template><div class="native-page settings-page">
<header class="native-heading"><div><h1>设置</h1></div></header>
<div class="settings-list">
<section class="settings-section"><h2>账号与同步</h2><div class="settings-row"><div><strong>{{cloudStatus.user?.email||'本地使用'}}</strong><p>{{cloudStatus.user?({synced:'已同步',offline:'离线使用，联网后自动同步',conflict:'需要处理冲突',error:'同步稍后自动重试',pending:'等待同步',syncing:'正在同步'})[syncStatus.state]||'自动同步已开启':'登录后可在电脑和手机间自动同步'}}</p></div><button class="sf-button secondary" @click="emit('navigate','account')">{{cloudStatus.user?'管理账号与同步':'登录 / 注册'}}</button></div></section>
<section class="settings-section"><h2>个人资料与学习目标</h2><div class="profile-editor"><UserAvatar :src="avatar" :name="nickname" :size="64"/><div><strong>{{nickname||'考研同学'}}</strong><div class="settings-actions"><button class="sf-button secondary" :disabled="avatarBusy" @click="avatarInput.click()">{{avatarBusy?'处理图片…':'更换头像'}}</button><button v-if="avatar" class="link-button" @click="removeAvatar">移除头像</button></div><p class="setting-hint">JPG、PNG 或 WebP，最大 5 MB；保存个人资料后生效。</p></div><input ref="avatarInput" type="file" accept="image/png,image/jpeg,image/webp" aria-label="上传头像" hidden @change="changeAvatar"></div><p v-if="avatarError" role="alert" class="form-error">{{avatarError}}</p><div class="settings-fields"><label class="native-field">称呼<input v-model="nickname" maxlength="24"></label><label class="native-field">目标年份<input v-model.number="examYear" type="number" min="2000" max="2100"></label><label class="native-field">考试日期<input v-model="examDate" type="date"></label></div><button class="sf-button secondary"  :disabled="avatarBusy" @click="saveProfile">保存个人资料</button></section>
<section class="settings-section"><h2>我的科目</h2><div class="subject-edit-list"><div v-for="(item,index) in subjectRows" :key="index" class="subject-edit-row"><input v-model.trim="item.name" :aria-label="`科目 ${index+1}`" maxlength="32" placeholder="输入科目名称"><button class="link-button" :disabled="subjectRows.length===1" :aria-label="`移除科目 ${index+1}`" @click="subjectRows.splice(index,1)">移除</button></div></div><div class="settings-actions"><button class="link-button" :disabled="subjectRows.length>=30" @click="addSubject">＋ 添加科目</button><button class="sf-button secondary" @click="emit('subjects',subjectRows.map(item=>({...item})))">保存科目</button></div><p class="setting-hint">重命名会更新任务、笔记与专注记录；有关联记录的科目需先调整记录，才能删除。</p></section>
<section v-if="desktop" class="settings-section"><h2>{{mobile?'桌面小组件':'桌面浮窗'}}</h2><div class="settings-row"><span>任务与考研倒计时</span><button class="sf-button secondary" @click="emit('widget')">{{mobile?'添加小组件':'打开桌面浮窗'}}</button></div><p class="setting-hint">{{mobile?'在手机桌面添加 StudyFlow 小组件；显示上次保存的任务与考研倒计时。':'拖动顶部移动，图钉切换置顶，折叠后只显示倒计时；关闭可释放浮窗资源。'}}</p></section>
<section class="settings-section"><h2>日常使用</h2><div class="settings-row"><span>界面主题</span><button class="sf-button secondary theme-control" @click="emit('theme')">{{state.theme==='dark'?'深色 · 切换为浅色':'浅色 · 切换为深色'}}</button></div><label class="native-field">每日可用学习时间（分钟）<input v-model.number="dailyBudget" type="number" min="30" max="960" step="15"></label><label class="native-check"><input v-model="reminderEnabled" type="checkbox">每日任务提醒</label><label v-if="reminderEnabled" class="native-field">提醒时间<input v-model="reminderTime" type="time"></label><label v-if="!mobile" class="native-check"><input v-model="autoStart" type="checkbox">开机启动</label><div class="settings-actions"><button class="sf-button secondary" @click="saveReminder">保存提醒设置</button><button v-if="reminderEnabled" class="link-button" :disabled="!desktop" @click="emit('preview')">试发通知</button></div></section>
<details class="settings-section"><summary>备份与恢复</summary><div class="settings-actions"><button class="sf-button secondary" :disabled="busy" @click="emit('export')">导出 JSON</button><button class="sf-button secondary" :disabled="busy" @click="emit('import')">导入备份</button></div><label class="native-field">历史备份<select v-model="backupSelection" :disabled="!backups.length||busy"><option value="">{{backups.length?'选择自动备份':'尚无自动备份'}}</option><option v-for="item in backups" :key="item.name" :value="item.name">{{item.label}}</option></select></label><div class="settings-actions"><button class="sf-button secondary" :disabled="!backupSelection||busy" @click="emit('restore-backup',backupSelection)">恢复所选版本</button><button class="link-button" :disabled="busy" @click="emit('refresh-backups')">刷新列表</button></div><p class="setting-hint">导入或恢复会替换当前学习记录，操作前自动保留备份。</p></details>
<details class="settings-section"><summary>{{mobile?'关于与更新':'更新与快捷键'}}</summary><p class="setting-hint">{{updateStatus.configured?(updateStatus.error||({available:'有新版本',ready:'更新已下载',downloading:'下载中',current:'已是最新版本',checking:'检查中'})[updateStatus.state]||'可检查软件更新'):'暂未启用自动更新'}}</p><div v-if="updateStatus.configured" class="settings-actions"><button class="sf-button secondary" :disabled="busy" @click="emit('update-check')">检查更新</button><button v-if="updateStatus.state==='available'" class="sf-button primary" :disabled="busy" @click="emit('update-download')">下载新版</button><button v-if="updateStatus.state==='ready'" class="sf-button primary" :disabled="busy" @click="emit('update-install')">重启并安装</button></div><p v-if="mobile" class="setting-hint">更新通过新版安装包或应用商店进行。后台同步由系统管理，打开应用后自动检查云端变化。</p><p v-else class="setting-hint">Ctrl+K 搜索 · Ctrl+N 新建任务 · Ctrl+Z 撤销删除<br>Ctrl+1 今天 · Ctrl+2 计划 · Ctrl+3 专注<br>关闭窗口后保留在托盘；在托盘菜单中选择“退出”可关闭程序。</p></details>
</div></div></template>
