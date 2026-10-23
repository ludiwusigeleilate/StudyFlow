<script setup>
import {computed,onBeforeUnmount,ref,watch} from 'vue';
import {localDay,shiftDay} from '../lib/planner.mjs';
import {planningPrompt,parseAIPlan,scheduleAIPlan} from '../lib/ai-planner.mjs';
const props=defineProps({state:{type:Object,required:true},workspaceKey:{type:Number,default:0},history:{type:Array,default:()=>[]}});
const emit=defineEmits(['apply','undo']);
const today=localDay(),startDate=ref(props.state.selectedDate>=today?props.state.selectedDate:today);
const endDate=ref(shiftDay(startDate.value,6)),goal=ref(''),progress=ref('');
const budget=ref(Math.max(30,Math.min(960,props.state.settings?.dailyBudget||120)));
const weekdays=ref([1,2,3,4,5,6,0]),windows=ref([{start:'19:00',end:'22:00'}]);
const linkedGoal=ref(''),useTimetable=ref(!!props.state.settings?.studyTimetable?.windows?.length);
watch(linkedGoal,id=>{const selected=props.state.goals?.find(g=>g.id===Number(id));if(selected){goal.value=selected.title+(selected.description?'：'+selected.description:'');progress.value=selected.chapters.map(c=>`${c.title}：${c.done?'已掌握':'待学习'}`).join('；').slice(0,1200);endDate.value=[shiftDay(startDate.value,6),selected.deadline].sort()[0];}});
const includeTitles=ref(false),busy=ref(false),committed=ref(false),error=ref(''),result=ref('');
const provider=ref('zhipu'),statuses=ref({}),apiKey=ref(''),remember=ref(false),canRemember=ref(false);
const providers=[['zhipu','智谱'],['openai','OpenAI'],['deepseek','DeepSeek'],['qwen','通义千问'],['custom','自定义接口']];
const configured=computed(()=>!!statuses.value[provider.value]?.configured);
const maxEnd=computed(()=>{try{return shiftDay(startDate.value||today,13);}catch{return '';}});
const connectionBusy=ref(false);let request=0,alive=true;
const draft=ref(null),draftRows=ref([]),previewRevision=ref(0);
const preview=computed(()=>{
  previewRevision.value;
  if(!draft.value)return null;
  try{
    const tasks=draftRows.value.filter(row=>row.selected).map(({selected,...task})=>task);
    const answer=JSON.stringify({summary:draft.value.summary,tasks});
    return {...scheduleAIPlan(answer,draft.value.input,props.state),answer};
  }catch(e){return {error:e.message,created:[]};}
});
const dailyTotals=computed(()=>Object.entries((preview.value?.created||[]).reduce((days,t)=>{days[t.due]=(days[t.due]||0)+t.minutes;return days;},{})));
watch(()=>JSON.stringify([goal.value,progress.value,startDate.value,endDate.value,budget.value,weekdays.value,windows.value,linkedGoal.value,useTimetable.value,includeTitles.value,provider.value]),()=>{
  if(committed.value&&busy.value)return;
  request++;busy.value=false;draft.value=null;result.value='';
});
async function refresh(){
  try{
    const status=await window.studyflowDesktop?.aiStatus?.();
    if(!alive)return;
    statuses.value=status?.providers||{};canRemember.value=!!status?.canRemember;
    if(!configured.value)provider.value=providers.find(([id])=>statuses.value[id]?.configured)?.[0]||'zhipu';
  }catch{error.value='无法读取模型连接，请重试';}
}
refresh();
watch(provider,()=>{apiKey.value='';error.value='';});
watch(()=>props.workspaceKey,()=>{cancel();result.value='';});
function cancel(){if(committed.value&&busy.value)return;request++;busy.value=false;draft.value=null;error.value='已取消本次生成或预览，未添加任务';}
onBeforeUnmount(()=>{alive=false;request++;apiKey.value='';});
async function connect(){
  if(connectionBusy.value)return;
  connectionBusy.value=true;error.value='';
  try{
    const response=await window.studyflowDesktop?.configureAI?.({provider:provider.value,apiKey:apiKey.value,remember:remember.value});
    if(!alive)return;
    if(!response?.ok)throw new Error(response?.error||'请在 StudyFlow 应用中连接模型');
    apiKey.value='';await refresh();
  }catch(e){if(alive)error.value=e.message;}finally{connectionBusy.value=false;}
}
async function generate(){
  if(busy.value||!configured.value)return;
  error.value='';result.value='';draft.value=null;
  let input,prompt;
  try{
    input={goalId:linkedGoal.value?Number(linkedGoal.value):null,useTimetable:useTimetable.value,goal:goal.value,progress:progress.value,startDate:startDate.value,endDate:endDate.value,budget:Number(budget.value),weekdays:[...weekdays.value],windows:windows.value.map(w=>({...w})),includeTitles:includeTitles.value};
    prompt=planningPrompt(input,props.state);
  }catch(e){error.value=e.message;return;}
  busy.value=true;committed.value=false;const token=++request,scope=props.workspaceKey;
  const current=()=>alive&&request===token&&scope===props.workspaceKey;
  try{
    const response=await window.studyflowDesktop.askAI({provider:provider.value,purpose:'plan',question:prompt.question});
    if(!current())return;
    if(!response?.ok)throw new Error(response?.error||'AI 规划失败');
    const rules=planningPrompt(input,props.state).rules;
    const parsed=parseAIPlan(response.answer,rules.linkedGoal?[rules.linkedGoal.subject]:promptSubjects(prompt),rules.days.length);
    draftRows.value=parsed.tasks.map(task=>({...task,selected:true}));
    draft.value={input,scope,token,summary:parsed.summary};
  }catch(e){if(current())error.value=e.message;}finally{if(current())busy.value=false;}
}
function promptSubjects(prompt){return JSON.parse(prompt.question).subjects;}
async function confirmPreview(){
  if(busy.value||!draft.value||preview.value?.error)return;
  const currentDraft=draft.value,proposal=preview.value;
  const current=()=>alive&&request===currentDraft.token&&props.workspaceKey===currentDraft.scope;
  busy.value=true;committed.value=false;error.value='';
  try{
    await new Promise(resolve=>emit('apply',{answer:proposal.answer,input:currentDraft.input,scope:currentDraft.scope,
      expected:proposal.created.map(({id,...task})=>task),isCurrent:current,onCommit:()=>{committed.value=true;},
      done:response=>{if(current()){if(response.error){error.value=response.error;previewRevision.value++;}else{result.value=response.message;draft.value=null;}}resolve();}}));
  }finally{if(current())busy.value=false;}
}
</script>
<template>
  <details class="sf-panel ai-planner" @toggle="event=>{if(!event.target.open&&busy)cancel();}">
    <summary><span><strong>AI 规划</strong><small>描述目标，预览后确认加入日程</small></span><span class="soft-pill">智能安排</span></summary>
    <form @submit.prevent="generate">
      <fieldset :disabled="busy||connectionBusy">
        <label v-if="state.goals?.length" class="native-field">关联长期目标<select v-model="linkedGoal" aria-label="关联长期目标"><option value="">不关联目标</option><option v-for="item in state.goals" :key="item.id" :value="item.id">{{item.title}}</option></select></label><label v-if="state.settings?.studyTimetable?.windows?.length" class="native-check"><input v-model="useTimetable" type="checkbox">使用常用时间表，按星期安排并避开固定占用</label><label class="native-field">学习目标<textarea v-model="goal" rows="3" maxlength="1200" required placeholder="例如：两周内复习完数据结构的树和图，每天做题并安排复习。长期目标会先规划本阶段。"></textarea></label>
        <label class="native-field">当前进度与学习资料<textarea v-model="progress" rows="2" maxlength="1200" placeholder="例如：已学完二叉树，图论还没开始；使用自己的讲义。可填写薄弱点和偏好。"></textarea></label>
        <div class="planner-grid"><label class="native-field">规划开始<input v-model="startDate" type="date" :min="today" required></label><label class="native-field">本阶段截止<input v-model="endDate" type="date" :min="startDate" :max="maxEnd" required></label><label class="native-field">每日总学习上限（分钟）<input v-model="budget" type="number" min="30" max="960" step="5" required></label></div>
        <p class="setting-hint">每次安排 1–14 天、最多 30 项任务。已有任务计入每日上限；每段任务之间留出 10 分钟休息。目标较大时先安排一个阶段，不代表完成整个目标。</p>
        <div class="planner-weekdays" role="group" aria-label="学习日"><label v-for="[day,label] in [[1,'一'],[2,'二'],[3,'三'],[4,'四'],[5,'五'],[6,'六'],[0,'日']]" :key="day"><input v-model="weekdays" type="checkbox" :value="day">周{{label}}</label></div>
        <p v-if="useTimetable" class="setting-hint">实际可排时段以「学习成长 → 常用时间表」为准，下方临时时段仅在关闭常用时间表后使用。</p><div v-for="(window,index) in windows" :key="index" class="planner-window"><label class="native-field">可用开始 {{index+1}}<input v-model="window.start" type="time" required></label><span>至</span><label class="native-field">可用结束 {{index+1}}<input v-model="window.end" type="time" required></label><button v-if="windows.length>1" type="button" class="link-button" :aria-label="`移除时段 ${index+1}`" @click="windows.splice(index,1)">移除</button></div>
        <button v-if="windows.length<3" type="button" class="link-button" @click="windows.push({start:'08:00',end:'12:00'})">＋ 添加可用时段</button>
        <label class="native-field">规划模型<select v-model="provider"><option v-for="[id,label] in providers" :key="id" :value="id">{{label}}{{statuses[id]?.configured?' · 已连接':''}}</option></select></label>
        <div v-if="!configured" class="planner-connection">
          <template v-if="provider==='zhipu'"><p class="setting-hint">使用与学习助手相同的模型连接。输入智谱 API Key 即可使用预设模型；其他模型和自定义接口请先在学习助手中配置。</p><label class="native-field">智谱 API Key<input v-model="apiKey" type="password" autocomplete="off" spellcheck="false"></label><label v-if="canRemember" class="native-check"><input v-model="remember" type="checkbox">在本机安全记住密钥</label><button type="button" class="sf-button secondary" :disabled="!apiKey.trim()" @click="connect">连接模型</button></template>
          <p v-else class="setting-hint">请先到「学习助手 → 模型连接」配置所选服务，然后回到计划页。</p>
          <button type="button" class="link-button" @click="refresh">刷新连接状态</button>
        </div>
        <label class="native-check"><input v-model="includeTitles" type="checkbox">额外发送本阶段已有任务标题、科目和完成状态（最多 60 项）</label>
        <p class="setting-hint">点击后将目标、进度、科目名称、日期及空闲时段发送给所选模型。默认不发送已有任务标题、笔记、账号信息。调用可能按服务商规则计费；预览确认后才保存日程。</p>
        <button type="submit" class="sf-button primary" :disabled="!configured||!goal.trim()">{{busy?'正在规划并检查日程…':'生成 AI 计划预览'}}</button>
      </fieldset>
      <button v-if="busy" type="button" class="link-button" :disabled="committed" @click="cancel">{{committed?'正在保存日程…':'取消本次生成'}}</button>
      <p v-if="error" class="form-error" role="alert">{{error}}</p>
      <p v-if="result" class="good-status" role="status">{{result}}</p>
    </form>
    <section v-if="draft" class="planner-preview" role="region" aria-label="AI 计划预览" :aria-busy="busy">
      <h3>计划预览 · 尚未保存</h3><p class="subtle">{{draft.summary}}</p>
      <p class="setting-hint">勾选要加入的任务，可修改标题、说明和时长。排程会随修改和当前日程重新计算。</p>
      <fieldset :disabled="busy">
        <div v-for="(row,index) in draftRows" :key="index" class="planner-preview-row">
          <label class="native-check"><input v-model="row.selected" type="checkbox" :aria-label="`加入任务 ${index+1}`">{{row.subject}}</label>
          <label class="native-field">任务 {{index+1}} 名称<input v-model="row.title" maxlength="60"></label>
          <label class="native-field">任务 {{index+1}} 时长（分钟）<input v-model.number="row.minutes" type="number" min="15" max="90" step="5"></label>
          <label class="native-field preview-description">任务 {{index+1}} 说明<textarea v-model="row.description" rows="2" maxlength="800"></textarea></label>
        </div>
        <p v-if="preview.error" class="form-error" role="alert">{{preview.error}}</p>
        <template v-else><div v-for="task in preview.created" :key="task.id" class="preview-row"><span>{{task.due}} {{task.start}}–{{task.end}}</span><strong>{{task.title}}</strong></div><p class="setting-hint">新增学习量：<span v-for="[date,minutes] in dailyTotals" :key="date">{{date}} · {{minutes}} 分钟　</span></p></template>
        <div class="dialog-actions"><button type="button" class="sf-button secondary" @click="cancel">取消预览</button><button type="button" class="sf-button primary" :disabled="!!preview.error" @click="confirmPreview">确认加入 {{preview.created.length}} 项任务</button></div>
      </fieldset>
    </section>
    <div v-if="history.length" class="planner-result"><strong>最近添加：{{history.at(-1).count}} 项 · {{history.at(-1).range}}</strong><p>{{history.at(-1).summary}}</p><button type="button" class="sf-button secondary" :disabled="busy" @click="emit('undo')">撤销上次 AI 添加</button><p class="setting-hint">本次运行内可撤销。已修改、完成或开始专注的任务会保留。</p></div>
  </details>
