<script setup>
import {getSubjects} from '../lib/subjects.mjs';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import UserAvatar from '../components/UserAvatar.vue';
import AppearancePicker from '../components/AppearancePicker.vue';
import AIConnectionSettings from '../components/AIConnectionSettings.vue';
import LearningProfile from '../components/LearningProfile.vue';
import ExamPreparationGuide from '../components/ExamPreparationGuide.vue';
import {prepareAvatar} from '../lib/avatar.mjs';
import {studyStreak} from '../lib/metrics.mjs';
import {useToday} from '../lib/day-clock.mjs';
import {resolveExamCalendar} from '../lib/exam.mjs';
const mobile=window.studyflowDesktop?.platform==='mobile';
const widgetStatus=ref(null),widgetMessage=ref(''),widgetBusy=ref(false);
let removeWidgetLifecycle,widgetCheck,initialCount=null;
async function refreshWidgetStatus(check=false){
 if(!mobile)return;
 try{
  widgetStatus.value=await window.studyflowDesktop?.widgetStatus?.()||null;
  if(initialCount===null)return;
  if(widgetStatus.value?.installedCount>initialCount){
   widgetMessage.value='';initialCount=null;clearTimeout(widgetCheck);
  }else if(check)widgetMessage.value='还没检测到新增组件。若桌面没有弹窗，请长按桌面空白处手动添加。';
 }catch{if(check)widgetMessage.value='未能检查添加结果，请返回桌面查看。';}
}
onMounted(()=>{
 if(!mobile)return;
 void refreshWidgetStatus();
 removeWidgetLifecycle=window.studyflowDesktop?.onLifecycle?.(active=>{if(active)return refreshWidgetStatus(true);});
});
onBeforeUnmount(()=>{clearTimeout(widgetCheck);removeWidgetLifecycle?.();});
async function addHomeWidget(){
 if(widgetBusy.value)return;
 clearTimeout(widgetCheck);initialCount=null;
 widgetBusy.value=true;
 try{
  const result=await window.studyflowDesktop?.widgetOpen?.();
  widgetMessage.value=result?.message||'当前无法从应用内添加，请试试手动添加。';
  if(result?.requested){
   initialCount=result.installedCount??widgetStatus.value?.installedCount??0;
   widgetCheck=setTimeout(()=>refreshWidgetStatus(true),5000);
  }
  await refreshWidgetStatus();
 }catch{widgetMessage.value='系统未能发起请求，请试试手动添加。';}
 finally{widgetBusy.value=false;}
}
async function goToHomeScreen(){
 try{if((await window.studyflowDesktop?.widgetHome?.())?.ok)return;}catch{}
 widgetMessage.value='请按手机的 Home 键或返回桌面手势，再手动添加。';
}
const props=defineProps({sectionRequest:Object,state:{type:Object,required:true},desktop:{type:Boolean,default:false},busy:{type:Boolean,default:false},examCalendarBusy:{type:Boolean,default:false},examCalendarMessage:{type:String,default:''},backups:{type:Array,default:()=>[]},cloudStatus:{type:Object,default:()=>({configured:false,user:null})},syncStatus:{type:Object,default:()=>({state:'idle'})},updateStatus:{type:Object,default:()=>({configured:false,state:'unavailable'})}});
const emit=defineEmits(['guide','tour','subjects','widget','theme','appearance','settings','exam-tools','agent-settings','profile','learning-profile','exam-refresh','preview','export','import','restore-backup','refresh-backups','cloud-configure','cloud-signin','cloud-signup','cloud-signout','cloud-push','cloud-pull','navigate','update-check','update-download','update-install']);
const today=useToday();
const totalHours=computed(()=>Number(((props.state.sessions||[]).reduce((sum,session)=>sum+Math.max(0,Number(session.minutes)||0),0)/60).toFixed(1)));
const completedTasks=computed(()=>(props.state.tasks||[]).filter(task=>task.done).length);
const streak=computed(()=>studyStreak(props.state,today.value));
function goToSettings(id){
 const section=document.getElementById(id);
 if(!section)return;
 if(section.tagName==='DETAILS')section.open=true;
 if(id==='settings-profile'){
  const basic=section.querySelector('.profile-basic');
  if(basic)basic.open=true;
 }
 const heading=section.querySelector('summary,h2');
 if(heading){
  heading.setAttribute('tabindex','-1');
  heading.focus({preventScroll:true});
 }
 section.scrollIntoView({block:'start'});
}
watch(()=>props.sectionRequest,request=>{if(request)nextTick(()=>goToSettings(request.id));},{immediate:true});
const reminderEnabled=ref(!!props.state.settings?.reminderEnabled);
const reminderTime=ref(props.state.settings?.reminderTime||'10:00');
const autoStart=ref(!!props.state.settings?.autoStart);
const examToolsEnabled=ref(props.state.settings?.examToolsEnabled===true);
const nickname=ref(props.state.profile?.nickname||'学习同学');
const avatar=ref(props.state.profile?.avatar||''),avatarError=ref(''),avatarBusy=ref(false),avatarInput=ref(null);
let avatarRequest=0;
async function changeAvatar(event){
 const file=event.target.files?.[0];event.target.value='';if(!file)return;
 const request=++avatarRequest;avatarBusy.value=true;avatarError.value='';
 try{const value=await prepareAvatar(file);if(request===avatarRequest)avatar.value=value;}catch(error){if(request===avatarRequest)avatarError.value=error.message;}finally{if(request===avatarRequest)avatarBusy.value=false;}
}
function removeAvatar(){avatarRequest++;avatar.value='';avatarBusy.value=false;avatarError.value='';}
const examYear=ref(props.state.profile?.examYear||2028);
const officialExam=computed(()=>{props.state.examDate;return resolveExamCalendar(Number(examYear.value));});
const backupSelection=ref('');
const subjectRows=ref(getSubjects(props.state).map(name=>({original:name,name})));
const agentWebSearch=ref(props.state.settings?.agentWebSearch!==false);
watch(()=>props.state.subjects,()=>{subjectRows.value=getSubjects(props.state).map(name=>({original:name,name}));});
function addSubject(){if(subjectRows.value.length<30)subjectRows.value.push({original:'',name:''});}
watch(()=>props.state.settings,settings=>{reminderEnabled.value=!!settings?.reminderEnabled;reminderTime.value=settings?.reminderTime||'10:00';autoStart.value=!!settings?.autoStart;examToolsEnabled.value=settings?.examToolsEnabled===true;agentWebSearch.value=settings?.agentWebSearch!==false;});
function saveReminder(){emit('settings',{reminderEnabled:reminderEnabled.value,reminderTime:reminderTime.value,autoStart:autoStart.value});}
function saveExamTools(){emit('exam-tools',examToolsEnabled.value);}
function saveAgentSettings(){emit('agent-settings',{agentWebSearch:agentWebSearch.value});}
function saveProfile(){emit('profile',{nickname:nickname.value.slice(0,24).trim()||'学习同学',...(examToolsEnabled.value?{examYear:Number(examYear.value)}:{}),avatar:avatar.value});}
</script>

