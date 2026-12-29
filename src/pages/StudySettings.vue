<script setup>
import { ref, watch } from 'vue';
const props = defineProps({
  state: { type: Object, required: true },
  desktop: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  backups: { type: Array, default: () => [] },
  cloudStatus: { type: Object, default: () => ({ configured: false, user: null }) },
  updateStatus: { type: Object, default: () => ({ configured: false, state: 'unavailable' }) },
});
const emit = defineEmits(['settings', 'profile', 'exam', 'preview', 'export', 'import', 'restore-backup', 'refresh-backups', 'cloud-configure', 'cloud-signin', 'cloud-signup', 'cloud-signout', 'cloud-push', 'cloud-pull', 'navigate', 'update-check', 'update-download', 'update-install']);
const reminderEnabled = ref(!!props.state.settings?.reminderEnabled);
const reminderTime = ref(props.state.settings?.reminderTime || '10:00');
const autoStart = ref(!!props.state.settings?.autoStart);
const nickname = ref(props.state.profile?.nickname || '考研同学');
const examYear = ref(props.state.profile?.examYear || 2028);
const examDate = ref(props.state.examDate || '');
const backupSelection = ref('');
watch(() => props.state.settings, settings => {
  reminderEnabled.value = !!settings?.reminderEnabled;
  reminderTime.value = settings?.reminderTime || '10:00';
  autoStart.value = !!settings?.autoStart;
});
function saveReminder() { emit('settings', { reminderEnabled: reminderEnabled.value, reminderTime: reminderTime.value, autoStart: autoStart.value }); }
function saveProfile() { emit('profile', { nickname: nickname.value.slice(0, 24).trim() || '考研同学', examYear: Number(examYear.value) }); emit('exam', examDate.value); }
</script>

