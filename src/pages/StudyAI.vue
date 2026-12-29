<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { offlineAdvice, todaySummary } from '../lib/assistant.mjs';

const props = defineProps({ state: { type: Object, required: true }, desktop: { type: Boolean, default: false } });
const providerOptions = [
  { id: 'openai', label: 'OpenAI', defaultModel: 'gpt-4.1-mini' },
  { id: 'deepseek', label: 'DeepSeek', defaultModel: 'deepseek-flash' },
  { id: 'qwen', label: '通义千问（百炼）', defaultModel: 'qwen-plus' },
  { id: 'custom', label: '其他兼容接口', defaultModel: 'custom-model' },
];
const provider = ref('openai');
const providerStates = ref({});
const canRemember = ref(false);
const remember = ref(false);
const endpointInput = ref('');
const keyInput = ref('');
const modelInput = ref('gpt-4.1-mini');
const includeContext = ref(false);
const loading = ref(false);
const error = ref('');
const messages = ref([]);
const suggested = ['帮我安排今天尚未完成的任务顺序', '如何高效复习计算机 408 的数据结构？', '今天学习效率不高，怎么调整？'];
const advice = computed(() => offlineAdvice(props.state));
const current = computed(() => providerOptions.find(item => item.id === provider.value));
const configured = computed(() => !!providerStates.value[provider.value]?.configured);
watch(provider, () => {
  keyInput.value = ''; error.value = '';
  modelInput.value = providerStates.value[provider.value]?.model || current.value.defaultModel;
  endpointInput.value = providerStates.value[provider.value]?.endpoint || '';
  remember.value = !!providerStates.value[provider.value]?.remember;
});
async function refreshStatus() {
  const result = await window.studyflowDesktop?.aiStatus?.();
  if (result?.providers) {
    providerStates.value = result.providers; canRemember.value = !!result.canRemember;
    modelInput.value = result.providers[provider.value]?.model || current.value.defaultModel;
    endpointInput.value = result.providers[provider.value]?.endpoint || '';
    remember.value = !!result.providers[provider.value]?.remember;
  }
}
onMounted(() => { refreshStatus().catch(() => {}); });
async function configure() {
  error.value = '';
  if (!props.desktop) { error.value = '在线 AI 仅在 Windows 桌面版中可用'; return; }
  try {
    const result = await window.studyflowDesktop.configureAI({ provider: provider.value, apiKey: keyInput.value, model: modelInput.value, endpoint: endpointInput.value, remember: remember.value });
    if (!result?.ok) throw new Error(result?.error || '配置失败');
    keyInput.value = ''; await refreshStatus();
  } catch (e) { error.value = e.message; }
}
async function removeKey() {
  const result = await window.studyflowDesktop?.configureAI?.({ provider: provider.value, clear: true });
  if (!result?.ok) return;
  keyInput.value = ''; await refreshStatus();
}
async function ask(text = question.value) {
  const prompt = String(text || '').trim();
  if (!prompt || loading.value || !configured.value) return;
  error.value = ''; question.value = ''; loading.value = true;
  const shareToday = includeContext.value;
  includeContext.value = false;
  const selectedProvider = provider.value;
  const service = providerOptions.find(item => item.id === selectedProvider)?.label || selectedProvider;
  messages.value.push({ role: 'you', content: prompt });
  try {
    const result = await window.studyflowDesktop.askAI({ provider: selectedProvider, question: prompt, includeContext: shareToday, context: shareToday ? todaySummary(props.state) : '' });
    if (!result?.ok) throw new Error(result?.error || 'AI 暂时不可用');
    messages.value.push({ role: 'ai', content: result.answer, service });
  } catch (e) { error.value = e.message; } finally { loading.value = false; }
}
const question = ref('');
</script>

