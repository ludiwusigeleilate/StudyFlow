<script setup>
import { ref, watch } from 'vue';
import OneTimeCode from '../components/bencho/OneTimeCode.vue';

const props = defineProps({
  state: { type: Object, required: true },
  desktop: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  cloudStatus: { type: Object, default: () => ({ configured: false, user: null }) },
  syncStatus: { type: Object, default: () => ({ state: 'idle', conflicts: [] }) },
  cloudHistory: { type: Array, default: () => [] },
});
const emit = defineEmits(['configure', 'signin', 'signup', 'send-code', 'restore', 'signout', 'push', 'pull', 'navigate', 'guest-import', 'password-code', 'password-change', 'recovery-code', 'password-reset', 'delete-code', 'delete-account', 'sync-now', 'history-refresh', 'history-restore', 'sync-resolve']);
const envId = ref(props.state.cloudConfig?.envId || '');
const publishableKey = ref(props.state.cloudConfig?.anonKey || '');
const email = ref('');
const password = ref('');
const verificationCode = ref('');
const authMode = ref('signin');
const confirmPassword = ref('');
const formError = ref('');
const passwordPanelOpen = ref(false);
const oldPassword = ref('');
const newPassword = ref('');
const newPasswordConfirm = ref('');
const passwordCode = ref('');
const recoveryCode = ref('');
const recoveryPassword = ref('');
const recoveryConfirm = ref('');
const deletePanelOpen = ref(false);
const deleteCode = ref('');
const deleteConfirm = ref('');
const eraseLocal = ref(false);
const historyOpen = ref(false);
const conflictChoices = ref({});
const conflictError = ref('');
watch(() => props.syncStatus.conflicts, () => {
  conflictChoices.value = {};
  conflictError.value = '';
});
watch(() => props.state.cloudConfig, config => {
  envId.value = config?.envId || '';
  publishableKey.value = config?.anonKey || '';
});
const syncLabels = { synced: '已同步', syncing: '正在同步', conflict: '等待处理冲突', error: '暂未同步' };

function configure() {
  formError.value = '';
  if (!envId.value.trim() || !publishableKey.value.trim()) {
    formError.value = '请填写 CloudBase 环境 ID 和客户端公钥';
    return;
  }
  emit('configure', { provider: 'cloudbase', envId: envId.value.trim(), anonKey: publishableKey.value.trim() });
}
function sendCode() {
  formError.value = '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) {
    formError.value = '请先填写有效邮箱'; return;
  }
  emit('send-code', { email: email.value.trim() });
}
function authenticate() {
  formError.value = '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) {
    formError.value = '请输入有效的邮箱';
    return;
  }
  if (password.value.length < 6) {
    formError.value = '密码至少需要 6 位';
    return;
  }
  if (authMode.value === 'signup' && password.value !== confirmPassword.value) {
    formError.value = '两次输入的密码不一致';
    return;
  }
  if (authMode.value === 'signup' && !/^\d{6}$/.test(verificationCode.value)) {
    formError.value = '请输入邮箱收到的 6 位验证码'; return;
  }
  emit(authMode.value, {
    email: email.value.trim(), password: password.value,
    ...(authMode.value === 'signup' ? { verificationCode: verificationCode.value } : {}),
  });
  password.value = '';
  confirmPassword.value = '';
}
function requestPasswordCode() { formError.value = ''; emit('password-code'); }
function updatePassword() {
  formError.value = '';
  if (newPassword.value.length < 8 || newPassword.value !== newPasswordConfirm.value) { formError.value = '新密码至少 8 位，且两次输入必须相同'; return; }
  if (oldPassword.value.length < 6 || !/^\d{6}$/.test(passwordCode.value)) { formError.value = '请填写原密码及 6 位邮箱验证码'; return; }
  emit('password-change', { oldPassword: oldPassword.value, newPassword: newPassword.value, verificationCode: passwordCode.value });
  oldPassword.value = ''; newPassword.value = ''; newPasswordConfirm.value = ''; passwordCode.value = '';
}
function requestRecovery() { formError.value = ''; emit('recovery-code', { email: email.value.trim() }); }
function resetPassword() {
  formError.value = '';
  if (recoveryPassword.value.length < 8 || recoveryPassword.value !== recoveryConfirm.value) {
    formError.value = '请输入至少 8 位、两次相同的新密码'; return;
  }
  if (!/^\d{6}$/.test(recoveryCode.value)) { formError.value = '请输入 6 位邮件验证码'; return; }
  emit('password-reset', { email: email.value.trim(), verificationCode: recoveryCode.value, newPassword: recoveryPassword.value });
  recoveryCode.value = ''; recoveryPassword.value = ''; recoveryConfirm.value = '';
}
function deleteAccount() {
  if (deleteConfirm.value !== props.cloudStatus.user?.email || !/^\d{6}$/.test(deleteCode.value)) {
    formError.value = '请完整输入当前账号邮箱和 6 位注销验证码'; return;
  }
  formError.value = ''; emit('delete-account', { verificationCode: deleteCode.value, eraseLocal: eraseLocal.value });
}
function resolveSync() {
  if (!props.syncStatus.conflicts?.every(item => ['local', 'remote'].includes(conflictChoices.value[item.key]))) {
    conflictError.value = '请为每项冲突选择保留本机或云端版本'; return;
  }
  conflictError.value = ''; emit('sync-resolve', { ...conflictChoices.value });
}
</script>

