<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { offlineAdvice, todaySummary, nextStudyTask } from '../lib/assistant.mjs';
import {useToday} from '../lib/day-clock.mjs';
import {noteIsDue} from '../lib/notes.mjs';
import StudyDocument from '../components/StudyDocument.vue';
import {ANSWER_TEMPLATES,documentText} from '../lib/study-document.mjs';
const props=defineProps({state:{type:Object,required:true},desktop:{type:Boolean,default:false}});
const emit=defineEmits(['focus','review-due','create-note','save-answer']);
const today=useToday();
const providerOptions=[
  {id:'zhipu',label:'智谱（默认免费模型）',defaultModel:'glm-4.7-flash'},
  {id:'openai',label:'OpenAI',defaultModel:'gpt-4.1-mini'},
  {id:'deepseek',label:'DeepSeek',defaultModel:'deepseek-flash'},
  {id:'qwen',label:'通义千问（百炼）',defaultModel:'qwen-plus'},
  {id:'custom',label:'其他兼容接口',defaultModel:'custom-model'},
];
const provider=ref('zhipu');
const connectionElement=ref(null);
const providerStates=ref({});
const canRemember=ref(false);
const remember=ref(false);
const endpointInput=ref('');
const keyInput=ref('');
const modelInput=ref('glm-4.7-flash');
const includeContext=ref(false);
const answerTemplate=ref('auto');
const loading=ref(false);
const error=ref('');
const messages=ref([]);
const suggested=['帮我安排今天尚未完成的任务顺序','如何高效复习我正在学的科目？','今天学习效率不高，怎么调整？'];
const advice=computed(()=>offlineAdvice(props.state,today.value));
const nextTask=computed(()=>nextStudyTask(props.state,today.value));
const dueCount=computed(()=>props.state.notes.filter(n=>noteIsDue(n,today.value)).length);
const current=computed(()=>providerOptions.find(item=>item.id===provider.value));
const configured=computed(()=>!!providerStates.value[provider.value]?.configured);
watch(provider,()=>{
  keyInput.value='';error.value='';
  modelInput.value=providerStates.value[provider.value]?.model||current.value.defaultModel;
  endpointInput.value=providerStates.value[provider.value]?.endpoint||'';
  remember.value=!!providerStates.value[provider.value]?.remember;
});
async function openConnection(){
  provider.value='zhipu';
  if(connectionElement.value){connectionElement.value.open=true;await nextTick();connectionElement.value.querySelector('input[type=password]')?.focus();}
}
async function refreshStatus(initial=false){
  const result=await window.studyflowDesktop?.aiStatus?.();
  if(result?.providers){
    if(initial&&!result.providers.zhipu?.configured){
      const existing=providerOptions.find(item=>result.providers[item.id]?.configured);
      if(existing)provider.value=existing.id;
    }
    providerStates.value=result.providers;canRemember.value=!!result.canRemember;modelInput.value=result.providers[provider.value]?.model||current.value.defaultModel;endpointInput.value=result.providers[provider.value]?.endpoint||'';remember.value=!!result.providers[provider.value]?.remember;}
}
onMounted(()=>{refreshStatus(true).catch(()=>{});});
async function configure(){
  error.value='';
  if(!props.desktop){error.value='请在 StudyFlow 应用中连接模型';return;}
  try{
    const result=await window.studyflowDesktop.configureAI({provider:provider.value,apiKey:keyInput.value,model:modelInput.value,endpoint:endpointInput.value,remember:remember.value});
    if(!result?.ok)throw new Error(result?.error||'配置失败');
    keyInput.value='';await refreshStatus();
  }catch(e){error.value=e.message;}
}
async function removeKey(){
  const result=await window.studyflowDesktop?.configureAI?.({provider:provider.value,clear:true});
  if(!result?.ok)return;
  keyInput.value='';await refreshStatus();
}
async function ask(text=question.value){
  const prompt=String(text||'').trim();
  if(!prompt||loading.value||!configured.value)return;
  error.value='';question.value='';loading.value=true;
  const selectedProvider=provider.value;
  const selectedTemplate=answerTemplate.value;
  const templateLabel=ANSWER_TEMPLATES.find(t=>t.id===selectedTemplate)?.label;
  const service=providerOptions.find(item=>item.id===selectedProvider)?.label||selectedProvider;
  messages.value.push({role:'you',content:prompt});
  try{
    const result=await window.studyflowDesktop.askAI({provider:selectedProvider,answerTemplate:selectedTemplate,question:prompt,includeContext:includeContext.value,context:includeContext.value?todaySummary(props.state,today.value):''});
    if(!result?.ok)throw new Error(result?.error||'AI 暂时不可用');
    messages.value.push({role:'ai',content:result.answer,service,question:prompt,templateLabel:selectedTemplate==='auto'?'学习回答':templateLabel});
  }catch(e){error.value=e.message;}finally{loading.value=false;}
}
const question=ref('');
</script>