<template><div class="native-page settings-page">
<header class="native-heading"><div><h1 aria-label="设置">我的</h1><p class="subtle">把学习、工作和日常安排得更顺手。</p></div></header>
<div class="settings-list">
<div class="settings-overview">
<section class="settings-profile-hero"><UserAvatar :src="state.profile?.avatar" :name="state.profile?.nickname||'学习同学'" :size="49"/><div><h2>{{state.profile?.nickname||'学习同学'}}</h2><p>按自己的节奏安排学习、工作和日常</p></div><button class="link-button" @click="goToSettings('settings-profile')">个人档案</button></section>
<details id="settings-profile" class="settings-section"><summary>个人档案</summary>
<details class="profile-basic"><summary>基本资料</summary><div class="profile-editor"><UserAvatar :src="avatar" :name="nickname" :size="64"/><div><strong>{{nickname||'学习同学'}}</strong><div class="settings-actions"><button class="sf-button secondary" :disabled="avatarBusy" @click="avatarInput.click()">{{avatarBusy?'处理图片…':'更换头像'}}</button><button v-if="avatar" class="link-button" @click="removeAvatar">移除头像</button></div><p class="setting-hint">JPG、PNG 或 WebP，最大 5 MB；保存个人资料后生效。</p></div><input ref="avatarInput" type="file" accept="image/png,image/jpeg,image/webp" aria-label="上传头像" hidden @change="changeAvatar"></div><p v-if="avatarError" role="alert" class="form-error">{{avatarError}}</p><div class="settings-fields"><label class="native-field">称呼<input v-model="nickname" maxlength="24"></label><template v-if="examToolsEnabled"><label class="native-field">考研年份（招生年份）<input v-model.number="examYear" type="number" min="2000" max="2100"></label><div class="native-field"><span>{{officialExam.estimated?'预计初试日期':'官方初试日期'}}</span><strong>{{officialExam.date?`${officialExam.estimated?'预计 ':''}${officialExam.date} 至 ${officialExam.endDate}`:'官方日期待公布'}}</strong></div></template></div><p v-if="examToolsEnabled" class="setting-hint">官方日期从研招网公告获取；未公布时会标注预计日期，不能用于报名或考试出行安排。</p><p v-if="examToolsEnabled&&officialExam.date&&!officialExam.estimated" class="setting-hint">来源：研招网／教育部 · 核验于 {{officialExam.checkedAt}}</p><p v-if="examToolsEnabled&&officialExam.estimated" class="setting-hint">{{officialExam.source}}。这是软件的规划参考，不是粉笔实时数据。</p><p v-if="examToolsEnabled&&examCalendarMessage" class="setting-hint" role="status">{{examCalendarMessage}}</p><div class="settings-actions"><button class="sf-button secondary" :disabled="avatarBusy" @click="saveProfile">保存个人资料</button><button v-if="examToolsEnabled" class="sf-button secondary" :disabled="examCalendarBusy" @click="emit('exam-refresh')">{{examCalendarBusy?'正在核对…':'联网更新考试日期'}}</button></div></details>
<LearningProfile :subjects="state.subjects" :tasks="state.tasks" :value="state.settings?.learningProfile" @save="emit('learning-profile',$event)"/>
</details>
<div class="settings-kpis"><div><span>累计专注</span><strong>{{totalHours}}</strong><small>小时</small></div><div><span>完成任务</span><strong>{{completedTasks}}</strong><small>项</small></div><div><span>连续学习</span><strong>{{streak}}</strong><small>天</small></div></div>
<section class="settings-guide-entry"><div><h2>新手帮助</h2><p class="setting-hint">互动指引会用箭头带你在真实页面操作；说明书可以随时查找完整功能。</p></div><div class="settings-actions"><button class="sf-button secondary" @click="emit('tour')">互动指引</button><button class="sf-button secondary" @click="emit('guide')">打开说明书</button></div></section><section id="settings-appearance" class="settings-appearance"><h2>外观</h2><p class="setting-hint">两套主题都已保留，随时切换；你的学习内容与每日格言保持一致。</p><AppearancePicker :model-value="state.settings?.appearance" @update:model-value="emit('appearance',$event)"/><p class="setting-hint">记住你的选择，下次打开仍使用它。</p><div class="settings-quote-note"><AppIcon name="notes"/><div><strong>每日格言 · 始终保留</strong><p>内置学习寄语每天更新一条，不联网、不消耗 AI Token；切换主题和刷新页面不会更换当天内容。</p></div></div><div class="settings-row"><span>明暗模式</span><button class="sf-button secondary theme-control" @click="emit('theme')">{{state.theme==='dark'?'深色 · 切换为浅色':'浅色 · 切换为深色'}}</button></div></section>
<div class="settings-menu-group"><button class="settings-menu-item" @click="emit('navigate','account')"><AppIcon name="account"/><span>账号与同步</span><small>{{cloudStatus.user?'管理账号':'本地使用'}} ›</small></button></div>
<div class="settings-menu-group"><button class="settings-menu-item" @click="goToSettings('settings-agent')"><AppIcon name="ai"/><span>智能体选项</span><small>联网规划 ›</small></button><button class="settings-menu-item" @click="goToSettings('settings-preferences')"><AppIcon name="settings"/><span>学习偏好</span><small>提醒与专注 ›</small></button></div>
</div>
<AIConnectionSettings id="settings-models" :desktop="desktop"/><section id="settings-agent" class="settings-section"><h2>智能体选项</h2><p class="setting-hint">小砚会读取完整学习档案、任务、日历事件、笔记、专注记录、习惯和目标，用于个性化回答；不会读取账号凭据、模型密钥或笔记图片原文件，模考记录不纳入对话。</p><label class="native-check"><input v-model="agentWebSearch" type="checkbox">制定新计划时联网参考（仅 DeepSeek）</label><button class="sf-button secondary" @click="saveAgentSettings">保存智能体选项</button></section><section class="settings-section"><h2>可选考研工具</h2><p class="setting-hint">默认关闭，不影响普通任务、工作和生活安排。关闭只隐藏入口，原有考试日期与备考资料会保留。</p><label class="native-check"><input v-model="examToolsEnabled" type="checkbox" aria-label="显示考研工具">显示考研倒计时、备考资料和章节进度</label><button class="sf-button secondary" @click="saveExamTools">保存考研工具设置</button></section><ExamPreparationGuide v-if="examToolsEnabled" :state="state"/>
<section class="settings-section"><h2>我的科目</h2><div class="subject-edit-list"><div v-for="(item,index) in subjectRows" :key="index" class="subject-edit-row"><input v-model.trim="item.name" :aria-label="`科目 ${index+1}`" maxlength="32" placeholder="输入科目名称"><button class="link-button" :disabled="subjectRows.length===1" :aria-label="`移除科目 ${index+1}`" @click="subjectRows.splice(index,1)">移除</button></div></div><div class="settings-actions"><button class="link-button" :disabled="subjectRows.length>=30" @click="addSubject">＋ 添加科目</button><button class="sf-button secondary" @click="emit('subjects',subjectRows.map(item=>({...item})))">保存科目</button></div><p class="setting-hint">重命名会更新任务、笔记与专注记录；有关联记录的科目需先调整记录，才能删除。</p></section>
<section v-if="desktop" id="settings-widget" class="settings-section">
 <h2>{{mobile?'桌面小组件':'桌面浮窗'}}</h2>
 <div v-if="mobile">
  <p class="setting-hint" role="status">
   <template v-if="widgetStatus?.installedCount">桌面已添加小组件。</template>
   <template v-else-if="widgetStatus?.available===false">系统未识别到研序小组件。</template>
   <template v-else-if="widgetStatus">尚未检测到已添加的小组件。</template>
  </p>
  <div class="settings-actions">
   <button class="sf-button secondary" :disabled="widgetBusy" @click="addHomeWidget">{{widgetBusy?'正在向系统请求…':'添加小组件'}}</button>
   <button v-if="widgetStatus&&widgetMessage" class="link-button" @click="refreshWidgetStatus(true)">检查添加结果</button>
   <button v-if="widgetStatus" class="link-button" @click="goToHomeScreen">返回桌面手动添加</button>
  </div>
  <p v-if="widgetMessage" class="setting-hint" role="status">{{widgetMessage}}</p>
  <p class="setting-hint">手动添加：长按手机桌面空白处 → 小组件／桌面工具 → 研序 → 研序 · 学习任务（4 × 3）。</p>
 </div>
 <template v-else>
  <div class="settings-row"><span>任务与倒计时</span><button class="sf-button secondary" @click="emit('widget')">打开桌面浮窗</button></div>
  <p class="setting-hint">右上角可调透明度和文字颜色。拖动顶部移动，左上角红点关闭、黄点折叠、绿点切换置顶。</p>
 </template>