</template>
<style scoped>
.planner-preview{margin-top:20px;border-top:1px solid var(--line);padding-top:18px}.planner-preview fieldset{border:0;margin:0;padding:0;min-width:0}.planner-preview-row{display:grid;grid-template-columns:minmax(70px,.5fr) minmax(0,2fr) minmax(110px,1fr);gap:12px;padding:14px 0;border-bottom:1px solid var(--line)}.preview-description{grid-column:1/-1}.planner-preview input{width:100%;min-width:0}.planner-preview input[type=checkbox]{width:18px}.planner-preview .preview-row{flex-wrap:wrap;overflow-wrap:anywhere}@media(max-width:640px){.planner-preview-row{grid-template-columns:1fr}.preview-description{grid-column:auto}.planner-preview .dialog-actions{flex-wrap:wrap}}
.ai-planner textarea{width:100%;padding:11px 12px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);font:inherit;font-size:13px;line-height:1.7}.ai-planner textarea:focus{border-color:var(--blue)}.planner-weekdays label{min-height:36px;cursor:pointer}.planner-weekdays input{width:18px;height:18px;accent-color:var(--blue)}@media(max-width:640px){.ai-planner textarea{font-size:16px}.planner-weekdays{gap:8px 14px}}
.ai-planner{margin-bottom:20px}.ai-planner>summary{display:flex;align-items:center;justify-content:space-between;gap:12px;cursor:pointer;list-style:none}.ai-planner>summary span:first-child{display:grid;gap:5px}.ai-planner small{color:var(--muted)}.ai-planner form{margin-top:18px}.ai-planner fieldset{border:0;padding:0;margin:0;min-width:0}.ai-planner textarea{resize:vertical;min-height:72px}.planner-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.planner-weekdays{display:flex;flex-wrap:wrap;gap:14px;margin:16px 0}.planner-weekdays label{display:flex;align-items:center;gap:5px}.planner-window{display:flex;align-items:center;gap:12px}.planner-window .native-field{min-width:0;flex:1}.planner-window input{width:100%;min-width:0}.planner-result{border-top:1px solid var(--line);margin-top:18px;padding-top:18px;overflow-wrap:anywhere}.planner-result p{white-space:pre-wrap}.planner-connection{padding:12px;background:var(--surface-soft);border-radius:10px;margin-bottom:12px}.ai-planner .link-button{margin:8px 0}.ai-planner .native-check{margin:16px 0}.ai-planner input,.ai-planner textarea,.ai-planner select{box-sizing:border-box;max-width:100%}@media(max-width:640px){.planner-grid{grid-template-columns:1fr}.ai-planner>summary .soft-pill{display:none}.planner-window{gap:8px}.planner-window .native-field{font-size:12px}}
</style>
