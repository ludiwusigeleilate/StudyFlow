<script setup>
import {isTaskActive,taskOccursOn,taskBlocks,taskTimingState,remainingOnDay,taskDayView} from '../lib/task-schedule.mjs';
import {taskCategoryLabel} from '../lib/task-details.mjs';
import AppIcon from '../components/AppIcon.vue';
import AgentSkillMenu from '../components/AgentSkillMenu.vue';
import {resolveAgentSkill,skillExample} from '../lib/agent-skills.mjs';
import DailyQuote from '../components/DailyQuote.vue';
import StudyScenery from '../components/StudyScenery.vue';
import {daysUntilExam} from '../lib/exam.mjs';
import {PREFERENCE_LABELS} from '../lib/agent-preferences.mjs';
import {scheduleVersion} from '../lib/plan-history.mjs';
import {runAgentTool,agentToolForAction} from '../lib/agent-tools.mjs';
import {previewWriteTool} from '../lib/agent-write-tools.mjs';
import {validateWriteToolScope} from '../lib/agent-tool-scope.mjs';
import {agentPlanInput} from '../lib/agent-core.mjs';
import {planningPrompt,scheduleAIPlan} from '../lib/ai-planner.mjs';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import {useToday} from '../lib/day-clock.mjs';
import StudyDocument from '../components/StudyDocument.vue';
import NoteImages from '../components/NoteImages.vue';
import NoteAIOrganizer from '../components/NoteAIOrganizer.vue';
import {noteOrganizationPrompt,parseOrganizedNote,noteIsDue} from '../lib/notes.mjs';
import {getSubjects} from '../lib/subjects.mjs';
import {subjectsInLearningRequest} from '../lib/learning-profile.mjs';
import {shiftDay} from '../lib/planner.mjs';
import {prepareNoteImage} from '../lib/note-images.mjs';
import {buildAssistantQuestion,serializeAssistantQuestion,describeAssistantContext,parseAssistantAnswer,previewAssistantActions,previewAgentSchedule,revalidateAssistantProposal,selectScheduleConflictCandidate,refineScheduleSelection,overrideScheduleChange,describeScheduleStateChange} from '../lib/assistant-actions.mjs';