</section>
<section id="settings-preferences" class="settings-section"><h2>日常使用</h2><label class="native-check"><input v-model="reminderEnabled" type="checkbox">每日任务提醒</label><label v-if="reminderEnabled" class="native-field">提醒时间<input v-model="reminderTime" type="time"></label><label v-if="!mobile" class="native-check"><input v-model="autoStart" type="checkbox">开机启动</label><div class="settings-actions"><button class="sf-button secondary" @click="saveReminder">保存提醒设置</button><button v-if="reminderEnabled" class="link-button" :disabled="!desktop" @click="emit('preview')">试发通知</button></div></section>


<details class="settings-section backup-settings">
  <summary>备份与恢复</summary>
  <p class="setting-hint">JSON 文件包含个人学习资料，请妥善保管。导出不包含正在计时的专注，请先结束并保存。</p>
  <div class="settings-actions">
    <button class="sf-button secondary" :disabled="busy" @click="emit('export')">导出 JSON</button>
    <button class="sf-button secondary" :disabled="busy" @click="emit('import')">从 JSON 恢复</button>
    <button v-if="desktop" class="link-button" :disabled="busy" @click="emit('refresh-backups')">刷新历史备份</button>
  </div>
  <p class="setting-hint">恢复会替换当前工作区的学习记录。已登录时，更改可能同步到其他设备。建议先导出一份当前记录。</p>
  <template v-if="backups.length">
    <label class="native-field">本机历史备份
      <select v-model="backupSelection" :disabled="busy">
        <option value="">请选择备份</option>
        <option v-for="item in backups" :key="item.name" :value="item.name">{{item.label||item.name}}</option>
      </select>
    </label>
    <button class="sf-button secondary" :disabled="busy||!backups.some(item=>item.name===backupSelection)" @click="emit('restore-backup',backupSelection)">恢复选中备份</button>
  </template>
  <p v-else-if="desktop" class="setting-hint">暂无本机历史备份。</p>
</details>
</div></div></template>