<template>
  <div class="native-page account-page">
    <header class="page-head">
      <div><h1>账号中心</h1></div>
      <span class="focus-status-pill" :class="cloudStatus.user ? 'running' : 'idle'"><i></i>{{ cloudStatus.user ? '已登录' : cloudStatus.configured ? '可登录' : '本地访客' }}</span>
    </header>

    <div class="account-grid">
      <section class="sf-panel account-main-panel">
        <!-- 已登录 -->
        <template v-if="cloudStatus.user">
          <div class="account-emblem">✓</div>
          <h2>欢迎回来</h2>
          <p class="account-email">{{ cloudStatus.user.email }}</p>
          <p class="setting-hint">当前账号有独立的本地学习空间，不会与其他登录账号或访客记录混在一起。登录后每两分钟检查云端更新，修改会在保存后自动同步。</p>
          <div class="account-sync-panel">
            <div class="settings-actions sync-actions">
              <span class="soft-pill">{{ syncLabels[syncStatus.state] || '等待同步' }}</span>
              <button type="button" class="sf-button secondary" :disabled="busy || syncStatus.state === 'syncing'" @click="emit('sync-now')">立即同步</button>
            </div>
            <p v-if="syncStatus.lastSuccess" class="setting-hint">上次成功：{{ new Date(syncStatus.lastSuccess).toLocaleString('zh-CN') }}</p>
            <p v-if="syncStatus.error" class="account-validation" role="status">{{ syncStatus.error }}</p>
            <section v-if="syncStatus.conflicts?.length" class="account-conflicts">
              <h3>需要处理 {{ syncStatus.conflicts.length }} 项冲突</h3>
              <p class="setting-hint">两台设备同时编辑了同一字段。请逐项选择要保留的版本；不会在未经确认时覆盖。</p>
              <div v-for="item in syncStatus.conflicts" :key="item.key" class="conflict-choice">
                <strong>{{ item.label }}</strong>
                <label><input v-model="conflictChoices[item.key]" type="radio" :name="item.key" value="local">本机：{{ JSON.stringify(item.local)?.slice(0, 90) || '已删除' }}</label>
                <label><input v-model="conflictChoices[item.key]" type="radio" :name="item.key" value="remote">云端：{{ JSON.stringify(item.remote)?.slice(0, 90) || '已删除' }}</label>
              </div>
              <p v-if="conflictError" class="account-validation" role="alert">{{ conflictError }}</p>
              <button type="button" class="sf-button primary" :disabled="busy || syncStatus.state === 'syncing'" @click="resolveSync">合并已选版本</button>
            </section>
          </div>

          <div class="settings-actions">
            <button type="button" class="sf-button primary" :disabled="busy" @click="emit('push')">↑ 上传本机数据</button>
            <button type="button" class="sf-button secondary" :disabled="busy" @click="emit('pull')">↓ 拉取云端数据</button>
          </div>

          <div class="account-links">
            <button type="button" class="link-button" :disabled="busy" @click="emit('guest-import')">复制旧版／访客区学习记录到当前账号…</button>
            <button type="button" class="link-button" :disabled="busy" @click="historyOpen = !historyOpen; if (historyOpen) emit('history-refresh')">{{ historyOpen ? '收起云端历史版本' : '查看云端历史版本（最近 30 条）' }}</button>
            <button type="button" class="link-button" :disabled="busy" @click="passwordPanelOpen = !passwordPanelOpen">{{ passwordPanelOpen ? '收起账号安全设置' : '修改账号密码' }}</button>
          </div>

          <div v-if="historyOpen" class="account-form account-panel-box">
            <p v-if="!cloudHistory.length" class="setting-hint">没有可用的历史记录。请确认已执行最新建表升级 SQL。</p>
            <div v-for="item in cloudHistory" :key="item.id" class="history-row">
              <span>{{ new Date(item.created_at).toLocaleString('zh-CN') }}</span>
              <button type="button" class="sf-button secondary" :disabled="busy" @click="emit('history-restore', item.id)">恢复此版本</button>
            </div>
            <button type="button" class="link-button" :disabled="busy" @click="emit('history-refresh')">刷新历史列表</button>
          </div>

          <form v-if="passwordPanelOpen" class="account-form account-panel-box password-change-form" @submit.prevent="updatePassword">
            <h3>修改登录密码</h3>
            <p class="setting-hint">先发送验证邮件，再输入原密码与新密码。邮件能否送达取决于 CloudBase 邮件身份源配置。</p>
            <button type="button" class="sf-button secondary align-start" :disabled="busy" @click="requestPasswordCode">向账号邮箱发送验证码</button>
            <div class="field-label otp-label">邮件验证码</div>
            <OneTimeCode v-model="passwordCode" aria-label="修改密码邮件验证码" />
            <label class="native-field">原密码<input v-model="oldPassword" type="password" autocomplete="current-password"></label>
            <label class="native-field">新密码<input v-model="newPassword" type="password" autocomplete="new-password" minlength="8"></label>
            <label class="native-field">确认新密码<input v-model="newPasswordConfirm" type="password" autocomplete="new-password" minlength="8"></label>
            <p v-if="formError" class="account-validation" role="alert">{{ formError }}</p>
            <div class="settings-actions"><button type="submit" class="sf-button primary" :disabled="busy">更新密码</button></div>
          </form>

          <div class="account-links account-links-end">
            <button type="button" class="link-button" :disabled="busy" @click="emit('signout')">退出登录</button>
            <button type="button" class="link-button account-danger-link" :disabled="busy" @click="deletePanelOpen = !deletePanelOpen">{{ deletePanelOpen ? '取消注销' : '注销账号并删除云端数据…' }}</button>
          </div>

          <div v-if="deletePanelOpen" class="account-form account-panel-box delete-account-form">
            <h3>永久注销账号</h3>
            <p class="account-validation">此操作会删除腾讯云账号、云端学习快照与历史版本，无法恢复。请先在「设置与数据」导出 JSON 备份。</p>
            <button type="button" class="sf-button secondary align-start" :disabled="busy" @click="emit('delete-code')">发送注销验证码到邮箱</button>
            <div class="field-label otp-label">邮箱验证码</div>
            <OneTimeCode v-model="deleteCode" aria-label="注销账号验证码" />
            <label class="native-field">输入完整账号邮箱以确认<input v-model="deleteConfirm" autocomplete="off" :placeholder="cloudStatus.user.email"></label>
            <label class="native-check"><input v-model="eraseLocal" type="checkbox"><span>同时永久删除本机该账号的 SQLite 和历史备份（不影响访客数据）</span></label>
            <p v-if="formError" class="account-validation">{{ formError }}</p>
            <div class="settings-actions"><button type="button" class="sf-button danger" :disabled="busy" @click="deleteAccount">永久注销账号和云端数据</button></div>
          </div>
        </template>

        <!-- 已配置云服务，未登录 -->
        <template v-else-if="cloudStatus.configured">
          <div class="account-emblem">学</div>
          <h2>{{ authMode === 'signin' ? '登录 StudyFlow' : authMode === 'signup' ? '创建学习账号' : '找回密码' }}</h2>
          <p class="account-email">腾讯云 CloudBase · {{ cloudStatus.envId }}</p>
          <div class="account-mode-tabs">
            <button type="button" :class="{ active: authMode === 'signin' }" @click="authMode = 'signin'; formError = ''">登录</button>
            <button type="button" :class="{ active: authMode === 'signup' }" @click="authMode = 'signup'; formError = ''">注册</button>
            <button type="button" :class="{ active: authMode === 'recover' }" @click="authMode = 'recover'; formError = ''">忘记密码</button>
          </div>

          <form v-if="authMode === 'recover'" class="account-form" @submit.prevent="resetPassword">
            <p class="setting-hint">填写注册邮箱，发送重置验证码。验证码只用于设置新密码。</p>
            <label class="native-field">注册邮箱<input v-model="email" type="email" required autocomplete="username" maxlength="250"></label>
            <button type="button" class="sf-button secondary align-start" :disabled="busy" @click="requestRecovery">发送找回验证码</button>
            <div class="field-label otp-label">邮件验证码</div>
            <OneTimeCode v-model="recoveryCode" aria-label="找回密码邮件验证码" />
            <label class="native-field">新密码<input v-model="recoveryPassword" type="password" autocomplete="new-password" minlength="8" required></label>
            <label class="native-field">确认密码<input v-model="recoveryConfirm" type="password" autocomplete="new-password" minlength="8" required></label>
            <p v-if="formError" class="account-validation" role="alert">{{ formError }}</p>
            <div class="settings-actions"><button type="submit" class="sf-button primary" :disabled="busy">重设密码</button></div>
          </form>

          <form v-else class="account-form" @submit.prevent="authenticate">
            <label class="native-field">邮箱<input v-model="email" type="email" required autocomplete="username" maxlength="250" placeholder="you@example.com"></label>
            <label class="native-field">密码<input v-model="password" type="password" required minlength="6" :autocomplete="authMode === 'signin' ? 'current-password' : 'new-password'" placeholder="至少 6 位"></label>
            <label v-if="authMode === 'signup'" class="native-field">确认密码<input v-model="confirmPassword" type="password" required minlength="6" autocomplete="new-password" placeholder="再次输入密码"></label>
            <template v-if="authMode === 'signup'">
              <button type="button" class="sf-button secondary align-start" :disabled="busy || !desktop" @click="sendCode">发送邮箱验证码</button>
              <div class="field-label otp-label">邮箱验证码</div>
              <OneTimeCode v-model="verificationCode" aria-label="注册邮箱验证码" />
            </template>
            <p v-if="formError" class="account-validation" role="alert">{{ formError }}</p>
            <div class="settings-actions"><button type="submit" class="sf-button primary" :disabled="busy || !desktop">{{ busy ? '请稍候…' : authMode === 'signin' ? '登录账号' : '注册账号' }}</button></div>
          </form>

          <p class="setting-hint">注册时请先发送邮箱验证码。{{ cloudStatus.canRemember ? 'Windows 会加密保存本次登录凭据；退出账号会清除。' : '此环境无法安全记住登录，重新打开软件后需要再次登录。' }}</p>
          <button v-if="cloudStatus.canRestore" type="button" class="link-button" :disabled="busy" @click="emit('restore')">重新尝试恢复上次登录</button>
        </template>

        <!-- 未配置云服务 -->
        <template v-else>
          <div class="account-emblem">访</div>
          <h2>欢迎来到 StudyFlow</h2>
          <p class="account-email">可以先用本地访客模式。云端账号仅使用腾讯云 CloudBase。</p>
          <div class="settings-actions"><button type="button" class="sf-button primary" @click="emit('navigate', 'home')">先使用本地模式</button></div>
          <div class="account-config">
            <p v-if="cloudStatus.setupError" class="account-validation" role="alert">{{ cloudStatus.setupError }}</p>
            <h3>配置云端账号服务</h3>
            <p class="setting-hint">由软件发布者配置统一环境。仅能输入客户端 Publishable Key，禁止管理员密钥。</p>
            <label class="native-field">CloudBase 环境 ID<input v-model="envId" spellcheck="false" placeholder="studyflow-xxxxxx"></label>
            <label class="native-field">客户端 Publishable Key<input v-model="publishableKey" type="password" spellcheck="false" autocomplete="off" placeholder="以 eyJ 开头的 JWT 公钥"></label>
            <p v-if="formError" class="account-validation" role="alert">{{ formError }}</p>
            <div class="settings-actions"><button type="button" class="sf-button secondary" :disabled="busy || !desktop" @click="configure">保存云服务配置</button></div>
          </div>
        </template>
      </section>

      <aside class="sf-panel account-aside">
        <div class="panel-head">
          <div class="ph-title"><i class="num">A</i><h3>数据保存方式</h3></div>
        </div>
        <div class="account-feature">
          <span>本</span>
          <div><strong>本地访客</strong><p>无需登录，数据保存在独立访客区的 SQLite。支持手动备份和恢复。</p></div>
        </div>
        <div class="account-feature">
          <span>云</span>
          <div><strong>腾讯云同步</strong><p>每个账号有独立的本地工作区。自动同步可在离线时继续学习；联网后重试。</p></div>
        </div>
        <div class="account-feature">
          <span>档</span>
          <div><strong>版本保护</strong><p>远端写入保留最近 30 个版本。遇到同一记录的并发修改会要求人工选择，并保留本地恢复点。</p></div>
        </div>
        <p class="setting-hint">如果收不到验证码，请检查垃圾邮件与 CloudBase 邮件身份源设置；云功能需要执行 V1.5 升级 SQL。</p>
      </aside>
    </div>
  </div>
</template>
