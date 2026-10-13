<script setup>
import { ref, watch } from 'vue';
const props=defineProps({state:{type:Object,required:true},desktop:{type:Boolean,default:false},busy:{type:Boolean,default:false},backups:{type:Array,default:()=>[]},cloudStatus:{type:Object,default:()=>({configured:false,user:null})},updateStatus:{type:Object,default:()=>({configured:false,state:'unavailable'})}});
const emit=defineEmits(['settings','profile','exam','preview','export','import','restore-backup','refresh-backups','cloud-configure','cloud-signin','cloud-signup','cloud-signout','cloud-push','cloud-pull','navigate','update-check','update-download','update-install']);
const reminderEnabled=ref(!!props.state.settings?.reminderEnabled);
const reminderTime=ref(props.state.settings?.reminderTime||'10:00');
const dailyBudget=ref(props.state.settings?.dailyBudget||360);
const autoStart=ref(!!props.state.settings?.autoStart);
const nickname=ref(props.state.profile?.nickname||'考研同学');
const examYear=ref(props.state.profile?.examYear||2028);
const examDate=ref(props.state.examDate||'');
const backupSelection=ref('');
watch(()=>props.state.settings,settings=>{reminderEnabled.value=!!settings?.reminderEnabled;reminderTime.value=settings?.reminderTime||'10:00';autoStart.value=!!settings?.autoStart;dailyBudget.value=settings?.dailyBudget||360;});
function saveReminder(){emit('settings',{reminderEnabled:reminderEnabled.value,reminderTime:reminderTime.value,autoStart:autoStart.value,dailyBudget:Number(dailyBudget.value)});}
function saveProfile(){emit('profile',{nickname:nickname.value.slice(0,24).trim()||'考研同学',examYear:Number(examYear.value)});emit('exam',examDate.value);}
</script>