import {documentText} from '../lib/study-document.mjs';
const props=defineProps({state:{type:Object,required:true},desktop:{type:Boolean,default:false},workspaceKey:{type:Number,default:0},agentWorkspaceId:{type:String,default:'guest'},canUndo:Boolean,canUndoPlan:Boolean,entry:Object,active:{type:Boolean,default:true}});
const emit=defineEmits(['create','connect','focus','review-due','review-stats','create-note','save-answer','save-organized-note','read-organized-note','apply-actions','undo-actions','apply-plan','undo-plan','navigate','learning-profile','agent-settings','guide','apply-tool','tool-runs']);
const today=useToday();
const providerOptions=[
  {id:'openai',label:'OpenAI',defaultModel:'gpt-4.1-mini'},
  {id:'deepseek',label:'DeepSeek',defaultModel:'deepseek-flash'},
  {id:'qwen',label:'通义千问（百炼）',defaultModel:'qwen-plus'},
  {id:'custom',label:'其他兼容接口',defaultModel:'custom-model'},
];
const provider=ref('deepseek');
const providerStates=ref({});
const includeContext=ref(true);
const webSearch=ref(props.state.settings?.agentWebSearch!==false);
const loading=ref(false);
const error=ref('');
const messages=ref([]);
const question=ref(''),images=ref([]),preparingImages=ref(false),applying=ref(false),committed=ref(false),resultMessage=ref('');
const draft=shallowRef(null);let request=0,alive=true;
const planDraft=shallowRef(null),toolDraft=shallowRef(null),phase=ref(''),composer=ref(null),pendingEntry=ref(null);
const chatLog=ref(null),retryTurn=shallowRef(null),reviseDraft=ref(false);
const conversationRefs=shallowRef({lastQuery:null,lastExecuted:null});
const MAX_VISIBLE_AGENT_MESSAGES=60;
function appendMessage(message){messages.value.push(message);if(messages.value.length>MAX_VISIBLE_AGENT_MESSAGES)messages.value.splice(0,messages.value.length-MAX_VISIBLE_AGENT_MESSAGES);return message;}
let agentGraph=null,agentGraphWorkspace='',graphTurnRuntime=null;
const graphCommitCallbacks=new Map();
const activeDraft=computed(()=>draft.value||planDraft.value||toolDraft.value);
const planDisplayBasis=basis=>basis&&{reviewTopics:basis.reviewTopics,rules:basis.rules,profile:basis.profile,recentStudy:basis.recentStudy,preparation:basis.preparation,capacity:basis.capacity};
const previewOpen=ref(false),previewClose=ref(null),previewReopen=ref(null);
watch(previewClose,button=>{
  if(button)button.focus({preventScroll:true});
  else previewReopen.value?.focus();
},{flush:'post'});
const displayChanges=computed(()=>draft.value?.fullProposal?.changes||draft.value?.proposal.changes||[]);
const selectedChangeSet=computed(()=>new Set((draft.value?.proposal.changes||[]).map(change=>change.id)));
const groupedChanges=computed(()=>{
  const groups=new Map();
  for(const change of displayChanges.value){const date=change.after?.due||'未安排';if(!groups.has(date))groups.set(date,[]);groups.get(date).push(change);}
  return [...groups].sort(([left],[right])=>left.localeCompare(right)).map(([date,items])=>({date,items}));
});
const draftCount=computed(()=>planDraft.value?.preview.created.length||toolDraft.value?.proposal.changes?.length||displayChanges.value.length||draft.value?.proposal.conflicts?.length||1);
watch(activeDraft,value=>{if(value)previewOpen.value=true;});
const expiredDraft=computed(()=>{
  const version=activeDraft.value?.baseScheduleVersion||activeDraft.value?.proposal?.baseScheduleVersion;
  const profile=planDraft.value?.profileBaseline;
  return (!!version&&version!==scheduleVersion(props.state))||(profile!==undefined&&profile!==JSON.stringify(props.state.settings?.learningProfile||{}));
});
const moveEdit=ref(null);
const editingChangeId=ref(null),changeEdit=ref({date:'',start:'',end:''}),changeEditError=ref('');
const noteDraft=shallowRef(null);
let activeRequestId=null;
const editingPlan=ref(null),planEditError=ref('');
watch(planDraft,()=>{editingPlan.value=null;planEditError.value='';});
function editPlan(){
  editingPlan.value=planDays.value.flatMap(([,tasks])=>tasks.map(t=>({
    selected:true,title:t.title,subject:t.subject,description:t.description,minutes:t.minutes,date:t.due,
    ...(t.chapterLink?{chapterLink:{book:t.chapterLink.book,chapter:t.chapterLink.chapter}}:{})
  })));
}
async function recalculatePlan(){
  const pending=planDraft.value;
  if(!pending||expiredDraft.value||busy.value)return;
  applying.value=true;
  try{
    const {input}=pending;
    const tasks=editingPlan.value.filter(t=>t.selected).map(({date,selected,...t})=>{
      if(!date||date<input.startDate||date>input.endDate)throw Error('请选择计划范围内的日期');
      return {...t,dayOffset:(Date.parse(date)-Date.parse(input.startDate))/86400000};
    }).sort((a,b)=>a.dayOffset-b.dayOffset);
    if(!tasks.length)throw Error('请至少选一项任务');
    const answer=JSON.stringify({summary:'已按勾选和修改重新排程，请核对实际时段。',tasks});
    const plannedAt=Date.now(),preview=scheduleAIPlan(answer,input,props.state,new Date(plannedAt));
    if(pending.threadId){
      const graph=await getStudyAgentGraph(),config=graph.configFor(pending.threadId);
      const snapshot=await graph.getState(config);
      if(planDraft.value!==pending||!snapshot.values?.proposal)throw Error('预览已失效，请重新生成');
      await graph.updateState(config,{proposal:{...snapshot.values.proposal,planAnswer:answer}});
    }
    if(planDraft.value===pending)planDraft.value={...pending,answer,preview,plannedAt};
  }catch(e){planEditError.value=e.message;}finally{applying.value=false;}
}
const planDays=computed(()=>{
  const days=new Map();
  for(const [index,task] of (planDraft.value?.preview.created||[]).entries()){
    if(!days.has(task.due))days.set(task.due,[]);
    days.get(task.due).push({...task,chapterLink:planDraft.value.preview.chapterLinks.find(link=>link.index===index)});
  }
  return [...days.entries()].sort(([a],[b])=>a.localeCompare(b));
});
const planConditions=computed(()=>{
  const basis=planDraft.value?.basis;
  if(!basis)return null;
  const {rules,profile,recentStudy,preparation,capacity}=basis;
  return {reviewTopics:basis.reviewTopics,subjects:rules.subjects,weekdays:rules.weekdays,restDates:rules.restDates,
    courses:profile.courses,score:profile.score,school:profile.school,major:profile.major,preferences:profile.preferences,recentStudy,preparation,capacity};
});
const focusPreviewTask=computed(()=>{
  const action=toolDraft.value?.proposal.focusAction;
  return action?props.state.tasks.find(task=>task.id===action.taskId):null;
});
const todayTasks=computed(()=>props.state.tasks.filter(t=>taskOccursOn(t,today.value)&&(isTaskActive(t)||t.done)).sort((a,b)=>Number(a.done)-Number(b.done)||(taskDayView(a,today.value).start||'99').localeCompare(taskDayView(b,today.value).start||'99')));
const dueReviews=computed(()=>props.state.notes.filter(n=>noteIsDue(n,today.value)).map(n=>n.id));
const doneToday=computed(()=>todayTasks.value.filter(t=>t.done).length);
const overdue=computed(()=>props.state.tasks.filter(t=>taskTimingState(t,today.value)==='overdue').length);
const examEnabled=computed(()=>props.state.settings?.examToolsEnabled===true);
const examDays=computed(()=>examEnabled.value?daysUntilExam(props.state.examDate,today.value):null);
watch([question,composer],()=>{
  const input=composer.value;
  if(!input)return;
  input.style.height='auto';
  if(question.value)input.style.height=input.scrollHeight+'px';
},{flush:'post'});
function prepare(prompt){if(busy.value)return;reviseDraft.value=false;retryTurn.value=null;question.value=prompt;nextTick(()=>composer.value?.focus());}
function revise(){reviseDraft.value=true;nextTick(()=>composer.value?.focus());}
function revisePreview(){previewOpen.value=false;revise();}
function startTopic(){invalidate();messages.value=[];images.value=[];noteDraft.value=null;question.value='';error.value='';conversationRefs.value={lastQuery:null,lastExecuted:null};nextTick(()=>composer.value?.focus());}
watch([()=>props.active,()=>messages.value.length,activeDraft,noteDraft,moveEdit,retryTurn],()=>{if(chatLog.value)chatLog.value.scrollTop=chatLog.value.scrollHeight;},{flush:'post'});
watch(()=>props.entry,entry=>{if(!entry?.prompt)return;if(busy.value)pendingEntry.value=entry;else prepare(entry.prompt);});
const busy=computed(()=>loading.value||applying.value||preparingImages.value);
const imagePicker=ref(null);
function routePrompt(text,hasImages){
  const normalized=text.trim();
  if(!normalized.startsWith('/'))return {skill:null,request:normalized,explicit:false};
  return resolveAgentSkill(hasImages&&/^\/(?:整理|organize-notes|课表|timetable)$/i.test(normalized)?normalized+' 请处理附件':normalized,{hasImages});
}
const selectedSkill=computed(()=>{try{return routePrompt(question.value,!!images.value.length);}catch{return null;}});
function previewTime(task){
  const blocks=taskBlocks(task);
  return blocks.length?blocks.map(b=>b.date+' '+b.start+'–'+b.end).join('、'):task.due+' 未固定时段';
}
function pendingDraftContext(pending){
  if(!pending)return undefined;
  const taskSummary=task=>({id:task.id,title:task.title,category:task.category||taskCategoryLabel(task),subject:task.subject,due:task.due,minutes:task.minutes,start:task.start||'',end:task.end||'',status:task.status||'pending'});
  if(planDraft.value===pending)return {kind:'plan',original:pending.original,goal:pending.input.goal,startDate:pending.input.startDate,endDate:pending.input.endDate,summary:pending.preview.summary,tasks:pending.preview.created.map(taskSummary)};
  if(toolDraft.value===pending)return {kind:'tool',name:pending.proposal.request.name,args:pending.proposal.request.args,changes:(pending.proposal.changes||[]).map(change=>({id:change.id,title:change.after?.title||change.before?.title,before:change.before&&taskSummary(change.before),after:change.after&&taskSummary(change.after)}))};
  return {kind:'schedule',actions:pending.proposal.actions,changes:(pending.proposal.changes||[]).map(change=>({id:change.id,title:change.before?.title,subject:change.before?.subject||change.after?.subject,before:{due:change.before?.due,start:change.before?.start||'',end:change.before?.end||'',minutes:change.before?.minutes},after:{due:change.after?.due,start:change.after?.start||'',end:change.after?.end||'',minutes:change.after?.minutes}})),...(pending.proposal.timetable?{timetable:{before:pending.proposal.timetable.before,after:pending.proposal.timetable.after}}:{})};
}
function internalPendingDraft(pending){
  if(!pending)return null;
  if(planDraft.value===pending)return {kind:'plan',goal:pending.input.goal,startDate:pending.input.startDate,endDate:pending.input.endDate,tasks:pending.preview.created};
  if(toolDraft.value===pending)return {kind:'tool',name:pending.proposal.request.name,args:pending.proposal.request.args,changes:pending.proposal.changes||[]};
  return {kind:'schedule',actions:pending.proposal.actions||[],changes:pending.proposal.changes||[],timetable:pending.proposal.timetable||null};
}
function draftBaseline(state){
  return {tasks:JSON.parse(JSON.stringify(state.tasks||[])),settings:{studyTimetable:state.settings?.studyTimetable?JSON.parse(JSON.stringify(state.settings.studyTimetable)):null},events:JSON.parse(JSON.stringify(state.events||[]))};
}
function queryReference(results,requestText){
  const slim=item=>item&&typeof item==='object'?Object.fromEntries(['id','taskId','title','subject','due','start','end','minutes','date','timingState','status','done'].filter(key=>item[key]!==undefined).map(key=>[key,item[key]])):item;
  const tools=results.map(result=>{
    const base={tool:result.tool,args:result.args||{},ok:result.ok===true};
    if(!result.ok)return {...base,error:String(result.error||'').slice(0,300)};
    const data=result.data||{};
    const tasks=result.tool==='list_tasks'?data.items:result.tool==='get_schedule'?data.tasks:null;
    if(tasks?.length>200)return {...base,matchedCount:tasks.length,taskIds:tasks.map(task=>task.id)};
    if(Array.isArray(data.items))return {...base,matchedCount:data.matchedCount??data.items.length,items:data.items.slice(0,200).map(slim)};
    if(Array.isArray(data.tasks))return {...base,matchedCount:data.matchedCount??data.tasks.length,items:data.tasks.slice(0,200).map(slim)};
    if(Array.isArray(data.events))return {...base,events:data.events.slice(0,100).map(slim)};
    if(Array.isArray(data.windows))return {...base,windows:data.windows.slice(0,30)};
    if(Array.isArray(data.days))return {...base,days:data.days.slice(0,14).map(day=>({date:day.date,remaining:day.remaining,enabled:day.enabled}))};
    return {...base,...(data.recentStudy?{summary:data.recentStudy}:{}),...(Array.isArray(data.assignments)?{assignments:data.assignments.slice(0,50).map(slim)}:{})};
  });
  return {request:requestText.slice(0,500),tools};
}
function executedReference(proposal,kind){
  const changes=(proposal.changes||[]).map(change=>({id:change.id,title:change.after?.title||change.before?.title,before:change.before&&{due:change.before.due,start:change.before.start||'',end:change.before.end||'',minutes:change.before.minutes},after:change.after&&{due:change.after.due,start:change.after.start||'',end:change.after.end||'',minutes:change.after.minutes}}));
  return {kind,changes,...(proposal.timetable?{timetableChanged:true}:{}),...(proposal.request?{tool:proposal.request.name}:{})};
}
function modelReferences(pending){
  const references={};
  if(pending)references.pendingDraft=pendingDraftContext(pending);
  if(conversationRefs.value.lastQuery)references.lastQuery=conversationRefs.value.lastQuery;
  if(conversationRefs.value.lastExecuted)references.lastExecuted=conversationRefs.value.lastExecuted;
  return Object.keys(references).length?references:null;
}
function chooseSkill(skill,example=false){prepare(example?skillExample(skill.id,today.value):`/${skill.command} `);}
const toolFieldLabels={title:'任务名称',subject:'科目',minutes:'预计分钟',priority:'优先级',due:'安排日期',start:'开始时间',end:'结束时间',description:'任务说明',deadline:'截止日期',dependsOn:'前置任务',remainingMinutes:'剩余分钟',completionCriteria:'完成标准',done:'完成状态',status:'任务状态',scheduleBlocks:'分段学习安排'};
const repeatRuleLabels={daily:'每天',weekdays:'每个工作日',weekly:'每周'};
function toolValue(key,value){if(key==='scheduleBlocks')return value?.map(b=>`${b.date} ${b.start}–${b.end}`).join('；')||'未安排分段';if(key==='status')return ({pending:'待完成',paused:'暂停',skipped:'跳过',done:'已完成'})[value]||'待完成';if(key==='dependsOn')return value?.map(id=>props.state.tasks.find(task=>task.id===id)?.title||'范围外任务').join('、')||'无';if(key==='done')return value?'已完成':'待完成';return value===undefined||value===null||value===''?'未设置':String(value);}
const deletion=computed(()=>toolDraft.value?.proposal.request.name==='delete_overdue_tasks'?toolDraft.value.proposal:null);
const cleanupPage=ref(0),cleanupSize=40;
watch(deletion,()=>{cleanupPage.value=0;});
function cleanupRows(items){return items.slice(cleanupPage.value*cleanupSize,(cleanupPage.value+1)*cleanupSize);}
const toolFieldChanges=computed(()=>{if(!toolDraft.value)return [];const args=toolDraft.value.proposal.request.args,before=props.state.tasks.find(task=>task.id===args.taskId)||{};return Object.entries(args.values||(typeof args.done==='boolean'?{done:args.done}:args.status?{status:args.status}:{})).filter(([key,value])=>JSON.stringify(before[key])!==JSON.stringify(value)).map(([key,value])=>({key,label:toolFieldLabels[key]||key,before:toolValue(key,before[key]),after:toolValue(key,value)}));});
watch(busy,value=>{if(!value&&pendingEntry.value){const entry=pendingEntry.value;pendingEntry.value=null;prepare(entry.prompt);}});
const assistantHistory=()=>messages.value.filter(m=>!m.preferenceTurn).map(m=>({role:m.role==='you'?'user':'assistant',content:(m.contextRequest||m.content)+(m.actionStatus?`\n[调整状态：${m.actionStatus}]`:'')}));
const memoryAgentCheckpoints=new Map();
function checkpointStorage(workspaceId){
  const bridge=window.studyflowDesktop;
  if(['agentCheckpointGet','agentCheckpointPut','agentCheckpointList','agentCheckpointDelete'].every(name=>typeof bridge?.[name]==='function'))return {
    async get(threadId){const result=await bridge.agentCheckpointGet(threadId,workspaceId);if(!result?.ok)throw Error(result?.error||'读取智能体检查点失败');return result.record||null;},
    async put(threadId,record){const result=await bridge.agentCheckpointPut(threadId,workspaceId,record);if(!result?.ok)throw Error(result?.error||'保存智能体检查点失败');},
    async list(){const result=await bridge.agentCheckpointList(workspaceId);if(!result?.ok)throw Error(result?.error||'读取待确认操作失败');return result.items||[];},
    async delete(threadId){const result=await bridge.agentCheckpointDelete(threadId,workspaceId);if(!result?.ok)throw Error(result?.error||'清理智能体检查点失败');},
  };
  return {
    get:async threadId=>memoryAgentCheckpoints.get(`${workspaceId}:${threadId}`)||null,
    put:async(threadId,record)=>memoryAgentCheckpoints.set(`${workspaceId}:${threadId}`,record),
    list:async()=>[...memoryAgentCheckpoints.entries()].filter(([key])=>key.startsWith(`${workspaceId}:`)).map(([key,value])=>({threadId:key.slice(workspaceId.length+1),...value})),
    delete:async threadId=>memoryAgentCheckpoints.delete(`${workspaceId}:${threadId}`),
  };
}
function prepareAgentProposal(parsed,turn){
  const action=parsed.actions[0],state=props.state;
  if(parsed.actions.some(item=>!agentToolForAction(item)))throw Error('请使用已注册工具和对应的动作格式');
  if(action?.type==='tool'){
    if(action.tool==='organize_notes'){
      if(Object.keys(action.args||{}).length)throw Error('整理笔记的参数应为空对象');
    }else{
      validateWriteToolScope(action,turn.learning);
      turn.preview=previewWriteTool(state,{name:action.tool,args:action.args,requestId:crypto.randomUUID(),idempotencyKey:crypto.randomUUID(),workspaceId:String(props.workspaceKey)},{workspaceId:String(props.workspaceKey)});
    }
  }else if(action?.type==='create_plan'){
    agentPlanInput(action,state,new Date(),turn.prompt);
  }else{
    const timetable=parsed.actions.find(item=>item.type==='update_timetable');
    if(timetable&&/单\s*双周|仅单周|仅双周|每逢[单双]周|[单双]周(?:上课|有课)|隔周/.test(turn.prompt)&&!timetable.windows?.some(w=>['odd','even'].includes(w.weekPattern)))throw Error('请核对单双周课程、第一周周一和学期结束日期');
    const preview=previewAgentSchedule(state,parsed,turn.learning,new Date(),{pendingDraft:turn.pendingDraft});
    turn.preview=freeze(preview);
    // Keep the complete preview (counts, conflicts, overlay metadata) in the
    // checkpoint so restart and confirmation compare the exact same snapshot.
    return preview;
  }
  return parsed;
}
function currentTurn(runId){
  const turn=graphTurnRuntime;
  if(!turn||turn.id!==runId||!turn.current())throw Error('账号、页面或输入已变化，本轮没有应用');
  return turn;
}
async function getStudyAgentGraph(){
  const workspaceId=props.agentWorkspaceId||'guest';
  if(agentGraph&&agentGraphWorkspace===workspaceId)return agentGraph;
  const [{createStudyAgentGraph},{createAgentCheckpointSaver}]=await Promise.all([
    import('../lib/agent-graph.mjs'),import('../lib/agent-checkpoint.mjs')
  ]);
  if(!alive||workspaceId!==(props.agentWorkspaceId||'guest'))throw Error('账号已切换');
  if(agentGraph&&agentGraphWorkspace===workspaceId)return agentGraph;
  const checkpointSaver=createAgentCheckpointSaver({storage:checkpointStorage(workspaceId),workspaceId});
  agentGraph=createStudyAgentGraph({
    loadContext:async(_request,{runId})=>currentTurn(runId).learning,
    askModel:async({runId,toolResults,feedback})=>{
      const turn=currentTurn(runId);
      if(feedback)phase.value='正在根据日程校验结果修正预览…';
      else if(toolResults.length)phase.value='已查询 '+toolResults.length+' 项资料，正在核对结果…';
      let question=turn.payload.question;
      if(feedback||toolResults.length){
        try{
          question=serializeAssistantQuestion({...turn.questionData,...(feedback?{validationError:feedback}:{}),...(toolResults.length?{toolResults}:{})});
        }catch(e){turn.sizeError=e;throw e;}
      }
      const response=await turn.askModel({...turn.payload,question});
      if(!turn.current())throw Error('账号、页面或输入已变化，本轮没有应用');
      return response;
    },
    parseAnswer:parseAssistantAnswer,
    runReadTool:async(action,context)=>runAgentTool(action.tool,action.args||{},context),
    buildProposal:async(parsed,{runId})=>prepareAgentProposal(parsed,currentTurn(runId)),
    readCurrentVersion:async()=>scheduleVersion(props.state),
    commit:async(_proposal,graphState)=>{
      const commit=graphCommitCallbacks.get(graphState.runId);
      if(!commit)throw Error('待确认预览已失效，请重新生成。');
      return commit();
    },
  },{checkpointer:checkpointSaver});
  agentGraphWorkspace=workspaceId;
  return agentGraph;
}
function profileVersion(profile){
  const stable=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
  const content=stable(profile||{});let hash=14695981039346656037n;
  for(const char of content)hash=BigInt.asUintN(64,(hash^BigInt(char.charCodeAt(0)))*1099511628211n);
  return hash.toString(16);
}
let restoringPending=false,restoredWorkspace='';
async function restorePendingApproval(){
  const workspaceId=props.agentWorkspaceId||'guest';
  if(restoringPending||!props.active||restoredWorkspace===workspaceId||activeDraft.value)return;
  restoringPending=true;
  try{
    const saved=await checkpointStorage(workspaceId).list();
    if(!alive||workspaceId!==(props.agentWorkspaceId||'guest'))return;
    if(!saved.length){restoredWorkspace=workspaceId;return;}
    const graph=await getStudyAgentGraph(),entries=(await graph.listPending()).sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)));
    if(workspaceId!==(props.agentWorkspaceId||'guest'))return;
    const entry=entries[0];
    if(!entry){restoredWorkspace=workspaceId;return;}
    const config=graph.configFor(entry.threadId),snapshot=await graph.getState(config),proposal=snapshot.values?.proposal;
    if(!proposal||entry.baselineVersion!==scheduleVersion(props.state)){
      await graph.clear(entry.threadId);
      appendMessage({role:'ai',service:'本机检查',content:'发现一项上次中断的操作，但日程已经变化，旧预览已作废。请重新提出需求。',actionStatus:'旧预览已清理'});
      restoredWorkspace=workspaceId;return;
    }
    const action=proposal.actions?.find(item=>item.type!=='query');
    if(action?.tool==='delete_overdue_tasks'){
      await graph.clear(entry.threadId);
      appendMessage({role:'ai',content:'上次的删除清单已失效，未删除任何任务。请重新提出清理需求。'});
      restoredWorkspace=workspaceId;return;
    }
    if(!action&&!(proposal.draft?.mode==='revise'&&Array.isArray(proposal.baseChanges))){await graph.clear(entry.threadId);restoredWorkspace=workspaceId;return;}
    const message={role:'ai',service:'已恢复待确认操作',content:proposal.reply||'已恢复上次中断的操作，请核对预览后决定。',question:'上次中断的待确认操作',actionStatus:'尚未应用'};
    if(action.type==='create_plan'&&proposal.planAnswer){
      if(entry.profileVersion!==profileVersion(props.state.settings?.learningProfile)){
        await graph.clear(entry.threadId);
        appendMessage({...message,content:'学习档案在计划生成后有变化，旧计划已作废。请重新生成计划。',actionStatus:'旧计划已清理'});
        restoredWorkspace=workspaceId;return;
      }
      const input=agentPlanInput(action,props.state,new Date(),proposal.planOriginal||''),basis=planningPrompt(input,props.state);
      const preview=scheduleAIPlan(proposal.planAnswer,input,props.state);
      planDraft.value={input,answer:proposal.planAnswer,preview,scope:props.workspaceKey,threadId:entry.threadId,plannedAt:Date.now(),
        message,skill:null,basis,original:proposal.planOriginal||input.goal,baseScheduleVersion:entry.baselineVersion,
        profileBaseline:JSON.stringify(props.state.settings?.learningProfile||{})};
    }else if(action.type==='tool'){
      const toolProposal=previewWriteTool(props.state,{name:action.tool,args:action.args||{},requestId:crypto.randomUUID(),idempotencyKey:crypto.randomUUID(),workspaceId:String(props.workspaceKey)},{workspaceId:String(props.workspaceKey)});
      toolDraft.value={proposal:toolProposal,scope:props.workspaceKey,threadId:entry.threadId,message,skill:null};
    }else{
      const fresh=freeze(revalidateAssistantProposal(props.state,proposal,new Date()));
      if(!fresh.changes.length&&!fresh.timetable&&!fresh.preferences&&!fresh.conflicts?.length){await graph.clear(entry.threadId);restoredWorkspace=workspaceId;return;}
      draft.value={proposal:fresh,fullProposal:fresh,baselineState:draftBaseline(props.state),scope:props.workspaceKey,threadId:entry.threadId,message,skill:null};
    }
    appendMessage(message);restoredWorkspace=workspaceId;
  }catch(cause){
    if(alive&&workspaceId===(props.agentWorkspaceId||'guest'))error.value='恢复待确认操作失败：'+cause.message;
  }finally{
    restoringPending=false;
    if(alive&&workspaceId!==(props.agentWorkspaceId||'guest'))restorePendingApproval();
  }
}
watch([question,()=>images.value.map(image=>image.id).join('|')],()=>{retryTurn.value=null;},{flush:'sync'});
function invalidate(message=''){
  if(committed.value&&applying.value)return;
  abortRequest();
  request++;loading.value=false;
  clearDrafts('已取消，未应用');retryTurn.value=null;phase.value='';resultMessage.value='';if(message)error.value=message;
}
function clearDrafts(status){
  for(const item of [draft.value,planDraft.value,toolDraft.value])if(item?.threadId){
    graphCommitCallbacks.delete(item.threadId);
    agentGraph?.reject(item.threadId).catch(()=>{});
  }
  if(activeDraft.value?.message)activeDraft.value.message.actionStatus=status;
  draft.value=null;planDraft.value=null;toolDraft.value=null;reviseDraft.value=false;moveEdit.value=null;editingChangeId.value=null;changeEditError.value='';
}
function cancel(){invalidate('已取消本次提问或调整，未修改学习资料');}
function abortRequest(){
  if(!activeRequestId)return;
  const id=activeRequestId;activeRequestId=null;
  window.studyflowDesktop?.cancelAI?.(id)?.catch?.(()=>{});
}
function stop(){
  abortRequest();request++;loading.value=false;phase.value='';error.value='已停止本轮请求，可修改输入后重新发送。';
}
function editMove(){
  const source=draft.value?.fullProposal||draft.value?.proposal;
  const action=source?.actions[0];
  if(source?.actions.length!==1||action.type!=='move_tasks')return;
  const {timeWindow,...fields}=action;
  moveEdit.value={...fields,dateMap:action.dateMap?.map(item=>({...item})),ids:[...action.ids],candidateIds:action.ids,period:timeWindow?.start==='12:00'?'afternoon':timeWindow?.start==='18:00'?'evening':timeWindow?.start==='00:00'?'morning':''};
}
function recalculateMove(edit=moveEdit.value){
  const pending=draft.value;
  if(!edit||busy.value||!edit.ids.length)return false;
  const window=({morning:['00:00','12:00'],afternoon:['12:00','18:00'],evening:['18:00','23:59']})[edit.period];
  const timeWindow=window?{start:window[0],end:window[1]}:edit.timeWindow;
  const action={type:'move_tasks',ids:edit.ids,...(edit.dateMap?{dateMap:edit.dateMap.filter(item=>edit.ids.includes(item.id)).map(item=>({...item}))}:{date:edit.date}),...(timeWindow?{timeWindow}:{})};
  try{
    if(edit.source&&edit.ids.some(id=>!props.state.tasks.some(task=>task.id===id&&taskOccursOn(task,edit.source))))throw Error('候选任务已经变化，请按当前日程重新选择。');
    if(edit.sourceRange&&edit.dateMap.some(item=>!props.state.tasks.some(task=>task.id===item.id&&(task.due>=edit.sourceRange.start&&task.due<=edit.sourceRange.end||taskBlocks(task).some(block=>block.date>=edit.sourceRange.start&&block.date<=edit.sourceRange.end)))))throw Error('原日期范围内的任务已经变化，请重新选择。');
    const proposal=freeze(previewAssistantActions(props.state,{reply:'已重新核对改期条件',actions:[action]}));
    if(!proposal.changes.length){error.value='所选任务已符合这些条件，无需改期。';return false;}
    if(edit.original){
      clearDrafts('已被新预览替换');
      appendMessage({role:'ai',content:'已在本机核对课表和学习容量，请确认下面的改期预览。',service:'本机核对',question:edit.original,actionStatus:'尚未应用'});
      draft.value={proposal,fullProposal:proposal,baselineState:draftBaseline(props.state),message:messages.value.at(-1),scope:props.workspaceKey,original:edit.original};
    }else draft.value={...pending,proposal,fullProposal:proposal,baselineState:draftBaseline(props.state)};
    moveEdit.value=null;retryTurn.value=null;error.value='';
    return true;
  }catch(e){error.value=e.message;return false;}
}
async function chooseConflictCandidate(conflictIndex,candidate){
  if(busy.value||expiredDraft.value||!draft.value)return;
  const pending=draft.value;
  applying.value=true;error.value='';
  try{
    const proposal=freeze(selectScheduleConflictCandidate(props.state,pending.proposal,conflictIndex,candidate,new Date()));
    if(draft.value!==pending||props.workspaceKey!==pending.scope)return;
    if(pending.threadId){
      try{
        const graph=await getStudyAgentGraph(),config=graph.configFor(pending.threadId),snapshot=await graph.getState(config);
        if(snapshot.values?.proposal)await graph.updateState(config,{proposal});
      }catch{}
    }
    if(draft.value===pending){draft.value={...pending,proposal,fullProposal:proposal};moveEdit.value=null;}
  }catch(e){if(draft.value===pending)error.value=e.message;}
  finally{applying.value=false;}
}
function toggleChangeSelection(id,checked){
  const pending=draft.value;if(!pending||busy.value||expiredDraft.value)return;
  const full=pending.fullProposal||pending.proposal;
  const current=new Set((pending.proposal.changes||[]).map(change=>change.id));
  if(checked)current.add(id);else current.delete(id);
  const selected=full.changes.map(change=>change.id).filter(changeId=>current.has(changeId));
  try{
    const refined=freeze(refineScheduleSelection(props.state,full,selected,new Date()));
    if(draft.value!==pending)return;
    error.value='';
    draft.value={...pending,proposal:refined};
    if(pending.threadId){
      getStudyAgentGraph().then(async graph=>{
        const config=graph.configFor(pending.threadId),snapshot=await graph.getState(config);
        if(snapshot.values?.proposal)await graph.updateState(config,{proposal:refined});
      }).catch(()=>{});
    }
  }catch(e){if(draft.value===pending){error.value=e.message;draft.value={...pending};}}
}
function openChangeEdit(change){
  if(busy.value||expiredDraft.value||!draft.value)return;
  editingChangeId.value=change.id;changeEditError.value='';changeEdit.value={blocks:change.after.scheduleBlocks?.map(b=>({...b})),date:change.after.due,start:change.after.start||'',end:change.after.end||''};
}
function closeChangeEdit(){editingChangeId.value=null;changeEditError.value='';}
async function saveChangeEdit(change){
  const pending=draft.value;if(!pending||busy.value||expiredDraft.value)return;
  const fields=changeEdit.value,date=fields.date,start=fields.start||'',end=fields.end||'';
  if(!date){changeEditError.value='请选择有效日期';return;}
  if(Boolean(start)!==Boolean(end)&&!(start===''&&end==='')){changeEditError.value='请同时填写开始和结束时间';return;}
  applying.value=true;changeEditError.value='';
  try{
    const patch=fields.blocks?.length?{blocks:fields.blocks.map(b=>({...b}))}:{date,start,end};
    const proposal=freeze(overrideScheduleChange(props.state,pending.fullProposal||pending.proposal,change.id,patch,new Date()));
    if(draft.value!==pending||props.workspaceKey!==pending.scope)return;
    const fullProposal=proposal;
    const selected=keepSelection(pending,fullProposal);
    draft.value={...pending,proposal:selected,fullProposal};editingChangeId.value=null;
    if(pending.threadId){
      try{const graph=await getStudyAgentGraph(),config=graph.configFor(pending.threadId),snapshot=await graph.getState(config);if(snapshot.values?.proposal)await graph.updateState(config,{proposal:selected});}catch{}
    }
  }catch(e){if(draft.value===pending)changeEditError.value=e.message;}
  finally{applying.value=false;}
}
function freeze(value){if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;}
watch(()=>props.workspaceKey,()=>{pendingEntry.value=null;invalidate();messages.value=[];images.value=[];noteDraft.value=null;question.value='';conversationRefs.value={lastQuery:null,lastExecuted:null};});
watch(()=>props.agentWorkspaceId,()=>{pendingEntry.value=null;invalidate();messages.value=[];images.value=[];noteDraft.value=null;question.value='';conversationRefs.value={lastQuery:null,lastExecuted:null};agentGraph=null;agentGraphWorkspace='';restoredWorkspace='';nextTick(()=>restorePendingApproval());});
watch(()=>props.state.settings,settings=>{webSearch.value=settings?.agentWebSearch!==false;},{deep:true});
function keepSelection(pending,full){
  if(!pending.fullProposal||pending.fullProposal===pending.proposal)return full;
  const selected=pending.proposal.changes.map(c=>c.id).filter(id=>full.changes.some(c=>c.id===id));
  return freeze(refineScheduleSelection(props.state,full,selected,new Date()));
}
async function refreshDraftAfterExternalChange(pending,summary){
  if(draft.value!==pending)return;
  const full=pending.fullProposal||pending.proposal;
  let freshFull=null,freshProposal=null;
  try{
    try{freshFull=freeze(revalidateAssistantProposal(props.state,full,new Date()));}catch{ if(full===pending.proposal)throw Error('refresh failed'); }
    if(freshFull)freshProposal=keepSelection(pending,freshFull);
    if(!freshProposal)throw Error('refresh failed');
  }catch{
    if(draft.value===pending)invalidate(`等待确认期间日程发生变化：${summary}。旧预览已作废，已保留最新数据；请重新提出需求。`);
    return;
  }
  if(draft.value!==pending)return;
  error.value=`等待确认期间日程发生变化：${summary}。已按最新日程重新计算预览，请重新核对后再确认。`;
  moveEdit.value=null;editingChangeId.value=null;changeEditError.value='';
  draft.value={...pending,proposal:freshProposal,fullProposal:freshFull,baselineState:draftBaseline(props.state)};
  if(pending.threadId){
    try{
      const graph=await getStudyAgentGraph(),config=graph.configFor(pending.threadId),snapshot=await graph.getState(config);
      if(snapshot.values?.proposal)await graph.updateState(config,{proposal:freshProposal,baselineVersion:scheduleVersion(props.state)});
    }catch{}
  }
}
watch(()=>props.state,()=>{
  if(!draft.value||committed.value)return;
  const pending=draft.value;
  const delta=pending.baselineState?describeScheduleStateChange(pending.baselineState,props.state):{items:[],summary:'日程已更新'};
  const versionChanged=pending.proposal.baseScheduleVersion!==scheduleVersion(props.state);
  if(!delta.items.length&&!versionChanged){
    try{
      const {autoShifted,...expected}=pending.proposal;
      const fresh=revalidateAssistantProposal(props.state,expected);
      if(JSON.stringify(fresh)===JSON.stringify(expected))return;
    }catch{}
    invalidate('任务、课表或可用时间已经变化，请重新提问查看预览');
    return;
  }
  const summary=delta.items.length?delta.summary:'课表、偏好或可用容量已更新';
  if(applying.value){invalidate(`等待确认期间日程发生变化：${summary}。旧预览已作废，请重新核对。`);return;}
  refreshDraftAfterExternalChange(pending,summary);
},{deep:true,flush:'sync'});
onBeforeUnmount(()=>{alive=false;request++;abortRequest();});
const current=computed(()=>providerOptions.find(item=>item.id===provider.value));
const configured=computed(()=>!!providerStates.value[provider.value]?.configured);
const imageHint=computed(()=>{
  const model=providerStates.value[provider.value]?.model||current.value.defaultModel;
  if(provider.value==='deepseek')return '本次图片将使用 deepseek-flash。';
  if(provider.value==='qwen')return '请选择 qwen-vl 或 qwen3-vl 系列视觉模型；文字版 qwen-plus 无法读取截图。';
  return '当前服务需配置支持图片输入的模型；截图只发送给你选择的服务。';
});
async function refreshStatus(initial=false){
  const result=await window.studyflowDesktop?.aiStatus?.();
  if(!alive)return;
  if(result?.providers){
    if(initial&&!result.providers.deepseek?.configured){
      const existing=providerOptions.find(item=>result.providers[item.id]?.configured);
      if(existing)provider.value=existing.id;
    }
    providerStates.value=result.providers;}
}
onMounted(()=>{
  if(props.entry?.prompt)prepare(props.entry.prompt);
  refreshStatus(true).catch(()=>{});
  restorePendingApproval();
});
watch(()=>props.active,value=>{if(value){refreshStatus(true).catch(()=>{});restorePendingApproval();}});
async function addImages(event){
  const files=Array.from(event.target.files||[]);event.target.value='';
  if(busy.value||!files.length)return;
  if(images.value.length+files.length>2){error.value='每次最多添加 2 张课表截图';return;}
  const scope=props.workspaceKey;preparingImages.value=true;error.value='';
  try{
    const prepared=await Promise.all(files.map(prepareNoteImage));
    if(alive&&scope===props.workspaceKey)images.value.push(...prepared);
  }catch(e){if(alive&&scope===props.workspaceKey)error.value=e.message;}finally{preparingImages.value=false;}
}
async function ask(text=question.value,retry=null){
  const prompt=String(text||'').trim()||(images.value.length?'请识别图片内容。如果是错题或学习笔记，请按错题复盘或知识整理格式输出，逐字保留数学符号与公式；无法辨认的符号标记[公式待核对]，不要猜。如果是课表，先核对时间、日期和周次。':'');
  if(!prompt||busy.value)return;
  if(!configured.value)return;
  error.value='';resultMessage.value='';phase.value='';retryTurn.value=null;
  let routed;try{routed=routePrompt(prompt,!!images.value.length);}catch(e){error.value=e.message;return;}
  const selectedProvider=provider.value,consent=true;
  const service=current.value.label;
  const prior=activeDraft.value;
  const revising=!!prior;
  const scopedRequest=prior?('当前有一份待确认草稿。请判断本轮是修改草稿还是提出新问题；修改时只改变明确指定的内容并重新列出完整预览，提出新问题时直接回答并保留原草稿。原需求：'+(prior.original||prior.message.question||'').slice(0,500)+'\n本轮消息：'+routed.request).slice(0,8000):routed.request;
  const skill=routed.skill||(revising?prior.skill:null);
  const history=consent?(retry?.history||assistantHistory()):[],attachments=images.value.slice(),hasImages=attachments.length>0;
  let payload,questionData;
  try{
    const serialized=buildAssistantQuestion(props.state,scopedRequest,{includeContext:consent,history,hasImages,references:modelReferences(prior),noteIndex:retry?.noteIndex});
    questionData=JSON.parse(serialized);
    payload={provider:selectedProvider,purpose:'assistant',answerTemplate:'auto',includeContext:consent,
      actionRequest:true,
      question:serialized,images:attachments.map(image=>image.data)};
  }catch(e){
    error.value=e.message;
    if(e.code==='NOTE_INDEX_AVAILABLE')retryTurn.value={prompt,history,noteIndex:true,offerIndex:true,beforeSend:true};
    return;
  }
  loading.value=true;committed.value=false;const token=++request,scope=props.workspaceKey;
  const requestId=crypto.randomUUID();activeRequestId=requestId;
  const currentRequest=()=>alive&&request===token&&scope===props.workspaceKey;
  const askModel=input=>window.studyflowDesktop.askAI({...input,requestId});
  const contextSummary=describeAssistantContext(questionData.learning,questionData.history,consent);
  if(!retry||retry.beforeSend)appendMessage({role:'you',content:prompt,contextRequest:routed.request,contextSummary});
  else if(retry.offerIndex&&messages.value.at(-1)?.role==='you')messages.value.at(-1).contextSummary=contextSummary;
  let activeTools=[];
  const resume=retry?.payloadKey===payload.question&&retry?.provider===selectedProvider?retry.resume:null;
  let results=[...(resume?.results||[])];
  let parsed=resume?.parsed||null;
  let canUseBuiltIn=false,message=null;
  try{
    const graph=await getStudyAgentGraph();
    if(!currentRequest())return;
    graph.setQueryResults(requestId,results);
    const turn={id:requestId,payload,questionData,askModel,current:currentRequest,learning:questionData.learning,prompt:scopedRequest,pendingDraft:internalPendingDraft(prior)};
    graphTurnRuntime=turn;
    const graphResult=await graph.invoke({runId:requestId,request:scopedRequest,history:questionData.history,skill:skill?.id||'',baselineVersion:scheduleVersion(props.state),profileVersion:profileVersion(props.state.settings?.learningProfile),...(parsed?{parsed}: {})},graph.configFor(requestId));
    if(!currentRequest()){await graph.clear(requestId);return;}
    if(turn.sizeError)throw turn.sizeError;
    if(graphResult.error)throw Error(graphResult.error);
    parsed=graphResult.phase==='awaiting_confirmation'?graphResult.proposal:graphResult.result;
    results=graph.getQueryResults(requestId);
    if(!parsed)throw Error('智能体没有返回可识别的处理结果，请重试');
    if(results.length)emit('tool-runs',results.map(result=>({name:result.tool,status:result.ok?'success':'failed'})));
    if(results.length)conversationRefs.value={...conversationRefs.value,lastQuery:queryReference(results,scopedRequest)};
    const toolAction=parsed.actions.find(action=>action.type==='tool');
    if(toolAction?.tool==='organize_notes'){
      if(parsed.actions.length!==1||Object.keys(toolAction.args||{}).length)throw Error('资料整理能力参数无效，请重新发送需求。');
      await graph.clear(requestId);
      const noteSource=prompt.replace(/^\/(?:整理|organize-notes)\s*/i,'').trim();
      const noteType=/笔记|知识/.test(noteSource)&&!/错题/.test(noteSource)?'note':'mistake';
      phase.value='正在整理文字和图片，请准备核对公式…';
      const response=await askModel({provider:selectedProvider,purpose:'note_organize',question:noteOrganizationPrompt(noteSource,noteType,getSubjects(props.state)),images:payload.images});
      if(!currentRequest())return;
      if(!response?.ok)throw Error(response?.error||'整理暂时不可用');
      const organized=parseOrganizedNote(response.answer,getSubjects(props.state)),{content}=organized;
      if(!content)throw Error('模型没有返回整理内容。原文和图片仍在，可重试。');
      const matchedSubjects=subjectsInLearningRequest(props.state,noteSource);
      appendMessage({role:'ai',content,service,question:prompt,organization:{draftId:crypto.randomUUID(),...organized,type:noteType,subject:matchedSubjects.length===1?matchedSubjects[0]:organized.subject||'',title:organized.title||noteSource.split(/\r?\n/)[0].slice(0,80)||'错题整理',source:noteSource,attachments}});
      question.value='';images.value=[];return;
    }
    const toolSummary=results.length?'已核对 '+results.length+' 项查询'+(results.some(result=>!result.ok)?'，部分资料不足':''):'';
    message=retry?.message||null;
    if(message)Object.assign(message,{content:parsed.reply,service,toolSummary,actionStatus:''});
    else{
      appendMessage({role:'ai',content:parsed.reply,service,question:prompt,toolSummary});
      message=messages.value.at(-1);
    }
    // The confirmed profile or pending preview is the source of truth for preferences.
    if(parsed.actions[0]?.type==='save_user_preference'){
      message.preferenceTurn=true;
      const index=messages.value.indexOf(message);
      const question=messages.value[index-1];
      if(question?.role==='you')question.preferenceTurn=true;
    }
    const reviews=results.filter(item=>item.tool==='generate_review'&&item.ok&&!item.args?.taskId);
    if(!parsed.actions.length&&reviews.length===1)message.review=reviews[0].data;
    activeTools=parsed.actions.map(agentToolForAction).filter(Boolean);
    if(toolAction){
      const proposal=turn.preview;
      clearDrafts('已被新预览替换');
      toolDraft.value={proposal,scope,token,threadId:requestId,message,skill,original:prior&&revising?prior.original:prompt};message.actionStatus='工具修改待确认';question.value='';images.value=[];return;
    }
    const planAction=parsed.actions.find(action=>action.type==='create_plan');
    if(planAction){
      if(!consent)throw Error('本轮未能读取学习资料，暂时无法核对计划容量');
      const sentLearning=questionData.learning;
      if(planAction.goalId&&!sentLearning?.goals?.some(goal=>goal.id===planAction.goalId))throw Error('关联目标未在本次读取范围中，请补充目标名称后重试');
      const input=agentPlanInput(planAction,props.state,new Date(),prompt),prepared=planningPrompt(input,props.state);
      if(!prepared.capacity.some(day=>day.remainingMinutes>=15))throw Error('这段日期没有能安排至少 15 分钟的学习时段。请换个日期或调整可用时间。');
      const profileBaseline=JSON.stringify(props.state.settings?.learningProfile||{});
      const baseScheduleVersion=scheduleVersion(props.state);
      message.contextSummary=`规划依据：${prepared.rules.subjects.join('、')} · 课表、可用时间与近 14 天专注摘要${props.state.settings?.learningProfile?' · 对应科目的学习档案':''}`;
      const searchRequested=webSearch.value&&!retry?.builtIn;
      canUseBuiltIn=searchRequested;
      if(searchRequested&&selectedProvider!=='deepseek')throw Error('当前服务未接入联网检索，可以用内置备考资料继续。');
      phase.value=searchRequested?'正在搜索公开备考资料，并结合课表生成计划…':'正在调用规划工具，核对学习容量与课表…';
      const planned=await askModel({provider:selectedProvider,purpose:'plan',question:prepared.question,webSearch:searchRequested});
      if(!currentRequest())return;
      if(!planned?.ok){canUseBuiltIn=searchRequested&&planned?.webSearchUnavailable===true;throw Error(planned?.error||'规划工具暂不可用，未添加任务');}
      if(searchRequested&&!planned.webSources?.length)throw Error('本次联网规划没有返回可用来源。');
      canUseBuiltIn=false;
      if(profileBaseline!==JSON.stringify(props.state.settings?.learningProfile||{})||baseScheduleVersion!==scheduleVersion(props.state))throw Error('生成期间学习档案或日程发生变化，请用最新资料重试。');
      message.sourceMode=searchRequested?'联网参考':'内置备考资料';
      message.sources=planned.webSources||[];message.searchQuery=planned.searchQuery||'';
      const preview=scheduleAIPlan(planned.answer,input,props.state);
      await graph.updateState(graph.configFor(requestId),{proposal:{...parsed,planAnswer:planned.answer,planOriginal:prior&&revising?prior.original:prompt}});
      emit('tool-runs',[{name:'decompose_goal',status:'success'}]);
      clearDrafts('已被新预览替换');
      planDraft.value={input,answer:planned.answer,preview,scope,token,threadId:requestId,message,skill,basis:planDisplayBasis(prepared),profileBaseline,original:prior&&revising?prior.original:prompt,baseScheduleVersion,plannedAt:Date.now()};
      message.actionStatus='计划已生成，等待确认';question.value='';images.value=[];return;
    }
    const draftRevision=parsed.draft?.mode==='revise';
    if(parsed.actions.length||draftRevision){
      message.actionStatus='尚未应用';
      const proposal=turn.preview;
      if(!proposal.changes.length&&!proposal.timetable&&!proposal.preferences&&!proposal.conflicts?.length){
        if(draftRevision)clearDrafts('已按新预览恢复');
        await graph.clear(requestId);message.actionStatus='无需调整';resultMessage.value='当前安排已符合这次建议，无需修改。';return;
      }
      clearDrafts('已被新预览替换');
      draft.value={proposal,fullProposal:proposal,baselineState:draftBaseline(props.state),scope,token,threadId:requestId,message,skill,original:prior&&revising?prior.original:prompt};
    }
    question.value='';
    if(parsed.actions.length||draftRevision||(routed.skill?.id!=='timetable'&&questionData.learning?.scope.kind!=='timetable'))images.value=[];
    if(![draft.value,planDraft.value,toolDraft.value].some(item=>item?.threadId===requestId))await graph.clear(requestId);
  }catch(e){if(![draft.value,planDraft.value,toolDraft.value].some(item=>item?.threadId===requestId))agentGraph?.clear(requestId).catch(()=>{});if(currentRequest()){
    error.value=e.message;
    const offerIndex=e.code==='NOTE_INDEX_AVAILABLE';
    retryTurn.value={prompt,history,offerIndex,noteIndex:offerIndex||retry?.noteIndex,revising,canUseBuiltIn,builtIn:retry?.builtIn,payloadKey:payload.question,provider:selectedProvider,message,
      resume:{results:parsed?.actions.some(action=>action.type==='query')?[]:results,parsed:parsed?.actions[0]?.type==='create_plan'?parsed:null}};
    if(activeTools.length)emit('tool-runs',activeTools.map(name=>({name,status:'failed'})));
  }}finally{if(graphTurnRuntime?.current===currentRequest)graphTurnRuntime=null;if(currentRequest()){activeRequestId=null;loading.value=false;}}
}
function planReview(report,key){
  if(busy.value)return;
  try{
    const start=report.nextStart<today.value?today.value:report.nextStart;
    const recommendations=report.recommendations.filter(item=>item.key===key);
    if(!recommendations.length)throw Error('这条复盘建议已失效，请重新复盘。');
    const input=agentPlanInput({type:'create_plan',goal:'落实复盘建议',startDate:start,endDate:shiftDay(start,6)},props.state);
    const answer=JSON.stringify({summary:'将本次复盘建议转成可执行任务，每项 25 分钟。',tasks:recommendations.map((item,index)=>({...item,minutes:25,dayOffset:index*2}))});
    const preview=scheduleAIPlan(answer,input,props.state);
    clearDrafts('已被新预览替换');
    appendMessage({role:'ai',service:'本机排程',content:'复盘建议已排入待确认预览。',question:input.goal,actionStatus:'等待确认'});
    planDraft.value={input,answer,preview,basis:planDisplayBasis(planningPrompt(input,props.state)),scope:props.workspaceKey,message:messages.value.at(-1),original:input.goal,baseScheduleVersion:scheduleVersion(props.state),plannedAt:Date.now()};
    error.value='';
  }catch(e){error.value=e.message;}
}
function saveNoteDraft(input,done){
  const draft=noteDraft.value;
  draft.saving=true;
  emit('save-organized-note',input,result=>{
    draft.saving=false;
    done(result);
    if(result.noteId)draft.noteId=result.noteId;
    if(result.ok){
      draft.saved=true;
      if(noteDraft.value===draft)noteDraft.value=null;
    }
  });
}
function openOrganization(organization){
  if(organization.saving)return;
  if(organization.saved&&props.state.notes.some(note=>note.id===organization.noteId)){emit('read-organized-note',organization.noteId);return;}
  if(!props.state.notes.some(note=>note.id===organization.noteId)){organization.noteId=null;organization.saved=false;}
  noteDraft.value=organization;
}
async function runConfirmedAgentWrite(pending,apply){
  const threadId=pending?.threadId;
  if(!threadId)return apply();
  const graph=await getStudyAgentGraph();graphCommitCallbacks.set(threadId,apply);
  try{
    const state=await graph.approve(threadId);
    if(state.error)throw Error(state.error);
    if(state.result?.error)throw Error(state.result.error);
    await graph.clear(threadId).catch(()=>{});
    return state.result||{};
  }catch(error){
    await graph.clear(threadId).catch(()=>{});
    pending.threadId=null;
    throw error;
  }finally{graphCommitCallbacks.delete(threadId);}
}
async function confirmPlan(){
 if(busy.value||expiredDraft.value||moveEdit.value||!planDraft.value)return;
 const pending=planDraft.value,current=()=>alive&&planDraft.value===pending&&props.workspaceKey===pending.scope;
 applying.value=true;committed.value=false;error.value='';
 try{
  const apply=()=>new Promise(resolve=>emit('apply-plan',{answer:pending.answer,input:pending.input,scope:pending.scope,baseScheduleVersion:pending.baseScheduleVersion,plannedAt:pending.plannedAt,
   profileBaseline:pending.profileBaseline,expectedChapterLinks:pending.preview.chapterLinks,expectedUnscheduled:pending.preview.unscheduled,
   expected:pending.preview.created.map(({id,...task})=>task),isCurrent:current,onCommit:()=>{committed.value=true;},done:resolve}));
  const result=await runConfirmedAgentWrite(pending,apply);
  if(result?.error)throw Error(result.error);
  if(current()){pending.message.actionStatus='已确认创建任务';planDraft.value=null;resultMessage.value=result?.message||'已确认创建任务。';conversationRefs.value={lastQuery:null,lastExecuted:{kind:'plan',startDate:pending.input.startDate,endDate:pending.input.endDate,tasks:pending.preview.created.map(task=>({id:task.id,title:task.title,subject:task.subject,due:task.due,start:task.start||'',minutes:task.minutes}))}};}
 }
 catch(e){if(current())error.value=e.message;}
 finally{applying.value=false;committed.value=false;}
}
async function confirmTool(){
 if(busy.value||expiredDraft.value||moveEdit.value||!toolDraft.value)return;
 const pending=toolDraft.value;applying.value=true;error.value='';
 const current=()=>alive&&toolDraft.value===pending&&props.workspaceKey===pending.scope;
 try{
  const result=await runConfirmedAgentWrite(pending,()=>new Promise(resolve=>emit('apply-tool',{...pending,isCurrent:current,done:resolve})));
  if(result?.error)throw Error(result.error);
  if(current()){pending.message.actionStatus='工具已执行';toolDraft.value=null;resultMessage.value=result.message||'工具操作已完成。';conversationRefs.value={lastQuery:null,lastExecuted:{...executedReference(pending.proposal,'tool'),...(pending.proposal.focusAction?{focus:pending.proposal.focusAction}:{})}};}
 }catch(e){if(current())error.value=e.message;}
 finally{applying.value=false;}
}
async function confirmActions(){
  if(busy.value||expiredDraft.value||moveEdit.value||!draft.value||draft.value.proposal.conflicts?.length)return;
  if(displayChanges.value.length&&!draft.value.proposal.changes.length)return;
  const pending=draft.value;
  const currentRequest=()=>alive&&draft.value===pending&&props.workspaceKey===pending.scope;
  applying.value=true;committed.value=false;error.value='';
  try{
    const result=await runConfirmedAgentWrite(pending,()=>new Promise(resolve=>emit('apply-actions',{proposal:pending.proposal,scope:pending.scope,isCurrent:currentRequest,
      onCommit:()=>{committed.value=true;},done:resolve})));
    if(result?.error)throw Error(result.error);
    if(currentRequest()){pending.message.actionStatus='已确认应用';draft.value=null;resultMessage.value=result.message||'已应用调整，可撤销上次助手调整。';conversationRefs.value={lastQuery:null,lastExecuted:executedReference(pending.proposal,'schedule')};}
  }catch(e){if(currentRequest())error.value=e.message;}
  finally{applying.value=false;committed.value=false;}
}
function undoActions(){
  resultMessage.value='';
  conversationRefs.value={lastQuery:null,lastExecuted:null};
  const message=messages.value.findLast(m=>m.actionStatus==='已确认应用');
  if(message)message.actionStatus='已请求撤销，请以当前学习资料为准';
  emit('undo-actions');
}
function windowText(window){return `${window.label} · ${window.kind==='busy'?'固定占用':'可用学习'} · ${window.weekdays.map(d=>'周'+['日','一','二','三','四','五','六'][d]).join('、')} ${window.start}–${window.end}${window.weekPattern?' · '+(window.weekPattern==='odd'?'单周':'双周')+'（'+window.termStart+' 至 '+window.termEnd+'）':''}`;}
</script>