<template>
  <div class="native-page settings-page">
    <header class="page-head">
      <div><h1>设置与数据</h1></div>
      <span class="soft-pill">{{ desktop ? 'Windows 桌面配置' : '浏览器静态预览' }}</span>
    </header>

    <div class="settings-grid">
      <div class="panel-stack">
        <section class="sf-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">01</i><h3>备考个人资料</h3></div>
          </div>
          <div class="settings-fields">
            <label class="native-field">怎么称呼你<input v-model="nickname" maxlength="24" placeholder="考研同学"></label>
            <label class="native-field">目标考研年份
              <select v-model="examYear">
                <option :value="2027">2027</option>
                <option :value="2028">2028</option>
                <option :value="2029">2029</option>
                <option :value="2030">2030</option>
                <option :value="2031">2031</option>
              </select>
            </label>
            <label class="native-field field-span">目标考试日期（需自行确认）<input v-model="examDate" type="date"></label>
          </div>
          <div class="settings-actions">
            <button type="button" class="sf-button primary" @click="saveProfile">保存个人资料</button>
          </div>
        </section>

        <section class="sf-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">02</i><h3>每日学习提醒</h3></div>
            <span class="soft-pill">Windows 系统通知</span>
          </div>
          <label class="native-check"><input v-model="reminderEnabled" type="checkbox"><span>启用每日任务清单提醒</span></label>
          <div class="settings-fields">
            <label class="native-field">提醒时间<input v-model="reminderTime" type="time" :disabled="!reminderEnabled"></label>
          </div>
          <label class="native-check"><input v-model="autoStart" type="checkbox"><span>开机启动（仅 Windows 安装版）</span></label>
          <div class="settings-actions">
            <button type="button" class="sf-button primary" @click="saveReminder">保存提醒设置</button>
            <button type="button" class="sf-button secondary" :disabled="!desktop" @click="emit('preview')">试发系统通知</button>
          </div>
          <p class="setting-hint">默认上午 10:00。关闭窗口后应用保留在托盘，点击托盘菜单“退出”才会彻底关闭。</p>
        </section>

        <section class="sf-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">03</i><h3>本地备份与恢复</h3></div>
          </div>
          <div class="settings-actions">
            <button type="button" class="sf-button primary" :disabled="busy" @click="emit('export')">导出 JSON</button>
            <button type="button" class="sf-button secondary" :disabled="busy" @click="emit('import')">导入备份</button>
          </div>
          <label class="native-field backup-field">历史备份
            <select v-model="backupSelection" :disabled="!backups.length || busy">
              <option value="">{{ backups.length ? '选择一个自动备份' : '尚无自动备份' }}</option>
              <option v-for="item in backups" :key="item.name" :value="item.name">{{ item.label }}</option>
            </select>
          </label>
          <div class="settings-actions">
            <button type="button" class="sf-button secondary" :disabled="!backupSelection || busy" @click="emit('restore-backup', backupSelection)">恢复所选版本</button>
            <button type="button" class="link-button" :disabled="busy" @click="emit('refresh-backups')">刷新列表</button>
          </div>
          <p class="setting-hint">恢复、云端拉取或复制访客资料前会自动留存快照；历史备份按 Windows 用户和云账号分别保存。</p>
        </section>
      </div>

      <div class="panel-stack">
        <section class="sf-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">04</i><h3>云同步账号</h3></div>
            <span class="soft-pill">{{ cloudStatus.user ? '已登录' : cloudStatus.configured ? '待登录' : '未配置' }}</span>
          </div>
          <p class="setting-hint cloud-intro">腾讯云 CloudBase PostgreSQL · 每个账号使用独立的本地工作区。</p>
          <template v-if="!cloudStatus.configured">
            <button type="button" class="sf-button primary block-btn" @click="emit('navigate', 'account')">前往账号中心配置云服务</button>
          </template>
          <template v-else-if="!cloudStatus.user">
            <p class="good-status">已连接腾讯云 CloudBase 环境</p>
            <button type="button" class="sf-button primary block-btn" @click="emit('navigate', 'account')">前往账号中心登录 / 注册</button>
            <p class="setting-hint">新用户需邮箱验证码注册。{{ cloudStatus.canRemember ? 'Windows 将加密记住登录状态。' : '当前系统无法安全记住登录状态。' }}</p>
          </template>
          <template v-else>
            <p class="good-status">✓ {{ cloudStatus.user.email }}</p>
            <div class="settings-actions">
              <button type="button" class="sf-button primary" :disabled="busy" @click="emit('cloud-push')">↑ 上传本地到云端</button>
              <button type="button" class="sf-button secondary" :disabled="busy" @click="emit('cloud-pull')">↓ 用云端覆盖本地</button>
            </div>
            <button type="button" class="link-button cloud-logout" :disabled="busy" @click="emit('cloud-signout')">退出云同步账号</button>
          </template>
          <p class="setting-hint">登录后自动检查并合并云端修改；同一条记录的冲突需前往账号中心选择版本。手动拉取会先备份本地记录。云端保存不提供端到端加密。</p>
        </section>

        <section class="sf-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">05</i><h3>软件更新</h3></div>
            <span class="soft-pill">{{ updateStatus.configured ? '已配置' : '未启用' }}</span>
          </div>
          <p v-if="!updateStatus.configured" class="setting-hint">{{ updateStatus.reason || '发布者尚未配置 HTTPS 版本仓库' }}</p>
          <p v-else class="setting-hint">{{ updateStatus.state === 'available' ? `发现新版 ${updateStatus.version}` : updateStatus.state === 'ready' ? '更新已下载，可以安装' : updateStatus.state === 'downloading' ? '正在下载更新' : updateStatus.state === 'current' ? '已是最新版本' : updateStatus.state === 'checking' ? '正在检查更新' : updateStatus.error || '点击下方按钮检查更新' }}</p>
          <div class="settings-actions">
            <button type="button" class="sf-button secondary" :disabled="busy || !updateStatus.configured" @click="emit('update-check')">检查更新</button>
            <button v-if="updateStatus.state === 'available'" type="button" class="sf-button primary" :disabled="busy" @click="emit('update-download')">下载新版</button>
            <button v-if="updateStatus.state === 'ready'" type="button" class="sf-button primary" :disabled="busy" @click="emit('update-install')">重启并安装</button>
          </div>
        </section>

        <section class="sf-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">06</i><h3>关于 StudyFlow</h3></div>
            <span class="ph-meta">Windows · V1.5 开发版</span>
          </div>
          <div class="settings-about">
            <div><span>界面主题</span><strong>{{ state.theme === 'dark' ? '夜读' : '纸墨' }}</strong></div>
            <div><span>计划模式</span><strong>{{ state.mode === 'fixed' ? '固定时间' : '灵活清单' }}</strong></div>
            <div><span>本机任务</span><strong>{{ state.tasks.length }} 项</strong></div>
            <div><span>学习笔记</span><strong>{{ state.notes.length }} 条</strong></div>
          </div>
          <p class="setting-hint">正式发行前仍需 Windows 真实设备验收、应用签名和云项目上线。</p>
        </section>
      </div>
    </div>
  </div>
</template>