<template>
  <div class="native-page ai-page">
    <header class="page-head">
      <div><h1>AI 学习助手</h1></div>
      <span class="focus-status-pill" :class="configured ? 'running' : 'idle'"><i></i>{{ configured ? '已连接' : '未连接' }}</span>
    </header>

    <div class="ai-columns">
      <section class="sf-panel ai-main-panel">
        <div class="panel-head">
          <div class="ph-title"><i class="num">01</i><h3>学习对话</h3></div>
          <span class="soft-pill">{{ configured ? `已连接 ${current.label}` : '当前服务未连接' }}</span>
        </div>
        <div class="ai-chat-log" aria-live="polite">
          <div v-if="!messages.length" class="ai-empty">
            <span class="ai-empty-symbol">?</span>
            <strong>还没有对话记录</strong>
            <p>输入一道疑难题、复盘一个知识点，或请助手调整学习节奏。考试政策以官方信息为准。</p>
          </div>
          <div v-for="(msg, index) in messages" :key="index" class="ai-chat-item" :class="msg.role">
            <strong>{{ msg.role === 'you' ? '我' : msg.service }}</strong>
            <p>{{ msg.content }}</p>
          </div>
          <p v-if="loading" class="ai-loading">正在获取回答…</p>
        </div>
        <div class="ai-suggestions">
          <button v-for="prompt in suggested" :key="prompt" type="button" class="ai-suggestion" :disabled="!configured || loading" @click="ask(prompt)">{{ prompt }}</button>
        </div>
        <form class="ai-input-row" @submit.prevent="ask()">
          <textarea v-model="question" rows="3" maxlength="2400" :disabled="!configured || loading" placeholder="输入你的学习问题…（最多 2400 字）"></textarea>
          <button type="submit" class="sf-button primary" :disabled="!configured || !question.trim() || loading">{{ loading ? '思考中…' : '发送问题 →' }}</button>
        </form>
        <label class="native-check">
          <input v-model="includeContext" type="checkbox" :disabled="!configured || loading">
          <span>允许本次提问附带今日任务标题、完成数和学习时长摘要</span>
        </label>
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      </section>

      <div class="panel-stack">
        <section class="sf-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">02</i><h3>离线学习建议</h3></div>
            <span class="soft-pill">无需网络</span>
          </div>
          <p class="ai-offline-advice">{{ advice }}</p>
        </section>

        <section class="sf-panel">
          <div class="panel-head">
            <div class="ph-title"><i class="num">03</i><h3>模型连接</h3></div>
          </div>
          <label class="native-field">选择服务商
            <select v-model="provider" :disabled="loading">
              <option v-for="item in providerOptions" :key="item.id" :value="item.id">{{ item.label }}</option>
            </select>
          </label>
          <template v-if="!configured">
            <label v-if="provider === 'custom'" class="native-field">兼容接口地址（HTTPS）
              <input v-model="endpointInput" type="url" spellcheck="false" maxlength="360" placeholder="https://api.example.com/v1/chat/completions">
            </label>
            <label class="native-field">{{ current.label }} API Key
              <input v-model="keyInput" type="password" autocomplete="off" spellcheck="false" placeholder="输入所选服务商的 API Key">
            </label>
            <label class="native-field">模型名称
              <input v-model="modelInput" autocomplete="off" maxlength="70" :placeholder="current.defaultModel">
            </label>
            <label v-if="canRemember" class="native-check"><input v-model="remember" type="checkbox"><span>在本机加密记住密钥（Windows）</span></label>
            <button type="button" class="sf-button primary block-btn" :disabled="!desktop || loading" @click="configure">连接 {{ current.label }}</button>
          </template>
          <template v-else>
            <p class="good-status">✓ 已连接 {{ current.label }} · {{ providerStates[provider]?.model }}</p>
            <button type="button" class="sf-button secondary block-btn" :disabled="loading" @click="removeKey">清除当前服务商密钥</button>
          </template>
          <p class="setting-hint">默认只保存在运行内存里；勾选后用 Windows 系统加密机制保存到本机，不写入 SQLite、云同步或导出备份。自定义接口的 API Key 将发送至你填写的域名，请仅使用可信服务。模型调用可能单独计费；默认不附带学习摘要。</p>
        </section>
      </div>
    </div>
  </div>
</template>