<template>
  <div v-if="active" class="native-page ai-page agent-home">
    <div class="agent-layout">
      <section class="agent-workbench" aria-label="通用任务智能体">
        <div class="agent-conversation-heading"><div><h1>小砚</h1></div><button v-if="messages.length" class="link-button agent-new-topic" :disabled="busy" @click="startTopic">新话题</button></div>
        <div ref="chatLog" class="agent-thread" :class="{'has-messages':messages.length}">
          <section v-if="!messages.length&&!activeDraft" class="day-sheet">
            <header><h2>今天</h2><time>{{Number(today.slice(5,7))}} 月 {{Number(today.slice(8))}} 日　星期{{'日一二三四五六'[new Date(today+'T12:00').getDay()]}}</time></header>
            <button v-for="task in todayTasks.slice(0,5)" :key="task.id" @click="task.done?emit('navigate','today'):emit('focus',task.id)">
              <time>{{taskDayView(task,today).start||'待定'}}</time>
              <span :class="{finished:task.done}">{{task.title}}</span>
              <small>{{task.done?'已完成':'今日剩余 '+remainingOnDay(task,today,state.sessions)+' 分钟'}}</small>
              <AppIcon :name="task.done?'check':'play'"/>
            </button>
            <button v-if="todayTasks.length>5" @click="emit('navigate','today')">查看全部 {{todayTasks.length}} 项</button>
            <button v-if="dueReviews.length" class="day-reviews" @click="emit('review-due',dueReviews)"><AppIcon name="notes"/><span>复习到期错题</span><small>{{dueReviews.length}} 道</small>›</button>
            <button v-if="configured" class="day-add" @click="emit('create')"><AppIcon name="plus"/>新建任务</button>
          </section>
          <div v-if="!configured&&!messages.length&&!activeDraft" class="agent-mobile-start">
            <span>{{desktop?'连接模型后就能对话。也可以先从今天的计划开始。':'网页版可直接管理任务。使用小砚对话请打开电脑或手机应用。'}}</span>
            <button type="button" @click="emit('create')">新建任务 <span aria-hidden="true">＋</span></button>
            <button type="button" @click="emit('navigate','today')">查看今日总览 <span aria-hidden="true">↗</span></button>
          </div>
          <div v-else-if="examEnabled&&!messages.length" class="agent-mobile-start">
            <span>考研复习 · 今天还有 {{todayTasks.length-doneToday}} 项待办</span>
            <button type="button" @click="prepare('按我的考研阶段、各科章节进度、近两周专注和待复习错题，避开课表占用，给我下一周的复习任务预览。每项写明完成标准。')">安排下周复习 <span aria-hidden="true">↗</span></button>
            <button type="button" @click="prepare('复盘近七天各科计划与实际投入，指出欠进度最多的科目，给一个今天能完成的补救建议。')">复盘近七天 <span aria-hidden="true">↗</span></button>
          </div>

          <div v-if="configured&&!examEnabled&&includeContext&&!messages.length&&!activeDraft" class="agent-mobile-start">
            <button type="button" :disabled="busy" @click="prepare('查看今天的待办')">看看今天的待办 <span aria-hidden="true">↗</span></button>
            <button type="button" :disabled="busy" @click="prepare('复盘上周的学习情况')">复盘上周的学习 <span aria-hidden="true">↗</span></button>
          </div>
         <div v-if="messages.length" class="ai-chat-log agent-chat" aria-live="polite">
          <article v-for="(msg,index) in messages" :key="index" class="ai-chat-item" :class="msg.role"><div class="ai-message-meta"><strong>{{msg.role==='you'?'我':'小砚'}}</strong><span v-if="msg.role==='ai'">{{msg.service}}</span></div><StudyDocument v-if="msg.role==='ai'" class="ai-answer-document" :content="msg.content" :clean-decorations="true"/><p v-else>{{msg.content}}</p><details v-if="msg.sources?.length" class="agent-web-sources"><summary>联网参考 · {{msg.sources.length}} 条来源</summary><p class="setting-hint">检索词：{{msg.searchQuery}}</p><section v-for="kind in ['官方信息','公开备考参考']" :key="kind"><h4 v-if="msg.sources.some(source=>source.kind===kind)">{{kind}}</h4><a v-for="entry in msg.sources.map((source,index)=>({source,number:index+1})).filter(entry=>entry.source.kind===kind)" :key="entry.source.url" :href="entry.source.url" target="_blank" rel="noopener noreferrer"><span>来源 {{entry.number}}</span><strong>{{entry.source.title}}</strong><small>{{entry.source.date?.slice(0,10)}} · {{entry.source.url}}</small></a></section></details><details v-if="msg.role==='you'&&msg.contextSummary" class="agent-read-scope"><summary>{{msg.contextSummary.split(' · ',1)[0]}}</summary><p>{{msg.contextSummary.replace(/^.*? · /,'')}}</p></details><p v-else-if="msg.contextSummary" class="setting-hint">{{msg.contextSummary}}</p><p v-if="msg.toolSummary" class="setting-hint">{{msg.toolSummary}}</p><p v-if="msg.actionStatus" class="agent-action-status">{{msg.actionStatus}}</p>
            <p v-if="msg.sourceMode" class="setting-hint">计划依据 · {{msg.sourceMode}}</p>
            <section v-if="msg.review" class="agent-review">
              <h3>学习复盘 · {{msg.review.scopeSubjects?.join('、')||'全部科目'}}</h3>
              <time>{{msg.review.start}}<template v-if="msg.review.start!==msg.review.until"> 至 {{msg.review.until}}</template></time>
              <div class="agent-review-metrics">
                <span>计划 <strong>{{msg.review.planned}}</strong> 分钟</span>
                <span>专注 <strong>{{msg.review.actual}}</strong> 分钟</span>
                <span>完成 <strong>{{msg.review.done}}/{{msg.review.due}}</strong> 项</span>
              </div>
              <progress v-if="msg.review.due" aria-label="任务完成进度" :value="msg.review.done" :max="msg.review.due"></progress>
              <p v-if="!msg.review.actual" class="setting-hint">这段时间没有记录到专注时长。</p>
              <p v-if="msg.review.freeMinutes" class="setting-hint">包含自由专注 {{msg.review.freeMinutes}} 分钟。</p>
              <ul v-if="msg.review.recommendations.length"><li v-for="item in msg.review.recommendations" :key="item.key"><span>{{item.title}}</span> <button class="link-button" :aria-label="`安排：${item.title}`" :disabled="busy||!includeContext" @click="planReview(msg.review,item.key)">排成任务</button></li></ul>
              <div class="assistant-actions"><button class="link-button" @click="emit('review-stats',msg.review)">查看同区间统计</button><button v-if="configured&&includeContext" class="link-button" :disabled="busy" @click="prepare('/复盘 解读 '+msg.review.start+' 至 '+msg.review.until+' 的'+msg.review.subjects.map(item=>item.subject).join('、')+'学习统计，结合我的学习档案给出建议。')">请小砚解读</button></div>
            </section>
            <button v-if="msg.organization" class="link-button answer-save" :disabled="!!noteDraft||msg.organization.saving" @click="openOrganization(msg.organization)"><AppIcon name="notes"/> {{msg.organization.saved&&state.notes.some(note=>note.id===msg.organization.noteId)?'查看已保存':'校对并保存'}}</button>
            <button v-if="msg.organization?.saved&&state.notes.some(note=>note.id===msg.organization.noteId&&note.type==='mistake')" class="link-button answer-save" @click="emit('review-due',[msg.organization.noteId])">复习这道错题</button>
            <button v-else-if="msg.role==='ai'&&!msg.review&&!msg.local" class="link-button answer-save" @click="emit('save-answer',{title:msg.question,content:documentText(msg.content)})"><AppIcon name="notes"/> 保存为笔记</button></article>
        </div>
         <div v-if="noteDraft"><button class="link-button" @click="noteDraft=null">关闭整理草稿</button><NoteAIOrganizer :key="noteDraft.draftId" :subjects="getSubjects(state)" :initial-draft="noteDraft" @save="saveNoteDraft" @connected="refreshStatus(true)"/></div>
         <p v-if="loading" class="agent-thinking" role="status"><span class="agent-live-dot"></span>{{phase||'正在理解你的目标，整理相关学习资料…'}}<button class="link-button" @click="stop">停止</button></p>
                   <button v-if="activeDraft&&!previewOpen" type="button" ref="previewReopen" class="agent-preview-reopen" @click="previewOpen=true"><span><strong>待确认清单</strong><small>{{draftCount}} 项待检查 · 尚未写入</small></span><span aria-hidden="true">查看清单 ↗</span></button>