<template>
  <div class="native-page ai-page">
    <header class="native-heading"><div><div class="eyebrow">学习工具 / AI</div><h1>学习助手</h1><p class="subtle">安排学习、复盘知识点，或直接开始今天的任务。</p></div></header>
    <div class="ai-columns">
      <section class="sf-panel ai-main-panel">
        <div class="panel-heading"><div><h3>学习对话</h3><p>计划拆解、知识复盘、学习节奏建议</p></div><span class="soft-pill">{{configured?`已连接 ${current.label}`:'当前服务未连接'}}</span></div>
        <div class="ai-chat-log" aria-live="polite"><div v-if="!messages.length" class="ai-empty"><span class="ai-empty-symbol">?</span><strong>还没有对话记录</strong><p>输入一道疑难题、复盘一个知识点，或请助手调整学习节奏。考试政策以官方信息为准。</p><button v-if="!configured" class="sf-button secondary" @click="openConnection">连接默认免费模型</button></div><div v-for="(msg,index) in messages" :key="index" class="ai-chat-item" :class="msg.role"><div class="ai-message-meta"><strong>{{msg.role==='you'?'我':msg.service}}</strong><span v-if="msg.role==='ai'">{{msg.templateLabel}}</span></div><StudyDocument v-if="msg.role==='ai'" class="ai-answer-document" :content="msg.content" :clean-decorations="true" /><p v-else>{{msg.content}}</p><button v-if="msg.role==='ai'" class="link-button answer-save" @click="emit('save-answer',{title:msg.question,content:documentText(msg.content)})">保存为笔记</button></div><p v-if="loading" class="subtle">正在获取回答…</p></div>
        <label class="native-field ai-answer-template">回答模板<select v-model="answerTemplate" :disabled="loading" aria-label="回答模板"><option v-for="item in ANSWER_TEMPLATES" :key="item.id" :value="item.id">{{item.label}}</option></select></label><div class="ai-suggestions"><button v-for="prompt in suggested" :key="prompt" class="ai-suggestion" :disabled="!configured||loading" @click="ask(prompt)">{{prompt}}</button></div>
        <form class="ai-input-row" @submit.prevent="ask()"><textarea v-model="question" rows="3" maxlength="2400" :disabled="!configured||loading" aria-label="学习问题" placeholder="输入你的学习问题…（最多 2400 字）"></textarea><button type="submit" class="sf-button primary" :disabled="!configured||!question.trim()||loading">{{loading?'思考中…':'发送问题 →'}}</button></form>
        <label class="native-check"><input v-model="includeContext" type="checkbox" :disabled="!configured">允许本次提问附带今日任务标题、完成数和学习时长摘要</label>
        <p v-if="error" class="form-error" role="alert">{{error}}</p>
      </section>
      <div class="panel-stack"><section class="sf-panel"><div class="panel-heading"><div><h3>离线学习建议</h3><p>根据今日任务和待复习错题生成</p></div><span class="soft-pill">无需网络</span></div><p class="ai-offline-advice">{{advice}}</p><div class="assistant-actions"><button v-if="nextTask" class="sf-button secondary" @click="emit('focus',nextTask.id)">专注：{{nextTask.title}}</button><button v-if="dueCount" class="sf-button secondary" @click="emit('review-due')">复习 {{dueCount}} 道错题</button><button class="link-button" @click="emit('create-note')">写复盘笔记</button></div></section>
        <details ref="connectionElement" class="sf-panel assistant-connection"><summary>模型连接 · {{configured?current.label:'未连接'}}</summary>
          <label class="native-field">选择服务商<select v-model="provider" :disabled="loading"><option v-for="item in providerOptions" :key="item.id" :value="item.id">{{item.label}}</option></select></label>
          <p v-if="provider==='zhipu'" class="setting-hint">预设 GLM-4.7-Flash，目前官方免费，受平台限流与政策约束。在智谱开放平台创建 API Key 后填入即可；不会自动切换到收费模型。</p>
          <template v-if="!configured"><label v-if="provider==='custom'" class="native-field">兼容接口地址（HTTPS）<input v-model="endpointInput" type="url" spellcheck="false" maxlength="360" placeholder="https://api.example.com/v1/chat/completions"></label><label class="native-field">{{current.label}} API Key<input v-model="keyInput" type="password" autocomplete="off" spellcheck="false" placeholder="输入所选服务商的 API Key"></label><label class="native-field">模型名称<input v-model="modelInput" :readonly="provider==='zhipu'" autocomplete="off" maxlength="70" :placeholder="current.defaultModel"></label><label v-if="canRemember" class="native-check"><input v-model="remember" type="checkbox">在本机安全记住密钥</label><button class="sf-button primary" :disabled="!desktop||loading" @click="configure">连接 {{current.label}}</button></template>
          <template v-else><p class="good-status">✓ 已连接 {{current.label}} · {{providerStates[provider]?.model}}</p><button class="sf-button secondary" :disabled="loading" @click="removeKey">清除当前服务商密钥</button></template>
          <p class="setting-hint">默认只保存在运行内存里；勾选后用系统安全存储保存到本机，不写入 SQLite、云同步或导出备份。自定义接口的 API Key 将发送至你填写的域名，请仅使用可信服务。模型调用可能单独计费；默认不附带学习摘要。</p>
        </details>
      </div>
    </div>
  </div>
</template>

<style>
.ai-message-meta{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:12px}.ai-message-meta>span{font-size:11px;line-height:1.6;background:var(--wash);color:var(--blue);padding:3px 8px;border-radius:4px}.ai-chat-item.ai{width:100%;box-sizing:border-box;padding:18px 20px}.ai-answer-document{margin-top:8px}.ai-answer-template{display:flex;flex-direction:row;align-items:center;gap:14px;flex-wrap:wrap;margin:18px 0 0}.ai-answer-template select{width:auto;min-width:150px}.ai-chat-log{max-height:560px}.ai-chat-item .answer-save{border-top:1px solid var(--line);padding-top:12px;display:block;width:100%;text-align:left}@media(max-width:640px){.ai-chat-item.ai{padding:16px}.ai-chat-log{max-height:none}.ai-answer-template select{flex:1}.ai-answer-document{font-size:15px}}
</style>