<template>
  <div class="native-page settings-page">
    <header class="native-heading"><div><div class="eyebrow">个人设置 / 数据管理</div><h1>设置与数据</h1><p class="subtle">个人目标、提醒方式、数据备份与可选云同步。</p></div><span class="soft-pill">{{desktop?'Windows 桌面配置':'浏览器静态预览'}}</span></header>
    <div class="settings-grid">
      <div class="panel-stack">
        <section class="sf-panel"><div class="panel-heading"><div><h3>备考个人资料</h3><p>这些信息只用于个性化展示</p></div></div><div class="settings-fields"><label class="native-field">怎么称呼你<input v-model="nickname" maxlength="24" placeholder="考研同学"></label><label class="native-field">目标考研年份<select v-model="examYear"><option :value="2027">2027</option><option :value="2028">2028</option><option :value="2029">2029</option><option :value="2030">2030</option><option :value="2031">2031</option></select></label><label class="native-field">目标考试日期（需自行确认）<input v-model="examDate" type="date"></label></div><button class="sf-button primary" @click="saveProfile">保存个人资料</button></section>
        <section class="sf-panel"><div class="panel-heading"><div><h3>每日学习提醒</h3><p>首次默认上午 10:00，Windows 系统通知</p></div></div><label class="native-check"><input v-model="reminderEnabled" type="checkbox">启用每日任务清单提醒</label><div class="settings-fields"><label class="native-field">提醒时间<input v-model="reminderTime" type="time" :disabled="!reminderEnabled"></label></div><label class="native-field">每日可用学习时间（分钟）<input v-model.number="dailyBudget" type="number" min="30" max="960" step="15"></label><p class="setting-hint">用于排程容量与进度风险判断，可按自己的作息调整。</p><label class="native-check"><input v-model="autoStart" type="checkbox">开机启动（仅 Windows 安装版）</label><div class="settings-actions"><button class="sf-button primary" @click="saveReminder">保存提醒设置</button><button class="sf-button secondary" :disabled="!desktop" @click="emit('preview')">试发系统通知</button></div><p class="setting-hint">电脑需要处于运行状态；软件关闭窗口后会保留在托盘，点击托盘菜单“退出”才会彻底关闭。</p></section>
        <section class="sf-panel"><div class="panel-heading"><div><h3>本地备份与恢复</h3><p>恢复、云端拉取或复制访客资料前自动留存快照</p></div></div><div class="settings-actions"><button class="sf-button primary" :disabled="busy" @click="emit('export')">导出 JSON</button><button class="sf-button secondary" :disabled="busy" @click="emit('import')">导入备份</button></div><label class="native-field" style="margin-top:18px">历史备份<select v-model="backupSelection" :disabled="!backups.length||busy"><option value="">{{backups.length?'选择一个自动备份':'尚无自动备份'}}</option><option v-for="item in backups" :key="item.name" :value="item.name">{{item.label}}</option></select></label><div class="settings-actions"><button class="sf-button secondary" :disabled="!backupSelection||busy" @click="emit('restore-backup',backupSelection)">恢复所选版本</button><button class="link-button" :disabled="busy" @click="emit('refresh-backups')">刷新列表</button></div><p class="setting-hint">历史备份按 Windows 用户和 StudyFlow 云账号分别保存。恢复前会再次备份当前记录，原有文件不会被自动删除。</p></section>
      </div>
      <div class="panel-stack">
        <section class="sf-panel"><div class="panel-heading"><div><h3>云同步账号</h3><p>修改立即本地保存，联网后后台同步</p></div><span class="soft-pill">{{cloudStatus.user?'已登录':cloudStatus.configured?'待登录':'未配置'}}</span></div>
          <p class="setting-hint cloud-intro">每个账号有独立学习空间，离线时也能使用。</p>
          <template v-if="!cloudStatus.configured"><button class="sf-button primary" @click="emit('navigate','account')">前往账号中心配置云服务</button></template>
          <template v-else-if="!cloudStatus.user"><p class="good-status">已连接腾讯云 CloudBase 环境</p><button class="sf-button primary" @click="emit('navigate','account')">前往账号中心登录 / 注册</button><p class="setting-hint">新用户需邮箱验证码注册。{{cloudStatus.canRemember?'Windows 将加密记住登录状态。':'当前系统无法安全记住登录状态。'}}</p></template>
          <template v-else><p class="good-status">✓ {{cloudStatus.user.email}}</p><button class="sf-button secondary" @click="emit('navigate','account')">查看同步状态与历史恢复</button><button class="link-button cloud-logout" :disabled="busy" @click="emit('cloud-signout')">退出云同步账号</button></template>
          <p class="setting-hint">登录后自动检查并合并云端修改；同一条记录的冲突需前往账号中心选择版本。合并和恢复前自动保存本地检查点。</p>
        </section>
        <section class="sf-panel"><div class="panel-heading"><div><h3>软件更新</h3><p>正式安装版会定期检查更新，安装前由你确认</p></div><span class="soft-pill">{{updateStatus.configured?'已配置':'未启用'}}</span></div><p class="setting-hint" v-if="!updateStatus.configured">{{updateStatus.reason||'发布者尚未配置 HTTPS 版本仓库'}}</p><p v-else class="setting-hint">{{updateStatus.state==='available'?`发现新版 ${updateStatus.version}`:updateStatus.state==='ready'?'更新已下载，可以安装':updateStatus.state==='downloading'?'正在下载更新':updateStatus.state==='current'?'已是最新版本':updateStatus.state==='checking'?'正在检查更新':updateStatus.error||'点击下方按钮检查更新'}}</p><div class="settings-actions"><button class="sf-button secondary" :disabled="busy||!updateStatus.configured" @click="emit('update-check')">检查更新</button><button v-if="updateStatus.state==='available'" class="sf-button primary" :disabled="busy" @click="emit('update-download')">下载新版</button><button v-if="updateStatus.state==='ready'" class="sf-button primary" :disabled="busy" @click="emit('update-install')">重启并安装</button></div></section>
        <section class="sf-panel"><div class="panel-heading"><div><h3>关于 StudyFlow</h3><p>学习计划、专注与复习</p></div></div><div class="settings-about"><div><span>界面主题</span><strong>{{state.theme==='dark'?'深色':'浅色'}}</strong></div><div><span>计划模式</span><strong>{{state.mode==='fixed'?'固定时间':'弹性清单'}}</strong></div><div><span>本机任务</span><strong>{{state.tasks.length}} 项</strong></div><div><span>学习笔记</span><strong>{{state.notes.length}} 条</strong></div></div><p class="setting-hint">Ctrl+K 搜索 · Ctrl+N 新建任务 · Ctrl+Z 撤销删除</p></section>
      </div>
    </div>
  </div>
</template>