<p v-if="resultMessage" class="good-status" role="status">{{resultMessage}}</p><p v-if="error" class="form-error" role="alert">{{error}}</p>
         <div v-if="retryTurn" class="assistant-actions"><button class="link-button" :disabled="busy||!configured" @click="ask(retryTurn.prompt,retryTurn)">{{retryTurn.offerIndex?'本次只附笔记目录继续':retryTurn.canUseBuiltIn&&provider==='deepseek'?'重试联网':'重试这条请求'}}</button><button v-if="retryTurn.canUseBuiltIn" class="link-button" :disabled="busy||!configured" @click="ask(retryTurn.prompt,{...retryTurn,builtIn:true})">用内置资料继续</button></div>

        <div class="agent-undo"><button v-if="canUndo" class="link-button" :disabled="busy" @click="undoActions">撤销上次助手调整</button><button v-if="canUndoPlan" class="link-button" :disabled="busy" @click="emit('undo-plan')">撤销上次生成计划</button></div>
        </div>
        <div v-if="desktop" class="agent-composer-area"><div v-if="selectedSkill?.skill||reviseDraft" class="agent-selected-skill"><span>{{selectedSkill?.skill?.title||'补充当前预览'}}</span><small v-if="reviseDraft">发送后更新当前预览</small></div>
          <form class="agent-composer" @submit.prevent="ask()"><textarea ref="composer" v-model="question" rows="2" maxlength="8000" :disabled="busy" aria-label="学习问题" data-tour="agent-composer" placeholder="给小砚发消息，或添加图片…"></textarea><div class="agent-composer-bottom"><AgentSkillMenu :disabled="busy" @choose="skill=>chooseSkill(skill)" @example="skill=>chooseSkill(skill,true)" @image="imagePicker?.click()" @guide="emit('guide')"/><input ref="imagePicker" class="skill-image-input" type="file" accept="image/jpeg,image/png,image/webp" multiple :disabled="busy" aria-label="添加错题、笔记和课表图片" @change="addImages"><button v-if="!configured" type="button" class="sf-button primary agent-settings-link" @click="emit('connect')">连接模型</button><button v-else type="submit" class="sf-button primary" :disabled="(!question.trim()&&!images.length)||busy">{{loading?'思考中…':'发送'}}<span aria-hidden="true">↑</span></button></div></form>
          <NoteImages :attachments="images" :editable="!busy" @remove="id=>{images=images.filter(image=>image.id!==id);}"/><p v-if="preparingImages" class="setting-hint">正在压缩截图…</p><p v-if="images.length" class="setting-hint">{{imageHint}}</p>

        </div>
      </section>
      <aside class="agent-dayrail" aria-label="今日学习摘要">
        <section v-if="messages.length||activeDraft" class="agent-day-card"><div class="agent-section-label">{{today.replaceAll('-',' / ')}}</div><div class="agent-day-title"><h2>今日任务</h2><button class="link-button" @click="emit('navigate','today')">查看全部 ↗</button></div><div class="agent-progress"><strong>{{doneToday}}<span> / {{todayTasks.length}}</span></strong><small>已完成</small></div><div class="agent-progress-track"><span :style="{width:(todayTasks.length?doneToday/todayTasks.length*100:0)+'%'}"></span></div><button v-for="task in todayTasks.slice(0,3)" :key="task.id" class="agent-task" @click="task.done?emit('navigate','today'):emit('focus',task.id)"><span class="agent-task-check" :class="{done:task.done}"><AppIcon v-if="task.done" name="check"/></span><span><strong>{{task.title}}</strong><small>{{task.subject||taskCategoryLabel(task)}} · {{task.done?'已完成':'今日剩余 '+remainingOnDay(task,today,state.sessions)+' 分钟'}}</small></span><span>↗</span></button><p v-if="!todayTasks.length" class="setting-hint">今天还没有安排。</p><button v-if="overdue" class="agent-overdue" @click="prepare('只把已逾期且可移动的任务按原日期顺序排到最近空档，给我预览。')">{{overdue}} 项待办需要重新安排 <span>→</span></button></section>
        <button v-if="!messages.length&&!activeDraft&&overdue&&configured" class="agent-overdue" @click="prepare('只把已逾期且可移动的任务按原日期顺序排到最近空档，给我预览。')">重新安排 {{overdue}} 项逾期任务 →</button>
        <div class="agent-quote-card"><DailyQuote :date="today" :appearance="state.settings?.appearance"/></div>
        <section v-if="examEnabled" class="agent-journey"><StudyScenery/><span>{{state.profile?.examYear}} 考研</span><strong v-if="examDays!==null">还有 {{examDays}} 天</strong><small>{{state.examDateEstimated?'按预计日期规划，等待官方公布':'一步一步，走到想去的地方'}}</small></section>
      </aside>
    </div>
  </div>
  <Teleport to=".app-shell">
    <div v-if="active&&activeDraft&&previewOpen" class="agent-preview-backdrop" @click.self="previewOpen=false">
      <section class="agent-preview-dialog" role="dialog" aria-modal="true" aria-label="待确认任务清单">
        <header class="agent-preview-heading"><div><span class="agent-section-label">小砚 · 等待确认</span><h2>调整清单</h2><p>检查下面的任务和安排；确认前不会写入日程。</p></div><button type="button" ref="previewClose" class="agent-preview-close" aria-label="关闭清单" @click="previewOpen=false">×</button></header><div v-if="activeDraft" class="agent-preview-options">
           <span v-if="expiredDraft" class="setting-hint">日程或学习档案已变化，请重新核对预览。</span>
           <span v-if="loading" class="setting-hint">保留上次预览，等待本轮结果</span>
           <template v-else>
             <button class="link-button" :disabled="busy" @click="revisePreview">补充条件</button>
             <button v-if="draft?.proposal.actions.length===1&&draft.proposal.actions[0].type==='move_tasks'" class="link-button" :disabled="busy" @click="editMove">编辑改期条件</button>
           </template>
         </div>
         <form v-if="moveEdit" class="assistant-preview agent-move-edit" @submit.prevent="recalculateMove()">
           <h3>编辑改期条件</h3>
           <label v-if="!moveEdit.dateMap">移到 <input v-model="moveEdit.date" type="date" :min="today" required :disabled="busy"></label>
           <label>学习时段 <select v-model="moveEdit.period" :disabled="busy"><option value="">任意可用时段</option><option value="morning">上午</option><option value="afternoon">下午</option><option value="evening">晚上</option></select></label>
           <label v-for="(task,index) in state.tasks.filter(task=>moveEdit.candidateIds.includes(task.id))" :key="task.id"><input v-model="moveEdit.ids" type="checkbox" :value="task.id" :disabled="busy"> {{index+1}}. {{task.title}} · {{moveEdit.source||task.due}}<input v-if="moveEdit.dateMap" v-model="moveEdit.dateMap.find(item=>item.id===task.id).date" type="date" :min="today" :aria-label="`调整${task.title}的日期`" :disabled="busy"></label>
           <p class="setting-hint">重复任务只调整勾选的那一次。分段任务保留原有时段结构。</p>
           <div class="assistant-actions"><button class="sf-button primary" type="submit" :disabled="busy||!moveEdit.ids.length">重新核对</button><button class="sf-button secondary" type="button" @click="moveEdit=null">返回</button></div>
         </form>
        <section v-if="toolDraft" class="assistant-preview" aria-label="智能体工具操作预览"><h3>{{deletion?'清理逾期任务':toolDraft.proposal.request.name==='create_task_series'?'重复任务清单':'确认工具操作'}}</h3>
          <template v-if="deletion">
            <p>{{deletion.changes.length?'仅删除今天之前已逾期的未完成任务及其提醒，保留历史专注记录。':'没有可删除的逾期任务。'}}</p>
            <article v-for="change in cleanupRows(deletion.changes)" :key="change.id" class="assistant-change">
              <strong>{{change.before.title}}</strong> · {{previewTime(change.before)}} {{change.before.subject}}
            </article>
            <p v-for="item in cleanupRows(deletion.skipped)" :key="item.id">保留「{{item.title}}」 · {{item.reason}}</p>
            <div v-if="Math.max(deletion.changes.length,deletion.skipped.length)>cleanupSize" class="assistant-actions">
              <button class="link-button" :disabled="!cleanupPage" @click="cleanupPage--">上一页</button>
              第 {{cleanupPage+1}} 页 · 共删除 {{deletion.changes.length}} 项，保留 {{deletion.skipped.length}} 项
              <button class="link-button" :disabled="(cleanupPage+1)*cleanupSize>=Math.max(deletion.changes.length,deletion.skipped.length)" @click="cleanupPage++">下一页</button>
            </div>
          </template><p class="setting-hint">尚未保存，确认时会再次核对日程。</p><p v-if="toolDraft.proposal.request.name==='create_task_series'" class="setting-hint">{{repeatRuleLabels[toolDraft.proposal.request.args.rule]}} {{toolDraft.proposal.request.args.items?.length||1}} 项 × {{toolDraft.proposal.request.args.count}} 次 · 共 {{toolDraft.proposal.changes.length}} 项任务；可逐项核对日期、科目和时长。</p><dl class="tool-field-changes"><div v-for="field in toolFieldChanges" :key="field.key"><dt>{{field.label}}</dt><dd>{{field.before}} → {{field.after}}</dd></div></dl><template v-if="toolDraft.proposal.updates.tasks"><article v-for="task in toolDraft.proposal.changes.map(change=>change.after)" :key="task.id" class="assistant-change"><strong>{{task.title}}</strong><p>{{state.tasks.some(before=>before.id===task.id)?'修改任务':'新增任务'}} · {{task.subject||taskCategoryLabel(task)}} · {{task.due}} {{task.start||'未固定时段'}}–{{task.end||''}} · {{task.minutes}}分钟 · {{task.done?'已完成':'待完成'}}</p><p v-if="task.description">{{task.description}}</p><p v-if="task.deadline">截止：{{task.deadline}}</p><p v-if="task.completionCriteria">完成标准：{{task.completionCriteria}}</p></article></template><p v-if="toolDraft.proposal.request.name==='create_reminder'">任务：{{state.tasks.find(task=>task.id===toolDraft.proposal.request.args.taskId)?.title}}；开始前 {{toolDraft.proposal.request.args.minutesBefore}} 分钟提醒。请保持通知权限开启。</p><p v-if="focusPreviewTask">{{toolDraft.proposal.focusAction.name==='start_study_session'?'开始':'结束并保存'}}「{{focusPreviewTask.title}}」的专注计时。<br>计划日期 · {{previewTime(focusPreviewTask)}}</p><div class="assistant-actions"><button class="sf-button primary" :disabled="busy||expiredDraft||!!moveEdit||(deletion&&!deletion.changes.length)" @click="confirmTool">{{deletion?'确认删除 '+deletion.changes.length+' 项':'确认执行工具'}}</button><button class="sf-button secondary" :disabled="busy" @click="cancel">取消工具操作</button></div></section>
                 <section v-if="draft" class="assistant-preview" role="region" aria-label="助手调整预览">
          <div class="panel-heading"><div><h3>助手调整预览</h3><p>以下内容尚未写入，确认后才会修改任务和常用时间表。</p></div></div>
          <section v-if="draft.proposal.conflicts?.length" class="assistant-conflicts" aria-label="时间冲突与可选方案">
            <h4>需要先解决 {{draft.proposal.conflicts.length}} 项时间冲突</h4>
            <p class="setting-hint">指定时间与课表、任务或事件冲突，原安排保持不变；请选择候选时段后重新核对，不会自动改期。</p>
            <article v-for="(conflict,index) in draft.proposal.conflicts" :key="`${conflict.actionIndex}-${conflict.taskId}-${conflict.blockId||''}`" class="assistant-conflict">
              <strong>{{conflict.title}}</strong>
              <p>原安排：{{conflict.original.due}} {{conflict.original.start?'· '+conflict.original.start+'–'+conflict.original.end:'· 未固定时段'}}</p>
              <p>请求时段：{{conflict.requested.date}} · {{conflict.requested.start}}–{{conflict.requested.end}}</p>
              <p class="form-error" role="alert">{{conflict.reason}}</p>
              <ul v-if="conflict.sources?.length" class="assistant-conflict-sources"><li v-for="(source,sourceIndex) in conflict.sources" :key="sourceIndex">{{source.reason}}</li></ul>
              <p v-if="conflict.shortage" class="setting-hint">缺口：{{conflict.shortage.reason||conflict.shortage}}</p>
              <div v-if="conflict.candidates?.length" class="assistant-conflict-options" aria-label="候选时段">
                <button v-for="(candidate,candidateIndex) in conflict.candidates" :key="`${candidate.date}-${candidate.start}-${candidate.blockId||''}`" type="button" :disabled="busy||expiredDraft" @click="chooseConflictCandidate(index,candidate)">
                  {{candidate.tier==='next-day'?'次日':'同日'}} {{candidate.date}} {{candidate.start}}–{{candidate.end}}
                </button>
              </div>
              <p v-else class="setting-hint">在允许的范围内没有可用候选。可以补充其他日期或缩短时长，也可以取消后调整课表与已有任务。</p>
            </article>
          </section>
          <p v-if="draft.proposal.counts" class="assistant-counts" aria-label="清单统计">本次匹配 {{draft.proposal.counts.matched}} 项 · 变更 {{draft.proposal.counts.changed}} 项 · 未变化 {{draft.proposal.counts.unchanged}} 项 · 跳过 {{draft.proposal.counts.skipped}} 项 · 冲突 {{draft.proposal.counts.conflicts}} 项</p>
          <section v-if="draft.proposal.preferences" class="assistant-preferences"><h4>学习偏好修改</h4><p v-for="(value,key) in draft.proposal.preferences.after" :key="key"><strong>{{PREFERENCE_LABELS[key]}}</strong><br>{{draft.proposal.preferences.before[key]??'使用默认设置'}} → {{key==='studyPreference'&&value===''?'清空备注':value}}</p><p class="setting-hint">仅修改列出的偏好；现有任务和课表不会自动移动。</p></section>
          <div v-if="displayChanges.length" class="assistant-change-list">
            <p v-if="draft.proposal.rolling" class="setting-hint">{{draft.proposal.reply}} · 整批确认后可撤销</p>
            <p v-else class="setting-hint assistant-selection-hint">共 {{displayChanges.length}} 项，已勾选 {{draft.proposal.changes.length}} 项将保存；取消勾选会重新检查依赖，未勾选项保持原安排。</p>
            <div v-for="group in groupedChanges" :key="group.date" class="assistant-change-group">
              <h4 class="assistant-date-heading">{{group.date}}<span>{{group.items.length}} 项</span></h4>
              <article v-for="change in group.items" :key="change.id" class="assistant-change" :class="{deselected:!selectedChangeSet.has(change.id)}">
                <label v-if="!draft.proposal.rolling" class="assistant-change-select"><input type="checkbox" :checked="selectedChangeSet.has(change.id)" :disabled="busy||expiredDraft" :aria-label="`保留 ${change.before.title} 的调整`" @change="toggleChangeSelection(change.id,$event.target.checked)"></label>
                <div class="assistant-change-body"><strong>{{change.before.title}}</strong><p><span>原安排：{{previewTime(change.before)}}</span><span aria-hidden="true"> → </span><span>调整后：{{previewTime(change.after)}}</span></p><p v-if="draft.proposal.rolling" class="setting-hint">{{change.reason}}</p><p v-else class="assistant-change-duration"><template v-if="change.before.minutes!==change.after.minutes">时长 {{change.before.minutes}} → {{change.after.minutes}} 分钟（{{change.after.minutes>change.before.minutes?'+':''}}{{change.after.minutes-change.before.minutes}}）</template><template v-else>时长保持 {{change.after.minutes}} 分钟</template><button v-if="selectedChangeSet.has(change.id)" type="button" class="link-button assistant-change-edit-toggle" :disabled="busy||expiredDraft" @click="openChangeEdit(change)">编辑时间</button></p>
                  <form v-if="editingChangeId===change.id" class="assistant-change-edit" @submit.prevent="saveChangeEdit(change)">
                    <template v-if="changeEdit.blocks?.length">
                      <fieldset v-for="(block,index) in changeEdit.blocks" :key="block.id">
                        <legend>第 {{index+1}} 段</legend>
                        <label>日期 <input type="date" v-model="block.date" :min="today" required></label>
                        <label>开始 <input type="time" v-model="block.start" required></label>
                        <label>结束 <input type="time" v-model="block.end" required></label>
                      </fieldset>
                    </template>
                    <template v-else>
                    <label>日期 <input v-model="changeEdit.date"  type="date" :min="today" :disabled="busy"></label>
                    <label>开始 <input v-model="changeEdit.start" type="time" :disabled="busy"></label>
                    <label>结束 <input v-model="changeEdit.end" type="time" :disabled="busy"></label>
                    </template>
                    <p class="setting-hint">修改后重新校验冲突与依赖。</p>
                    <p v-if="changeEditError" class="form-error" role="alert">{{changeEditError}}</p>
                    <div class="assistant-actions"><button class="sf-button primary" type="submit" :disabled="busy">保存并重算</button><button class="sf-button secondary" type="button" :disabled="busy" @click="closeChangeEdit">取消编辑</button></div>
                  </form>
                </div>
              </article>
            </div>
          </div>
          <section v-if="draft.proposal.skipped?.length" class="assistant-skipped" aria-label="未纳入的项"><h4>未纳入 {{draft.proposal.skipped.length}} 项</h4><ul><li v-for="item in draft.proposal.skipped" :key="item.taskId||item.id"><strong>{{item.title}}</strong>：{{item.reason}}</li></ul></section>
          <div v-if="draft.proposal.timetable" class="assistant-timetable">
            <section><h4>原常用时间表</h4><ul v-if="draft.proposal.timetable.before?.windows?.length"><li v-for="window in draft.proposal.timetable.before.windows" :key="window.id">{{windowText(window)}}</li></ul><p v-else class="subtle">未设置常用时间表</p></section>
            <section><h4>调整后常用时间表</h4><ul><li v-for="window in draft.proposal.timetable.after.windows" :key="window.id">{{windowText(window)}}</li></ul></section>
          </div>
          <div class="assistant-actions"><button type="button" class="sf-button primary" :disabled="busy||expiredDraft||!!moveEdit||!!draft.proposal.conflicts?.length||(displayChanges.length&&!draft.proposal.changes.length)" @click="confirmActions">{{applying?'正在保存…':'确认应用调整'}}</button><button type="button" class="sf-button secondary" :disabled="applying" @click="cancel">取消调整</button></div>
        </section>

        <section v-if="planDraft" class="assistant-preview agent-plan-preview" aria-label="智能体计划预览"><div class="agent-section-label">规划工具 · 待确认</div><h3>把目标拆成 {{planDraft.preview.created.length}} 项任务</h3><p>{{planDraft.preview.summary}}</p><p class="setting-hint">{{planDraft.input.startDate}} — {{planDraft.input.endDate}} · 按课表空档与已有任务安排</p>
          <button v-if="!editingPlan" type="button" class="link-button" :disabled="busy||expiredDraft" @click="editPlan">勾选与编辑任务</button>
          <form v-if="editingPlan" @submit.prevent="recalculatePlan">
            <p>仅重新安排勾选项，原来未排入的任务不会加入。核对新预览后再确认。</p>
            <fieldset v-for="(item,index) in editingPlan" :key="index" class="plan-pick" :disabled="busy">
              <label><input v-model="item.selected" type="checkbox"/> {{item.subject}} · 第 {{index+1}} 项</label>
              <input v-model.trim="item.title" aria-label="任务标题" :disabled="!item.selected" required maxlength="60"/>
              <input v-model="item.date" aria-label="计划日期" type="date" :min="planDraft.input.startDate" :max="planDraft.input.endDate" :disabled="!item.selected" required/>
              <label>分钟 <input v-model.number="item.minutes" aria-label="计划分钟" type="number" min="15" max="90" step="5" :disabled="!item.selected" required/></label>
            </fieldset>
            <p v-if="planEditError" role="alert">{{planEditError}}</p>
            <div class="assistant-actions"><button class="sf-button primary" :disabled="busy||expiredDraft">重新预览（{{editingPlan.filter(t=>t.selected).length}}）</button><button type="button" class="sf-button secondary" :disabled="busy" @click="editingPlan=null;planEditError=''">放弃编辑</button></div>
          </form>
          <template v-else>
          <details v-if="planConditions" class="agent-plan-day"><summary>查看采用的规划条件与课表空档</summary>
            <p>科目：{{planConditions.subjects.join('、')}}</p>
            <p>学习日：{{planConditions.weekdays.map(day=>'周'+'日一二三四五六'[day]).join('、')}}</p>
            <p v-if="planConditions.restDates.length">额外休息日：{{planConditions.restDates.join('、')}}</p>
            <ul class="plan-capacity-list"><li v-for="day in planConditions.capacity" :key="day.date">{{day.date}} · {{day.rest?'休息，不新增任务':`课表空档约 ${day.remainingMinutes} 分钟（已有任务 ${day.existingMinutes} 分钟）`}}</li></ul>
            <p v-if="planConditions.school||planConditions.major||planConditions.score">报考目标：{{[planConditions.school,planConditions.major,planConditions.score&&planConditions.score+' 分'].filter(Boolean).join(' · ')}}</p>
            <p v-if="planConditions.reviewTopics?.length">待复习错题 · {{planConditions.reviewTopics.map(item=>item.subject+' '+item.topic+'（'+item.due+' 道）').join('、')}}</p>
            <p v-if="planConditions.preparation?.examDate">备考阶段：{{planConditions.preparation?.stage}}<span v-if="planConditions.preparation?.dateEstimated">（参考预计考试日期）</span></p>
            <p v-if="planConditions.preferences">学习偏好：{{planConditions.preferences}}</p>
            <p v-for="item in planConditions.recentStudy.subjects" :key="item.subject">{{item.subject}}近 14 天：{{item.sessionCount?item.activeDays+' 天有记录，专注 '+item.actualMinutes+' 分钟':'暂无专注记录'}}<span v-if="item.typicalSessionMinutes"> · 平均每次约 {{item.typicalSessionMinutes}} 分钟</span></p>
            <div v-for="course in planConditions.courses" :key="course.subject"><p>{{course.subject}}<span v-if="course.targetScore"> · 目标 {{course.targetScore}} 分</span></p><p v-for="(book,index) in course.books.filter(book=>book.title||book.chapter)" :key="index">{{book.title}} {{book.chapter}}<span v-if="book.completedChapters?.length"> · 已完成：{{book.completedChapters.join('、')}}</span><span v-if="book.pendingChapters?.length"> · 已有待办：{{book.pendingChapters.join('、')}}</span></p></div>
          </details><details v-for="([date,tasks],index) in planDays" :key="date" :open="index===0" class="agent-plan-day"><summary>{{date}} · {{tasks.length}} 项 · {{tasks.reduce((total,task)=>total+task.minutes,0)}} 分钟</summary><article v-for="task in tasks" :key="task.id" class="agent-plan-row"><time>{{task.start}}–{{task.end}}</time><span><strong>{{task.title}}</strong><small>{{task.subject||taskCategoryLabel(task)}} · {{task.minutes}} 分钟</small><small v-if="task.chapterLink">完成后更新教材：{{task.chapterLink.book}} · {{task.chapterLink.chapter}}</small><small v-if="task.description">{{task.description}}</small></span></article></details>
          <details v-if="planDraft.preview.unscheduled?.length" open class="agent-plan-day"><summary>未排入 {{planDraft.preview.unscheduled.length}} 项 · 确认后只保存已排入的任务</summary><ul class="plan-capacity-list"><li v-for="(task,index) in planDraft.preview.unscheduled" :key="index">{{task.title}} · {{task.minutes}} 分钟<br><small>{{task.requestedDate}} 起 · {{task.reason}}</small></li></ul></details>
          <p class="setting-hint">尚未写入日程。确认时再次核对当前任务与可用时间。</p><div class="assistant-actions"><button class="sf-button primary" :disabled="busy||expiredDraft||!!moveEdit" @click="confirmPlan">{{planDraft.preview.unscheduled?.length?'只加入已排入的任务':'确认加入日程'}}</button><button class="sf-button secondary" :disabled="busy" @click="cancel">取消计划</button></div></template></section>
               </section>
    </div>
  </Teleport></template>
