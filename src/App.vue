<script setup>
const brandIcon = import.meta.env.BASE_URL + 'icon-192.png';
import { computed, defineAsyncComponent, provide, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import TodayOverview from './pages/TodayOverview.vue';
const StudyPlan=defineAsyncComponent(()=>import('./pages/StudyPlan.vue'));
import FocusTimer from './pages/FocusTimer.vue';
const StudyNotes=defineAsyncComponent(()=>import('./pages/StudyNotes.vue'));
const StudyCalendar=defineAsyncComponent(()=>import('./pages/StudyCalendar.vue'));
const StudyStats=defineAsyncComponent(()=>import('./pages/StudyStats.vue'));
const StudyAI=defineAsyncComponent(()=>import('./pages/StudyAI.vue'));
const StudySettings=defineAsyncComponent(()=>import('./pages/StudySettings.vue'));
const StudySquare=defineAsyncComponent(()=>import('./pages/StudySquare.vue'));
const StudyGrowth=defineAsyncComponent(()=>import('./pages/StudyGrowth.vue'));
const StudyAccount=defineAsyncComponent(()=>import('./pages/StudyAccount.vue'));
import TaskEditor from './components/TaskEditor.vue';
import NoteReader from './components/NoteReader.vue';
import NoteImages from './components/NoteImages.vue';
import {validateGrowthSnapshot,cleanGoals,cleanExams,cleanTimetable} from './lib/growth-contract.mjs';
import {chapterTask,examReviewFields,weeklyTaskBatch,materializeReplan,undoReplan,sameRecord} from './lib/growth.mjs';
import StudyDocument from './components/StudyDocument.vue';
import {daysUntilExam} from './lib/exam.mjs';
import {DAY_CLOCK} from './lib/day-clock.mjs';
import NoteEditor from './components/NoteEditor.vue';
import UserAvatar from './components/UserAvatar.vue';
import {taskDetails} from './lib/task-details.mjs';
import {validAvatar} from './lib/avatar.mjs';
import AppIcon from './components/AppIcon.vue';
import {rescheduleTasks} from './lib/task-actions.mjs';
import {noteIsDue} from './lib/notes.mjs';
import {suggestAdaptivePlan,reviewTaskCandidates} from './lib/learning.mjs';
import {rebaseStudyState} from './lib/rebase.mjs';
import { createTaskBatch, createTaskInstances, detectConflict, localDay, suggestSchedule, suggestRecovery, validateTaskFields } from './lib/planner.mjs';
import { normalizeNoteInput, reviewNote } from './lib/notes.mjs';
import { BACKUP_FORMAT, createBackup, parseBackup } from './lib/backup.mjs';
import { checkpointFocus, emptyFocus, finishFocus, FOCUS_CHECKPOINT_MS, FOCUS_INTERRUPTION_MS, focusElapsedSeconds, normalizeFocus, pauseFocus, POMODORO_SECONDS, restoreFocus, startFocus } from './lib/focus-core.mjs';
import { copyStudySnapshot, createSaveQueue } from './lib/save-queue.mjs';
import {scheduleAIPlan,undoAIPlan} from './lib/ai-planner.mjs';
import {applyOverdueRecovery,undoOverdueRecovery} from './lib/overdue-recovery.mjs';

import {SUBJECTS_KEY,getSubjects,changeSubjects} from './lib/subjects.mjs';
import {initialState,BROWSER_STATE_KEY} from './lib/initial-state.mjs';
const subjects=computed(()=>getSubjects(state.value||{}));
provide(SUBJECTS_KEY,subjects);
// State is replaced immutably by commit(); deep reactive proxies are neither
// needed nor safe for Electron IPC structured cloning.
const state = shallowRef(null);
const initializing = ref(true);
const dataError = ref('');
const editorOpen = ref(false);
const editingTask = ref(null);
const editorError = ref('');
const deleteCandidate = ref(null);
const noteEditorOpen = ref(false);
const editingNote = ref(null);
const readingNoteId=ref(null);
const readingNote=computed(()=>state.value?.notes.find(n=>n.id===readingNoteId.value)||null);
function readNote(note){readingNoteId.value=note.id;}
const noteError = ref('');
const noteDeleteCandidate = ref(null);
const confirmDiscard = ref(false);
const reviewCandidate=ref(null),reviewRevealed=ref(false),reviewQueue=ref([]),reviewTotal=ref(0),reviewTaskIds=ref([]);
const toastText = ref('');
const commandOpen=ref(false),commandQuery=ref('');
const undoEntries=ref([]);
const plannerEpoch=ref(0),aiPlanHistory=ref([]);
const adjustmentHistory=ref([]);
const overdueHistory=ref([]);
let applyingAdjustment=false;
let applyingAIPlan=false;
const commandResults=computed(()=>{
 const q=commandQuery.value.trim().toLowerCase();
 if(!q)return [];
 return [...(state.value?.tasks||[]).filter(t=>[t.title,t.subject,t.due,t.description,...(t.checklist||[]).map(s=>s.title)].some(v=>String(v).toLowerCase().includes(q))).map(t=>({type:'任务',record:t})),
 ...(state.value?.notes||[]).filter(n=>[n.title,n.tags,n.subject,n.knowledgePoint].some(v=>String(v).toLowerCase().includes(q))).map(n=>({type:'笔记',record:n}))].slice(0,30);
});
function chooseSearch(item){commandOpen.value=false;if(item.type==='任务'){navigate('plan');chooseDate(item.record.due);openEdit(item.record);}else{navigate('notes');readNote(item.record);}}
function rememberDelete(collection,records){undoEntries.value=[...undoEntries.value.slice(-19),{collection,records:copyStudySnapshot(records)}];}
function undoDelete(){
 const entry=undoEntries.value.at(-1);if(!entry||!state.value||dataError.value)return;
 const ids=new Set(state.value[entry.collection].map(r=>r.id));
 const restoring=entry.records.filter(r=>!ids.has(r.id));
 if(!commitGrowth({[entry.collection]:[...state.value[entry.collection],...restoring]}))return;
 undoEntries.value=undoEntries.value.slice(0,-1);notify('已恢复删除的记录');
}
function openCommands(){commandQuery.value='';commandOpen.value=true;}

const timerNow = ref(Date.now());
provide(DAY_CLOCK,computed(()=>localDay(new Date(timerNow.value))));
const backupFileInput=ref(null);
const externalBusy=ref(false);
const cloudInfo=ref({configured:false,user:null,managed:false,canRemember:false});
const cloudHistory=ref([]);
const syncStatus=ref({state:'idle',error:'',conflicts:[],lastSuccess:null});
const updateStatus=ref({configured:false,state:'unavailable',reason:'尚未配置正式发布地址'});
const localBackups=ref([]);
const windowStudyflowIsDesktop = !!window.studyflowDesktop;
const mobileRuntime=window.studyflowDesktop?.platform==='mobile';
const mobileMoreOpen=ref(false);
const mobileTabs=[{id:'home',name:'今天'},{id:'plan',name:'计划'},{id:'focus',name:'专注'},{id:'notes',name:'错题'},{id:'square',name:'广场'},{id:'ai',name:'助手'}];
let mobileBackground=false;
let activeWorkspaceId=null;
let hydrationBase=null;
let removeSyncListener=null,removeQuitListener=null,removeSuspendListener=null,removeWidgetListener=null,removeLifecycleListener=null;
const saveQueue = createSaveQueue(async (snapshot,base) => {
 const result=await window.studyflowDesktop.saveData(snapshot,base,activeWorkspaceId);
 if(result?.ok&&result.data&&state.value&&(!result.workspaceId||result.workspaceId===activeWorkspaceId)){
   const merged=rebaseStudyState(snapshot,state.value,result.data);
   if(JSON.stringify(merged)!==JSON.stringify(state.value)){state.value=merged;stateRevision++;}
 }
 return result;
},
  error => { dataError.value = `SQLite 保存失败：${error.message}`; });
let toastTimer = null;
let focusTicker = null;
let lastTickAt = Date.now();
let lastTickMonotonic = 0;

let stateRevision=0;

const navPrimary = [
  { id: 'home', name: '今日总览', symbol: '▦' },
  { id: 'plan', name: '学习计划', symbol: '▤' },
  { id: 'focus', name: '专注计时', symbol: '◷' },
  { id: 'notes', name: '错题与笔记', symbol: '▣' },
  { id: 'calendar', name: '学习日历', symbol: '▦' },
];
const navSecondary = [{id:'settings',name:'设置',symbol:'⚙'}];
const pageNames={stats:'学习统计',ai:'学习助手',account:'账号与同步',settings:'设置'};
navPrimary.push({id:'growth',name:'学习成长',symbol:'▥'},{id:'stats',name:'学习统计',symbol:'▥'},{id:'square',name:'学习广场',symbol:'□'},{id:'ai',name:'学习助手',symbol:'□'});
const activePage = computed(() => state.value?.page || 'home');
const isNativePage = computed(() => ['home','plan','focus','notes','calendar','stats','ai','square','growth','account','settings'].includes(activePage.value));
const activeName = computed(() => [...navPrimary,...navSecondary].find(n => n.id === activePage.value)?.name || pageNames[activePage.value] || '今日总览');
const isDark = computed(() => state.value?.theme === 'dark');
const focusDraft = computed(() => normalizeFocus(state.value?.focusDraft, state.value?.tasks));
const profile=computed(()=>({nickname:state.value?.profile?.nickname||'考研同学',examYear:state.value?.profile?.examYear||2028,avatar:state.value?.profile?.avatar||''}));

function queueDesktopSave(snapshot,base=null){
 if(window.studyflowDesktop?.saveData)saveQueue.enqueue(snapshot,base);
 else {try{localStorage.setItem(BROWSER_STATE_KEY,JSON.stringify(snapshot));}catch{dataError.value='本地存储已满，请导出备份后清理空间。';}}
}
async function loadDesktopData(){
 plannerEpoch.value++;aiPlanHistory.value=[];adjustmentHistory.value=[];overdueHistory.value=[];
 try{
  const bridge=window.studyflowDesktop;
  const result=bridge?.loadData?await bridge.loadData():{ok:true,data:JSON.parse(localStorage.getItem(BROWSER_STATE_KEY)||localStorage.getItem('studyflow-demo-v1')||'null')};
  if(!result?.ok)throw new Error(result?.error||'无法读取学习数据');
  activeWorkspaceId=result.workspaceId||null;hydrationBase=result.data||null;
  state.value=initialState(result.data);queueDesktopSave(state.value,hydrationBase);syncReminder(state.value);hydrationBase=null;initializing.value=false;bridge?.flushWidgetActions?.();
  if(state.value.focusDraft?.status==='running'){commit({focusDraft:restoreFocus(state.value.focusDraft,state.value.tasks)});notify('已恢复上次专注进度，计时安全暂停');}
  if(bridge?.cloudStatus){
   cloudInfo.value=await bridge.cloudStatus();
   const configuration=state.value.cloudConfig;
   if(configuration?.provider==='cloudbase'&&configuration.envId&&configuration.anonKey&&!cloudInfo.value.managed){const result=await bridge.configureCloud(configuration);if(result?.ok)cloudInfo.value=await bridge.cloudStatus();}
   await refreshLocalBackups();await refreshUpdateStatus();scheduleCloudSync();
  }
 }catch(error){dataError.value=`数据库加载失败，为保护现有数据已暂停：${error.message}`;initializing.value=false;}
}

function commit(updates) {
  if (!state.value || dataError.value) return;
  const previous=state.value;
  const snapshot = { ...state.value, ...copyStudySnapshot(updates) };
  state.value = snapshot;
  stateRevision++;
  queueDesktopSave(snapshot,previous);
  syncReminder(snapshot);
  // The main process persists the queue and schedules every saved content change.
}

function retryDatabaseSave() {
  if (!state.value) return;
  dataError.value = '';
  saveQueue.retry(state.value);
  notify('正在重新尝试保存…');
}

function notify(message) {
  toastText.value = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastText.value = ''; }, 2800);
}

function navigate(page) { mobileMoreOpen.value=false;if (state.value && !dataError.value){commit({page});document.querySelector('.content-container')?.scrollTo({top:0});} }
function quickAdd(fields,done){saveTask({fields,repeat:'none',count:1,editId:null});done?.(editorError.value);}
function quickAddMany(fieldsList,done){
 if(!state.value||dataError.value){done?.('数据暂时无法保存，请先处理保存错误。');return;}
 const result=createTaskBatch(state.value.tasks,fieldsList);
 if(result.error){done?.(result.error);return;}
 commit({tasks:[...state.value.tasks,...result.created],selectedDate:fieldsList[0].due});
 notify(`已创建 ${result.created.length} 项学习任务`);done?.('');
}
function commitGrowth(updates,done){
 try{
  if(!state.value||dataError.value||externalBusy.value)throw new Error('数据暂时无法修改，请先完成当前保存或账号操作');
  validateGrowthSnapshot({...state.value,...updates});
  if(JSON.stringify({...state.value,...updates}).length>8000000)throw new Error('学习数据已超过 8 MB，请导出备份并整理图片');
  commit(updates);done?.('');return true;
 }catch(e){done?.(e.message);if(!done)notify(e.message);return false;}
}
function saveGrowthGoal(record,done,baseline){
 try{
  const goal=cleanGoals([record])[0];
  if(!subjects.value.includes(goal.subject))throw new Error('目标科目已变更，请重新选择');
  const old=state.value.goals.find(g=>g.id===goal.id);
  if(baseline&&!sameRecord(old,baseline))throw new Error('目标已在其他位置修改，请取消编辑后重新打开');
  if(old&&old.subject!==goal.subject&&state.value.tasks.some(t=>t.goalId===goal.id))throw new Error('该目标已有关联任务，请保留原科目或在设置中统一重命名科目');
  const goals=old?state.value.goals.map(g=>g.id===goal.id?goal:g):[goal,...state.value.goals];
  if(commitGrowth({goals},done))notify('目标已保存');
 }catch(e){done?.(e.message);}
}
function changeGoalChapter({goalId,chapterId,done}){
 const goal=state.value.goals.find(g=>g.id===goalId);if(!goal)return;
 commitGrowth({goals:state.value.goals.map(g=>g.id===goalId?{...g,chapters:g.chapters.map(c=>c.id===chapterId?{...c,done}:c)}:g)});
}
function deleteGrowthRecord(collection,record){
 if(!window.confirm(`删除「${record.title}」？已有学习任务和专注记录会保留，可通过撤销删除恢复。`))return;
 const actual=state.value[collection].find(r=>r.id===record.id);if(!actual)return;
 if(commitGrowth({[collection]:state.value[collection].filter(r=>r.id!==record.id)})){rememberDelete(collection,[actual]);notify('记录已删除，已有任务保留');}
}
function addChapterTask(input){try{const fields=chapterTask(state.value,input.goalId,input.chapterId);quickAddMany([fields],error=>{if(error)notify(error);});}catch(e){notify(e.message);}}
function saveTimetable(record,done,baseline){try{if(!sameRecord(state.value.settings.studyTimetable||null,baseline||null))throw new Error('时间表已在其他位置修改，请先放弃修改并重新编辑');commitGrowth({settings:{...state.value.settings,studyTimetable:cleanTimetable(record)}},done);}catch(e){done?.(e.message);}}
function saveGrowthExam(record,done,baseline){
 try{const exam=cleanExams([record])[0];if(exam.date>localDay())throw new Error('模考日期不能晚于今天');if(!subjects.value.includes(exam.subject))throw new Error('模考科目已变更');
 if(baseline&&!sameRecord(state.value.exams.find(e=>e.id===exam.id),baseline))throw new Error('模考记录已在其他位置修改，请重新打开编辑');
 const exists=state.value.exams.some(e=>e.id===exam.id);const exams=exists?state.value.exams.map(e=>e.id===exam.id?exam:e):[exam,...state.value.exams];if(commitGrowth({exams},done))notify('模考成绩已保存');
 }catch(e){done?.(e.message);}
}
function addExamReview(id){try{const fields=examReviewFields(state.value,id);if(!fields.length){notify('已生成全部失分点的复习任务，或尚未记录失分点');return;}quickAddMany(fields,error=>{if(error)notify(error);});}catch(e){notify(e.message);}}
function addWeeklyTasks(report){try{const result=weeklyTaskBatch(state.value,report);if(result.error)throw new Error(result.error);if(commitGrowth({tasks:[...state.value.tasks,...result.created]}))notify(`已加入 ${result.created.length} 项复盘任务，重复点击不会重复添加`);}catch(e){notify(e.message);}}
async function applyDynamicPlan(payload){
 if(applyingAdjustment||applyingAIPlan){payload.done({error:'另一批日程正在保存，请稍后重试'});return;}
 applyingAdjustment=true;const workspace=activeWorkspaceId;
 const check=()=>{if(!payload.isCurrent()||payload.scope!==plannerEpoch.value||workspace!==activeWorkspaceId||externalBusy.value||dataError.value)throw new Error('页面、账号或保存状态已变化，未应用调整');};
 try{
  check();await saveQueue.flush();check();
  if(window.studyflowDesktop?.workspaceCheckpoint){const result=await window.studyflowDesktop.workspaceCheckpoint('manual');if(!result?.ok)throw new Error('未能备份当前日程，已取消调整');}
  check();const fresh=materializeReplan(payload.answer,payload.input,state.value,payload.baseline);
  if(!sameRecord(fresh.changes,payload.changes))throw new Error('可用时段或任务已经变化，请重新生成调整预览');
  payload.onCommit();const changed=new Map(fresh.changes.map(c=>[c.id,c.after]));
  adjustmentHistory.value=[...adjustmentHistory.value.slice(-19),copyStudySnapshot(fresh.changes)];
  commit({tasks:state.value.tasks.map(t=>changed.get(t.id)||t),mode:'fixed',selectedDate:fresh.changes[0].after.due});await saveQueue.flush();
  if(dataError.value)throw new Error('调整已保留在当前页面，但本机保存失败；请先重试保存');
  payload.done({message:`已调整 ${fresh.changes.length} 项任务，可撤销上次调整。`});
 }catch(e){payload.done({error:e.message});}finally{applyingAdjustment=false;}
}
function undoDynamicPlan(){
 if(applyingAdjustment||applyingAIPlan||dataError.value||externalBusy.value)return;const changes=adjustmentHistory.value.at(-1);if(!changes)return;
 const result=undoReplan(state.value,changes);commit({tasks:result.tasks});adjustmentHistory.value=adjustmentHistory.value.slice(0,-1);notify(`已恢复 ${result.restored} 项原安排，保留 ${result.kept} 项已有修改或学习记录的任务`);
}
async function applyAIPlan({answer,input,scope,expected,isCurrent,onCommit,done}){
 if(applyingAIPlan||applyingAdjustment){done({error:'另一批规划正在保存，请稍后重试'});return;}
 applyingAIPlan=true;
 const workspace=activeWorkspaceId;
 const check=()=>{
   if(!isCurrent()||scope!==plannerEpoch.value||workspace!==activeWorkspaceId||externalBusy.value)throw new Error('日程或账号操作已变化，本次规划未添加，请重试');
   if(!state.value||dataError.value)throw new Error('数据暂时无法保存，请先处理保存错误');
 };
 const verifyPreview=result=>{if(!expected||!sameRecord(result.created.map(({id,...task})=>task),expected))throw new Error('可用时间或任务已经变化，请检查更新后的预览再确认');return result;};
 try{
   check();verifyPreview(scheduleAIPlan(answer,input,state.value));
   await saveQueue.flush();check();
   if(window.studyflowDesktop?.workspaceCheckpoint){
     const checkpoint=await window.studyflowDesktop.workspaceCheckpoint('manual');
     if(!checkpoint?.ok)throw new Error(`未能备份原日程，已取消添加：${checkpoint?.error||'未知错误'}`);
   }
   check();
   // Check again after async persistence: edits/sync may have changed capacity.
   const result=verifyPreview(scheduleAIPlan(answer,input,state.value));
   const entry={records:copyStudySnapshot(result.created),count:result.created.length,range:`${input.startDate} — ${input.endDate}`,summary:result.summary};
   onCommit();
   aiPlanHistory.value=[...aiPlanHistory.value.slice(-19),entry];
   commit({tasks:[...state.value.tasks,...result.created],selectedDate:result.created[0].due,filter:'全部',mode:'fixed'});
   await saveQueue.flush();
   if(dataError.value)throw new Error('AI 任务已在当前页面保留，但本机保存失败；请先重试保存，勿重复生成');
   done({message:`已自动加入 ${result.created.length} 项任务，可在时间安排和学习日历查看。`});
 }catch(e){done({error:e.message});}finally{applyingAIPlan=false;}
}
function undoLastAIPlan(){
 if(applyingAIPlan||!state.value||dataError.value||externalBusy.value)return;
 const entry=aiPlanHistory.value.at(-1);if(!entry)return;
 const result=undoAIPlan(state.value,entry.records);
 commit({tasks:result.tasks});aiPlanHistory.value=aiPlanHistory.value.slice(0,-1);
 notify(`已撤销 ${result.removed} 项 AI 任务${result.kept?`；保留 ${result.kept} 项已有修改或专注记录的任务`:''}`);
}
function moveTasks({ids,date}){
 const result=rescheduleTasks(state.value.tasks,ids,date);
 if(result.error){notify(result.error);return;}
 commit({tasks:result.tasks});notify(`已将 ${result.count} 项任务移至 ${date}`);
}
function openCreate() { editorError.value = '';editingTask.value = null;editorOpen.value = true; }
function openEdit(task) { editorError.value = '';editingTask.value = task;editorOpen.value = true; }

function saveTask({ fields, repeat, count, editId }) {
  if (!state.value) return;
  if(fields.goalId){const goal=state.value.goals.find(g=>g.id===fields.goalId);if(!goal||goal.subject!==fields.subject||fields.chapterId&&!goal.chapters.some(c=>c.id===fields.chapterId)){editorError.value='关联目标或章节已变更，请重新选择';return;}if(fields.due>goal.deadline){editorError.value='计划日期超过关联目标截止日期';return;}}
  if (editId !== null) {
    const error = validateTaskFields(fields);
    if (error) { editorError.value = error;return; }
    const conflict = detectConflict(fields, state.value.tasks, editId);
    if (conflict) { editorError.value = `该时段与「${conflict.title}」冲突，请更换时间。`;return; }
    const tasks = state.value.tasks.map(t => t.id === editId ? { ...t, ...fields,...taskDetails(fields), minutes: Number(fields.minutes), title: fields.title.trim() } : t);
    commit({ tasks, selectedDate: fields.due });
    notify('任务修改已保存');
  } else {
    let result;
    try { result = createTaskInstances(state.value.tasks, fields, repeat, count); }
    catch (error) { editorError.value = error.message;return; }
    if (result.error) { editorError.value = result.error;return; }
    commit({ tasks: [...state.value.tasks, ...result.created], selectedDate: fields.due });
    notify(`已创建 ${result.created.length} 项学习任务`);
  }
  editorOpen.value = false;editingTask.value = null;editorError.value = '';
}
function duplicateTask(task){
 const fields={title:task.title,subject:task.subject,minutes:task.minutes,priority:task.priority,due:localDay(),start:'',end:'',description:task.description||'',checklist:(task.checklist||[]).map((s,i)=>({...s,id:`step-${Date.now()}-${i}`,done:false}))};
 editorError.value='';editingTask.value={...fields,id:null};editorOpen.value=true;
}
function toggleTaskStep({taskId,stepId}){
 if(!state.value||dataError.value)return;
 commit({tasks:state.value.tasks.map(t=>t.id===taskId?{...t,checklist:(t.checklist||[]).map(s=>s.id===stepId?{...s,done:!s.done}:s)}:t)});
}
function toggleTask(id) {
 if(!state.value)return;const task=state.value.tasks.find(t=>t.id===id);
 if(task&&!task.done&&task.reviewNoteId){const note=state.value.notes.find(n=>n.id===task.reviewNoteId);if(note){openReview(note,task.id);return;}}
 commit({tasks:state.value.tasks.map(t=>t.id===id?{...t,done:!t.done}:t)});
}
function batchTasks({ids,action,date}){
 if(!state.value||!Array.isArray(ids))return;const records=state.value.tasks.filter(t=>ids.includes(t.id));
 if(!records.length)return;
 if(action==='move'){moveTasks({ids,date});return;}
 if(action==='delete'){
   if(!window.confirm(`删除所选 ${records.length} 项任务？历史专注记录保留，删除后可撤销。`))return;
   rememberDelete('tasks',records);commit({tasks:state.value.tasks.filter(t=>!ids.includes(t.id))});notify(`已删除 ${records.length} 项任务`);
 }else if(action==='done'){
 const ordinary=records.filter(t=>!t.reviewNoteId||!state.value.notes.some(n=>n.id===t.reviewNoteId));
 commit({tasks:state.value.tasks.map(t=>ordinary.some(r=>r.id===t.id)?{...t,done:true}:t)});
 const reviews=state.value.notes.filter(n=>records.some(t=>!t.done&&t.reviewNoteId===n.id));
 if(reviews.length)startReviewQueue(reviews,records.filter(t=>!t.done&&t.reviewNoteId).map(t=>t.id));else notify(`已完成 ${ordinary.length} 项任务`);
 }
}
function confirmDelete(task) { deleteCandidate.value = task; }
function deleteTask() {
  if (!deleteCandidate.value || !state.value) return;
  rememberDelete('tasks',[deleteCandidate.value]);
  commit({ tasks: state.value.tasks.filter(t => t.id !== deleteCandidate.value.id) });
  deleteCandidate.value = null;
  notify('任务已删除；历史学习时长不会删除');
}
function createNote() { noteError.value='';editingNote.value=null;noteEditorOpen.value=true; }
function editNote(note) { noteError.value='';editingNote.value=note;noteEditorOpen.value=true; }
function noteFromAnswer({title,content}){
 noteError.value='';
 editingNote.value={id:null,type:'note',subject:subjects.value[0],title:String(title||'学习助手笔记').slice(0,80),content:String(content||''),reason:'',tags:'学习助手',knowledgePoint:''};
 noteEditorOpen.value=true;
}
function saveNote(input) {
  if (!state.value) return;
  const result=normalizeNoteInput(input);
  if(result.error){noteError.value=result.error;return;}
  const fields=result.fields;
  const old=state.value.notes.find(n=>n.id===input.id);
  const notes=old?state.value.notes.map(n=>n.id===input.id?{...n,...fields}:n):
    [{id:state.value.notes.reduce((max,n)=>Math.max(max,Math.ceil(n.id)+1),Date.now()),...fields,
      reviewed:false,reviewCount:0,nextReview:fields.type==='mistake'?localDay():''},...state.value.notes];
  try{validateGrowthSnapshot({...state.value,notes});if(JSON.stringify({...state.value,notes}).length>8000000)throw new Error('学习数据超过 8 MB，请导出备份并整理图片');}catch(e){noteError.value=e.message;return;}
  commit({notes});noteEditorOpen.value=false;notify('学习记录已保存');
}
function startReviewQueue(notes,taskIds=[]){reviewTaskIds.value=taskIds;reviewQueue.value=notes.map(n=>n.id);reviewTotal.value=notes.length;nextReview();}
function nextReview(){const next=reviewQueue.value.map(id=>state.value.notes.find(n=>n.id===id)).find(Boolean);reviewCandidate.value=next||null;reviewRevealed.value=false;}
function openReview(note,taskId=null){startReviewQueue([note],taskId===null?[]:[taskId]);}
function reviewDue(ids){startReviewQueue(state.value.notes.filter(n=>(!Array.isArray(ids)||ids.includes(n.id))&&noteIsDue(n,localDay())).sort((a,b)=>(a.nextReview||'').localeCompare(b.nextReview||'')));}

function reviewStudyNote(note,level='ok') {
  if(!note||!state.value)return;
  commit({notes:state.value.notes.map(n=>n.id===note.id?reviewNote(n,localDay(),level):n),tasks:state.value.tasks.map(t=>t.reviewNoteId===note.id&&(t.due<=localDay()||reviewTaskIds.value.includes(t.id))&&!t.done?{...t,done:true}:t)});
  reviewQueue.value=reviewQueue.value.filter(id=>id!==note.id);nextReview();
  if(!reviewCandidate.value)notify('复习完成，下次日期已更新');
}
function createReviewTasks(){
 const candidates=reviewTaskCandidates(state.value);if(!candidates.length)return;
 if(!window.confirm(`将 ${candidates.length} 道到期错题加入今日计划，每项 15 分钟；不会重复添加已有复习任务。`))return;
 let id=state.value.tasks.reduce((max,t)=>Math.max(max,Math.ceil(t.id)+1),Date.now());
 const tasks=candidates.map(c=>({id:id++,title:c.title.slice(0,60),subject:c.subject,minutes:c.minutes,done:false,actual:0,priority:'高',due:c.due,start:'',end:'',reviewNoteId:c.noteId}));
 commit({tasks:[...state.value.tasks,...tasks]});notify(`已安排 ${tasks.length} 项错题复习`);
}
function confirmDeleteNote(note){noteDeleteCandidate.value=note;}
function deleteNote(){
  if(!noteDeleteCandidate.value)return;
  rememberDelete('notes',[noteDeleteCandidate.value]);
  commit({notes:state.value.notes.filter(n=>n.id!==noteDeleteCandidate.value.id)});
  noteDeleteCandidate.value=null;notify('学习记录已删除');
}
function changeCalendarMonth(month){if(/^\d{4}-\d{2}$/.test(month))commit({calendarMonth:month,calendarDate:`${month}-01`});}
function changeCalendarDate(date){if(/^\d{4}-\d{2}-\d{2}$/.test(date))commit({calendarDate:date,calendarMonth:date.slice(0,7)});}
function changeCalendarView(view){if(['month','year'].includes(view))commit({calendarView:view});}
function changeCalendarYear(year){if(Number.isInteger(year)&&year>=2000&&year<=2100)commit({calendarYear:year});}
function calendarCheckin(day){
  if(day>localDay())return;
  const checkins=state.value.checkins.includes(day)?state.value.checkins.filter(d=>d!==day):[...state.value.checkins,day];
  commit({checkins});
}
function calendarNavigate(page){commit({page,selectedDate:state.value.calendarDate});}
function focusTask(id) {
  if (!state.value) return;
  const task = state.value.tasks.find(t => t.id === id);
  if (!task) return;
  if (focusDraft.value.status === 'running' || focusElapsedSeconds(focusDraft.value) > 0) {
    navigate('focus');
    if (focusDraft.value.taskId !== id) notify('请先结束或舍弃正在进行的计时，再切换任务');
    return;
  }
  commit({ page:'focus', focusDraft:emptyFocus(task.id,task.subject,focusDraft.value.mode) });
}

function selectFocusTask(id) {
  if(id===0&&focusDraft.value.status!=='running'&&focusElapsedSeconds(focusDraft.value)===0){commit({focusDraft:emptyFocus(null,focusDraft.value.subject||subjects.value[0],focusDraft.value.mode,true)});return;}
  if (!state.value || focusDraft.value.status === 'running' || focusElapsedSeconds(focusDraft.value) > 0) return;
  const task=state.value.tasks.find(t=>t.id===id);
  if (task) commit({focusDraft:emptyFocus(task.id,task.subject,focusDraft.value.mode)});
}
function selectFocusSubject(subject){if(focusDraft.value.free&&subjects.value.includes(subject)&&focusDraft.value.status!=='running'&&focusElapsedSeconds(focusDraft.value)===0)commit({focusDraft:emptyFocus(null,subject,focusDraft.value.mode,true)});}
function changeFocusMode(mode) {
  if (!['stopwatch','pomodoro'].includes(mode) || focusDraft.value.status === 'running' || focusElapsedSeconds(focusDraft.value) > 0) return;
  commit({focusDraft:emptyFocus(focusDraft.value.taskId,focusDraft.value.subject,mode,focusDraft.value.free)});
}
function startFocusSession() {
  const now=Date.now();
  if (focusDraft.value.status === 'running' || (!focusDraft.value.taskId&&!focusDraft.value.free)) return;
  commit({focusDraft:startFocus(focusDraft.value,now)});
  lastTickAt=now;
  lastTickMonotonic=performance.now();
  timerNow.value=now;
}
function pauseFocusSession() {
  const now=Date.now();
  commit({focusDraft:pauseFocus(focusDraft.value,now)});
  timerNow.value=now;
}
function finishFocusSession(auto=false, now=Date.now()) {
  if (!state.value || (focusDraft.value.status === 'idle' && focusElapsedSeconds(focusDraft.value,now)===0)) return;
  const current=focusDraft.value;
  const result=finishFocus(current,now);
  const minutes=result.minutes.reduce((sum,d)=>sum+d.minutes,0);
  const task=state.value.tasks.find(t=>t.id===current.taskId);
  const subject=task?.subject || current.subject || subjects.value[0];
  let nextId=state.value.sessions.reduce((max,s)=>Math.max(max,Math.ceil(s.id)+1),Math.max(Date.now(),1));
  const newSessions=result.minutes.map(day=>({id:nextId++,taskId:current.taskId,subject,date:day.date,minutes:day.minutes}));
  commit({focusDraft:result.draft,
    sessions:[...state.value.sessions,...newSessions],
    tasks:state.value.tasks.map(t=>t.id===current.taskId?{...t,actual:(t.actual||0)+minutes}:t),
  });
  timerNow.value=now;
  notify(auto ? '番茄钟完成，已保存 25 分钟，建议休息 5 分钟！' : minutes ? `已保存 ${minutes} 分钟有效学习` : '不足一分钟，本次未计入学习时长');
  if(auto)window.studyflowDesktop?.focusNotify?.('pomodoro-done')?.catch?.(()=>{});
}
function discardFocusSession() { confirmDiscard.value = true; }
function discardFocusConfirmed() {
  commit({focusDraft:emptyFocus(focusDraft.value.taskId,focusDraft.value.subject,focusDraft.value.mode,focusDraft.value.free)});
  confirmDiscard.value=false;
  notify('本次未保存的计时已舍弃');
}
function tickFocus() {
  const now=Date.now();
  const monotonic=performance.now();
  const wallGap=now-lastTickAt;
  const monotonicGap=monotonic-lastTickMonotonic;
  lastTickAt=now;lastTickMonotonic=monotonic;
  if (!initializing.value && !dataError.value && focusDraft.value.status === 'running') {
    if (!mobileBackground && (wallGap > FOCUS_INTERRUPTION_MS || Math.abs(wallGap-monotonicGap) > 15_000)) {
      commit({focusDraft:restoreFocus(focusDraft.value,state.value.tasks)});
      notify('检测到长时间中断，已从最近的保存点安全暂停');
    } else if (focusDraft.value.mode === 'pomodoro' && focusElapsedSeconds(focusDraft.value,now) >= POMODORO_SECONDS) {
      // Count exactly the planned 25 minutes, rather than a delayed timer tick.
      const delta=focusElapsedSeconds(focusDraft.value,now)-POMODORO_SECONDS;
      finishFocusSession(true,now-delta*1000);
    } else if (now - focusDraft.value.activeStart >= FOCUS_CHECKPOINT_MS) {
      commit({focusDraft:checkpointFocus(focusDraft.value,now)});
    }
  }
  timerNow.value=now;
  if(mobileBackground&&!document.hidden)mobileBackground=false;
}
function changeMode(mode) { if (['flex','fixed'].includes(mode)) commit({ mode }); }
function chooseDate(date) { if (/^\d{4}-\d{2}-\d{2}$/.test(date)) commit({ selectedDate: date }); }
function changeFilter(filter) { commit({ filter }); }
function toggleCheckin() {
  const today = localDay();
  const checkins = state.value.checkins.includes(today) ? state.value.checkins.filter(d => d !== today) : [...state.value.checkins, today];
  commit({ checkins });
}
function applySchedule(assignments) {
  if (!state.value || !assignments.length) return;
  const latest = suggestSchedule(state.value, state.value.selectedDate);
  const chosen = latest.assignments.filter(x => assignments.some(a => a.id === x.id && a.start === x.start && a.end === x.end));
  if(chosen.length!==assignments.length){notify('可用时间或任务已经变化，请重新查看排期预览');return;}
  const byId = new Map(chosen.map(x => [x.id, x]));
  commit({ tasks: state.value.tasks.map(t => byId.has(t.id) ? { ...t, start: byId.get(t.id).start, end: byId.get(t.id).end } : t), mode: 'fixed' });
  notify(`已应用 ${chosen.length} 项智能排期`);
}
function applyRecovery(assignments){
  if(!state.value||!assignments?.length)return;
  const latest=suggestAdaptivePlan(state.value,localDay());
  const agreed=latest.assignments.filter(item=>assignments.some(a=>a.id===item.id&&a.from===item.from&&a.due===item.due));
  if(!sameRecord(latest.assignments,assignments)){notify('任务或可用时间已变更，请重新预览重排方案');return;}
  const destinations=new Map(agreed.map(item=>[item.id,item.due]));
  commit({tasks:state.value.tasks.map(task=>destinations.has(task.id)?{...task,due:destinations.get(task.id)}:task)});
  notify(`已调整 ${agreed.length} 项学习任务`);
}
function switchTheme() { commit({ theme: isDark.value ? 'light' : 'dark' }); }
function updatePlanningBuffer(percent){
  if(!Number.isInteger(percent)||percent<0||percent>40||applyingAIPlan||applyingAdjustment)return;
  commit({settings:{...state.value.settings,planningBufferPercent:percent}});
}
async function applyOverduePlan(payload){
  if(applyingAIPlan||applyingAdjustment){payload.done({error:'另一批计划正在保存，请稍后重试'});return;}
  applyingAdjustment=true;const workspace=activeWorkspaceId;
  const check=()=>{if(!payload.isCurrent()||payload.scope!==plannerEpoch.value||workspace!==activeWorkspaceId||dataError.value||externalBusy.value)throw new Error('账号、页面或保存状态已经变化，请重新预览');};
  try{
    check();applyOverdueRecovery(state.value,payload.proposal);
    await saveQueue.flush();check();
    if(window.studyflowDesktop?.workspaceCheckpoint){const saved=await window.studyflowDesktop.workspaceCheckpoint('manual');if(!saved?.ok)throw new Error('未能备份当前计划，已取消调整');}
    check();const result=applyOverdueRecovery(state.value,payload.proposal);
    overdueHistory.value=[...overdueHistory.value.slice(-19),copyStudySnapshot(payload.proposal)];
    commit(result);await saveQueue.flush();
    if(dataError.value)throw new Error('调整已保留在页面，但本机保存失败，请先重试保存');
    payload.done({message:`已调整 ${payload.proposal.changes.length} 项任务，剩余工作量已保留。`});
  }catch(e){payload.done({error:e.message});}finally{applyingAdjustment=false;}
}
function undoOverduePlan(){
  if(applyingAIPlan||applyingAdjustment||dataError.value||externalBusy.value||!overdueHistory.value.length)return;
  const result=undoOverdueRecovery(state.value,overdueHistory.value.at(-1));
  commit({tasks:result.tasks});overdueHistory.value=overdueHistory.value.slice(0,-1);
  notify(`已恢复 ${result.restored} 项原任务，保留 ${result.kept} 项已有修改或学习记录的任务`);
}
async function updateSettings(fields){
  if(mobileRuntime&&fields.reminderEnabled){const permission=await window.studyflowDesktop.requestNotificationPermission?.();if(!permission?.ok){notify('请在手机系统设置中允许通知，学习记录会照常保存');fields={...fields,reminderEnabled:false};}}
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(fields.reminderTime)){notify('提醒时间无效');return;}
  commit({settings:{...state.value.settings,reminderEnabled:!!fields.reminderEnabled,reminderTime:fields.reminderTime,autoStart:!!fields.autoStart,dailyBudget:Math.max(30,Math.min(960,Math.round(Number(fields.dailyBudget)||360)))}});
  notify('提醒设置已保存');
}
function updateProfile(input){
  const year=Number(input.examYear);
  commit({profile:{nickname:String(input.nickname||'考研同学').trim().slice(0,24)||'考研同学',examYear:Number.isInteger(year)&&year>=2000&&year<=2100?year:new Date().getFullYear()+1,avatar:validAvatar(input.avatar)?input.avatar:''}});
  notify('个人资料已保存');
}
function updateSubjects(items){const result=changeSubjects(state.value,items);if(result.error){notify(result.error);return;}commit(result.updates);notify('科目已保存');}
async function openWidget(){const result=await window.studyflowDesktop?.widgetOpen?.();if(!result?.ok)notify(result?.error||'桌面浮窗仅在桌面版可用');else if(result.message)window.alert(result.message);}
let reminderSignature='';
function syncReminder(snapshot){
 const payload={enabled:snapshot.settings.reminderEnabled,time:snapshot.settings.reminderTime,autoStart:snapshot.settings.autoStart,taskSchedule:snapshot.tasks.filter(t=>!t.done).map(t=>({title:t.title,due:t.due}))};
 const signature=JSON.stringify(payload);if(signature!==reminderSignature){reminderSignature=signature;window.studyflowDesktop?.updateReminder?.(payload)?.catch?.(()=>{});}
}
function updateExam(date){
  if(date&&daysUntilExam(date,localDay())===null){notify('日期格式有误');return;}
  commit({examDate:date});
}
async function previewReminder(){
  const result=await window.studyflowDesktop?.previewReminder?.();
  notify(result?.ok?'已发送系统通知预览':result?.error||'系统通知不可用，请检查系统通知权限');
}
async function exportBackup(allowUnsaved=false){
  if(!state.value || externalBusy.value)return;
  externalBusy.value=true;
  try{
    await saveQueue.flush();
    if(dataError.value && !allowUnsaved)throw new Error(dataError.value);
    const content=createBackup(state.value);
    if(window.studyflowDesktop?.exportBackup){
      const result=await window.studyflowDesktop.exportBackup(content);
      if(result?.ok)notify('学习备份已导出');
      else if(!result?.canceled)notify(result?.error||'备份未保存');
    }else{
      const url=URL.createObjectURL(new Blob([content],{type:'application/json'}));
      const link=document.createElement('a');link.href=url;link.download=`StudyFlow_Backup_${localDay()}.json`;document.body.append(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),5000);notify('备份文件已开始下载');
    }
  }catch(e){notify(`导出失败：${e.message}`);}finally{externalBusy.value=false;}
}
async function applyBackup(content,source='文件'){
  let incoming;
  try{incoming=parseBackup(content);}catch(e){notify(`导入失败：${e.message}`);return false;}
  const confirmed=window.confirm(`确定用${source}替换本机全部学习记录吗？\n\n当前：${state.value.tasks.length} 项任务、${state.value.notes.length} 条笔记、${state.value.sessions.length} 条专注记录。\n恢复前建议先导出本地备份。此操作无法直接撤销。`);
  if(!confirmed)return false;
  await saveQueue.flush();
  if(dataError.value)throw new Error('现有数据未能安全保存，已取消恢复');
  if(window.studyflowDesktop?.workspaceCheckpoint){
    const kind=source.startsWith('云端')?'before-cloud-pull':source==='访客区'?'before-guest-copy':'before-import';
    const checkpoint=await window.studyflowDesktop.workspaceCheckpoint(kind);
    if(!checkpoint?.ok)throw new Error(`未能备份原有数据，已取消恢复：${checkpoint?.error||'未知错误'}`);
  }
  // Keep local cloud project binding, which is not part of the study snapshot.
  plannerEpoch.value++;aiPlanHistory.value=[];adjustmentHistory.value=[];
  commit({...incoming,cloudConfig:state.value.cloudConfig||null});
  await saveQueue.flush();
  if(dataError.value)throw new Error(dataError.value);
  notify(`${source}恢复完成`);
  await refreshLocalBackups();
  return true;
}
async function refreshLocalBackups(){
  const result=await window.studyflowDesktop?.workspaceListBackups?.();
  if(result?.ok)localBackups.value=result.items||[];
}
async function restoreLocalBackup(name){
  if(!name||externalBusy.value)return;
  externalBusy.value=true;
  try{
    const result=await window.studyflowDesktop?.workspaceReadBackup?.(name);
    if(!result?.ok)throw new Error(result?.error||'无法读取自动备份');
    await applyBackup(result.content,'历史备份');
  }catch(error){notify(`恢复失败：${error.message}`);}finally{externalBusy.value=false;}
}
async function importGuestData(){
  if(externalBusy.value)return;
  externalBusy.value=true;
  try{
    const result=await window.studyflowDesktop?.workspaceGuestBackup?.();
    if(!result?.ok)throw new Error(result?.error||'访客区没有学习资料');
    await applyBackup(result.content,'访客区');
  }catch(error){notify(`复制失败：${error.message}`);}finally{externalBusy.value=false;}
}
async function importBackup(){
  if(externalBusy.value)return;
  if(!window.studyflowDesktop?.importBackup){backupFileInput.value?.click();return;}
  externalBusy.value=true;
  try{
    const result=await window.studyflowDesktop.importBackup();
    if(result?.ok)await applyBackup(result.content);
    else if(!result?.canceled)notify(result?.error||'导入失败');
  }catch(e){notify(`读取文件失败：${e.message}`);}finally{externalBusy.value=false;}
}
async function onBackupFile(event){
  const file=event.target.files?.[0];event.target.value='';if(!file)return;
  if(file.size>8_000_000){notify('备份超过 8 MB');return;}
  try{await applyBackup(await file.text());}catch(e){notify(`文件读取失败：${e.message}`);}
}

async function refreshUpdateStatus(){
  if(window.studyflowDesktop?.updateStatus){
    const result=await window.studyflowDesktop.updateStatus();
    if(result)updateStatus.value=result;
  }
}
async function updateAction(method){
  if(externalBusy.value)return;
  externalBusy.value=true;
  try{
    const result=await window.studyflowDesktop?.[method]?.();
    if(!result?.ok)throw new Error(result?.error||'更新操作未成功');
    notify(method==='updateCheck'?'已完成更新检查':method==='updateDownload'?'更新包下载已开始':'正在安装更新');
  }catch(error){notify(`更新服务：${error.message}`);}finally{await refreshUpdateStatus();externalBusy.value=false;}
}
function scheduleCloudSync(){
 window.studyflowDesktop?.cloudSyncStatus?.().then(status=>{if(status)syncStatus.value=status;});
}
async function syncStudyData(resolutions){
 if(!state.value||dataError.value||externalBusy.value||!cloudInfo.value.user)return;
 try{await saveQueue.flush();const result=await window.studyflowDesktop.cloudSync({resolutions});
 if(!result?.ok&&result?.error)notify(result.error);
 syncStatus.value=await window.studyflowDesktop.cloudSyncStatus();
 }catch(error){notify(error.message);}
}
function receiveSyncEvent(event){
 if(event.workspaceId!==activeWorkspaceId)return;
 if(event.status)syncStatus.value=event.status;
 if(event.snapshot&&event.before&&state.value&&!dataError.value){
   const merged=rebaseStudyState(event.before,state.value,event.snapshot);
   if(JSON.stringify(merged)!==JSON.stringify(state.value))commit(merged);
 }
}
async function flushBeforeQuit(){
 if(focusDraft.value.status==='running')pauseFocusSession();
 await saveQueue.flush();
 if(!dataError.value)await window.studyflowDesktop.quitReady();
 else notify('学习记录尚未保存，请处理错误后再退出');
}
async function refreshCloudHistory(){
  if(!window.studyflowDesktop?.cloudHistory||externalBusy.value)return;
  const result=await window.studyflowDesktop.cloudHistory();
  if(result?.ok)cloudHistory.value=result.items||[];
  else notify(result?.error||'云端历史暂不可用，请确认已执行新版本 SQL');
}
async function restoreCloudHistory(id){
  if(externalBusy.value||!Number.isSafeInteger(id))return;
  externalBusy.value=true;
  try{
    const item=await window.studyflowDesktop.cloudHistoryRead(id);
    if(!item?.ok)throw new Error(item?.error||'无法读取历史版本');
    await applyBackup(JSON.stringify({format:BACKUP_FORMAT,state:item.snapshot}),`云端历史版本 ${id}`);
    scheduleCloudSync(1000);
  }catch(error){notify(`历史恢复失败：${error.message}`);}finally{externalBusy.value=false;}
}
async function deleteCloudAccount(input){
  if(!cloudInfo.value?.user)return;
  const yes=window.confirm(`要永久注销 ${cloudInfo.value.user.email} 吗？\n\n云端学习数据和全部历史版本会删除。\n此操作无法撤销。\n建议先导出 JSON 备份。`);
  if(yes)await cloudAction('cloudDeleteAccount',input);
}
async function cloudAction(method,input){
  if(!window.studyflowDesktop||externalBusy.value)return;
  externalBusy.value=true;
  try{
    const changesWorkspace=['cloudSignIn','cloudSignUp','cloudSignOut','cloudRestore','cloudDeleteAccount'].includes(method);
    if(changesWorkspace||method==='cloudPasswordReset'){
      await saveQueue.flush();
      if(dataError.value)throw new Error('请先处理本机 SQLite 保存失败问题，避免切换账号时丢失修改');
    }
    const result=await window.studyflowDesktop[method](input);
    if(!result?.ok)throw new Error(result?.error||'操作失败');
    cloudInfo.value=await window.studyflowDesktop.cloudStatus();
    if(result.warning)window.alert(result.warning);
    if(changesWorkspace||(method==='cloudPasswordReset'&&result.signedIn)){window.location.reload();return result;}
    notify(result.message || (method==='configureCloud'?'云项目已配置':'云账户操作成功'));
    return result;
  }catch(e){notify(e.message);return null;}finally{externalBusy.value=false;}
}
function restoreCloudSession(){return cloudAction('cloudRestore');}
async function configureCloud(input){
  const result=await cloudAction('configureCloud',input);
  if(result?.ok&&!result.managed)commit({cloudConfig:input});
}
function onKeydown(event) {
 if(event.isComposing||event.keyCode===229)return;
 const modal=[...document.querySelectorAll('.modal-overlay')].at(-1);
 if(event.key==='Tab'&&modal){
   const focusable=[...modal.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')];
   const first=focusable[0],last=focusable.at(-1);
   if(event.shiftKey&&(document.activeElement===first||!modal.contains(document.activeElement))){event.preventDefault();last?.focus();}
   if(!event.shiftKey&&(document.activeElement===last||!modal.contains(document.activeElement))){event.preventDefault();first?.focus();}
 }
 if(event.key==='Escape'){mobileMoreOpen.value=false;commandOpen.value=false;readingNoteId.value=null;reviewCandidate.value=null;editorOpen.value=false;deleteCandidate.value=null;noteEditorOpen.value=false;noteDeleteCandidate.value=null;confirmDiscard.value=false;return;}
 const typing=event.target?.closest?.('input,textarea,select,[contenteditable="true"]');
 if(!(event.ctrlKey||event.metaKey)||event.altKey)return;
 const key=event.key.toLowerCase();
 if(key==='k'){event.preventDefault();openCommands();return;}
 if(typing||modal)return;
 if(key==='n'){event.preventDefault();openCreate();}
 if(key==='z'&&!event.shiftKey){event.preventDefault();undoDelete();}
 if(key==='1'){event.preventDefault();navigate('home');}
 if(key==='2'){event.preventDefault();navigate('plan');}
 if(key==='3'){event.preventDefault();navigate('focus');}
}


onMounted(() => {
 removeWidgetListener=window.studyflowDesktop?.onWidgetAction?.(input=>{if(!state.value||initializing.value)return;if(input.type==='back'){if(activePage.value==='home')window.studyflowDesktop?.minimizeApp?.();else navigate('home');}else if(input.type==='focus')navigate('focus');else if(input.type==='settings')navigate('settings');else if(input.type==='task'){const task=state.value.tasks.find(t=>t.id===input.id);if(task){navigate('plan');chooseDate(task.due);openEdit(task);}}else navigate('home');});
 removeSyncListener=window.studyflowDesktop?.onSyncEvent?.(receiveSyncEvent);
 removeQuitListener=window.studyflowDesktop?.onBeforeQuit?.(flushBeforeQuit);
 removeSuspendListener=window.studyflowDesktop?.onSuspend?.(()=>{if(focusDraft.value.status==='running')pauseFocusSession();});
 removeLifecycleListener=window.studyflowDesktop?.onLifecycle?.(async isActive=>{if(!state.value||initializing.value)return;if(!isActive){mobileBackground=true;if(focusDraft.value.status==='running')commit({focusDraft:checkpointFocus(focusDraft.value,Date.now())});await saveQueue.flush();}else{lastTickAt=Date.now();lastTickMonotonic=performance.now();tickFocus();mobileBackground=false;}});
 loadDesktopData();window.addEventListener('keydown', onKeydown);lastTickMonotonic=performance.now();focusTicker=setInterval(tickFocus,1000); });
onBeforeUnmount(() => {removeLifecycleListener?.();removeWidgetListener?.();removeSyncListener?.();removeQuitListener?.();removeSuspendListener?.(); window.removeEventListener('keydown', onKeydown);clearInterval(focusTicker);clearTimeout(toastTimer); });
</script>

<template>
  <main class="app-shell" :class="{ dark: isDark, 'sidebar-compact':!!state?.compactSidebar }">
    <a class="skip-link" href="#study-content">跳到学习内容</a>
    <div class="desktop-titlebar"><div class="desktop-title"><img class="title-logo" :src="brandIcon" alt="" /><strong>StudyFlow</strong></div></div>
    <div class="desktop-layout"><aside class="desktop-sidebar"><div class="brand-row"><img class="brand-square" :src="brandIcon" alt="" /><div><strong>StudyFlow</strong></div></div>
      <nav class="desktop-nav" aria-label="学习空间"><button v-for="item in navPrimary" :key="item.id" :class="{active:activePage===item.id}" :aria-label="item.name" :title="state?.compactSidebar?item.name:undefined" :disabled="initializing || !!dataError" @click="navigate(item.id)"><AppIcon :name="item.id" /><span class="nav-label">{{ item.name }}</span><i v-if="item.id==='focus' && focusDraft.status==='running'" class="nav-running-dot"></i></button></nav>

      <div class="sidebar-footer"><button class="sidebar-profile" aria-label="个人资料" :title="profile.nickname" :disabled="initializing||!!dataError" @click="navigate('settings')"><UserAvatar :src="profile.avatar" :name="profile.nickname"/><span class="nav-label">{{profile.nickname}}</span></button><button class="sidebar-toggle" :disabled="initializing||!!dataError" :aria-label="state?.compactSidebar?'展开侧栏':'收起侧栏'" :title="state?.compactSidebar?'展开侧栏':'收起侧栏'" @click="commit({compactSidebar:!state.compactSidebar})"><AppIcon name="panel" /></button><button class="sidebar-settings" aria-label="设置" :title="state?.compactSidebar?'设置':undefined" :class="{active:['settings','account'].includes(activePage)}" :disabled="initializing || !!dataError" @click="navigate('settings')"><AppIcon name="settings" /><span class="nav-label">设置</span></button></div>
    </aside>
    <section class="desktop-main"><header class="desktop-topbar"><div class="topbar-left"><button v-if="activePage==='account'" class="link-button" @click="navigate('settings')">← 设置</button><span v-else>{{activeName}}</span></div><div class="topbar-right"><button class="mobile-more-button" aria-label="更多页面与设置" @click="mobileMoreOpen=true"><UserAvatar :src="profile.avatar" :name="profile.nickname" :size="32" /></button><button v-if="windowStudyflowIsDesktop && !mobileRuntime" class="link-button" @click="openWidget">桌面浮窗</button><button class="command-button" title="搜索任务与笔记（Ctrl+K）" @click="openCommands"><AppIcon name="search" /><span>搜索</span><kbd>Ctrl K</kbd></button><button v-if="['offline','error','conflict'].includes(syncStatus.state)" class="status-badge" :class="syncStatus.state" @click="navigate('account')" :title="syncStatus.error"><i></i>{{syncStatus.state==='conflict'?'处理同步冲突':syncStatus.state==='offline'?'离线使用':'同步稍后重试'}}</button></div></header>
      <div id="study-content" tabindex="-1" class="content-container" v-if="state && !initializing && !dataError" v-show="isNativePage"><TodayOverview v-if="activePage==='home'" :state="state" @create="openCreate" @quick-add="quickAdd" @quick-add-many="quickAddMany" @move="moveTasks" @review-due="reviewDue" @navigate="navigate" @batch="batchTasks" @toggle="toggleTask" @edit="openEdit" @duplicate="duplicateTask" @step="toggleTaskStep" @delete="confirmDelete" @focus="focusTask" @checkin="toggleCheckin" /><StudyPlan v-else-if="activePage==='plan'" :state="state" :workspace-key="plannerEpoch" :ai-history="aiPlanHistory" :can-undo-adjustment="!!adjustmentHistory.length" :can-undo-recovery="!!overdueHistory.length" @apply-overdue="applyOverduePlan" @undo-overdue="undoOverduePlan" @buffer="updatePlanningBuffer" @ai-adjust="applyDynamicPlan" @undo-adjust="undoDynamicPlan" @navigate="navigate" @ai-plan="applyAIPlan" @ai-undo="undoLastAIPlan" @create="openCreate" @quick-add="quickAdd" @quick-add-many="quickAddMany" @move="moveTasks" @mode="changeMode" @date="chooseDate" @filter="changeFilter" @batch="batchTasks" @toggle="toggleTask" @edit="openEdit" @duplicate="duplicateTask" @step="toggleTaskStep" @delete="confirmDelete" @focus="focusTask" @apply-schedule="applySchedule" @apply-recovery="applyRecovery" /><FocusTimer v-else-if="activePage==='focus'" :state="state" :draft="focusDraft" :now="timerNow" @start="startFocusSession" @pause="pauseFocusSession" @finish="()=>finishFocusSession()" @discard="discardFocusSession" @task="selectFocusTask" @subject="selectFocusSubject" @mode="changeFocusMode" /><StudyNotes v-else-if="activePage==='notes'" :state="state" @create="createNote" @open="readNote" @edit="editNote" @delete="confirmDeleteNote" @review="note=>openReview(note)" @review-due="reviewDue" @review-plan="createReviewTasks" /><StudyCalendar v-else-if="activePage==='calendar'" :state="state" @month="changeCalendarMonth" @date="changeCalendarDate" @checkin="calendarCheckin" @navigate="calendarNavigate" @view="changeCalendarView" @year="changeCalendarYear" /><StudyGrowth v-else-if="activePage==='growth'" :state="state" @goal="saveGrowthGoal" @chapter="changeGoalChapter" @chapter-task="addChapterTask" @delete-goal="record=>deleteGrowthRecord('goals',record)" @timetable="saveTimetable" @exam="saveGrowthExam" @delete-exam="record=>deleteGrowthRecord('exams',record)" @exam-review="addExamReview" @weekly-tasks="addWeeklyTasks" @note="noteFromAnswer" @navigate="navigate" /><StudyStats v-else-if="activePage==='stats'" :state="state" /><StudyAI v-else-if="activePage==='ai'" :state="state" :desktop="windowStudyflowIsDesktop" @focus="focusTask" @review-due="reviewDue" @create-note="createNote" @save-answer="noteFromAnswer" /><StudySquare v-else-if="activePage==='square'" :state="state" :cloud-status="cloudInfo" @navigate="navigate" /><StudyAccount v-else-if="activePage==='account'" :state="state" :desktop="windowStudyflowIsDesktop" :busy="externalBusy" :cloud-status="cloudInfo" :sync-status="syncStatus" :cloud-history="cloudHistory" @configure="configureCloud" @signin="input=>cloudAction('cloudSignIn',input)" @restore="restoreCloudSession" @signup="input=>cloudAction('cloudSignUp',input)" @send-code="input=>cloudAction('cloudSendCode',input)" @signout="()=>cloudAction('cloudSignOut')" @navigate="navigate" @guest-import="importGuestData" @password-code="()=>cloudAction('cloudPasswordCode')" @password-change="input=>cloudAction('cloudPasswordChange',input)" @recovery-code="input=>cloudAction('cloudRecoveryCode',input)" @password-reset="input=>cloudAction('cloudPasswordReset',input)" @delete-code="()=>cloudAction('cloudDeleteCode')" @delete-account="deleteCloudAccount" @sync-now="()=>syncStudyData({})" @sync-resolve="choices=>syncStudyData(choices)" @history-refresh="refreshCloudHistory" @history-restore="restoreCloudHistory" /><StudySettings v-else-if="activePage==='settings'" :state="state" :desktop="windowStudyflowIsDesktop" :busy="externalBusy" :backups="localBackups" :cloud-status="cloudInfo" :update-status="updateStatus" :sync-status="syncStatus" @theme="switchTheme" @update-check="()=>updateAction('updateCheck')" @update-download="()=>updateAction('updateDownload')" @update-install="()=>updateAction('updateInstall')" @settings="updateSettings" @subjects="updateSubjects" @widget="openWidget" @profile="updateProfile" @exam="updateExam" @preview="previewReminder" @export="()=>exportBackup()" @import="importBackup" @restore-backup="restoreLocalBackup" @refresh-backups="refreshLocalBackups" @cloud-configure="configureCloud" @cloud-signin="input=>cloudAction('cloudSignIn',input)" @cloud-signup="input=>cloudAction('cloudSignUp',input)" @cloud-signout="()=>cloudAction('cloudSignOut')" @navigate="navigate" /></div>
      <div v-if="initializing && !dataError" class="loading-state">正在加载 StudyFlow 学习记录…</div>
      <div v-if="dataError" class="database-warning" role="alert"><h3>学习数据暂时未写入磁盘</h3><p>{{ dataError }}</p><p v-if="state">当前会话里的学习记录仍在内存中。请先导出 JSON 备份，再尝试重新保存。</p><div class="settings-actions" v-if="state"><button class="sf-button primary" @click="exportBackup(true)">先导出当前记录</button><button class="sf-button secondary" @click="retryDatabaseSave">重新尝试保存</button></div></div>
    </section></div>
    <nav class="mobile-bottom-nav" aria-label="手机学习导航"><button v-for="item in mobileTabs" :key="item.id" :class="{active:activePage===item.id}" :aria-current="activePage===item.id?'page':undefined" :disabled="initializing||!!dataError" @click="navigate(item.id)"><AppIcon :name="item.id"/><span>{{item.name}}</span></button></nav>
    <div v-if="mobileMoreOpen" class="modal-overlay mobile-more-overlay" @click.self="mobileMoreOpen=false"><section class="edit-dialog mobile-more-sheet" role="dialog" aria-modal="true" aria-label="更多页面"><div class="dialog-title"><h2>我的学习</h2><button class="icon-button" aria-label="关闭更多页面" @click="mobileMoreOpen=false">×</button></div><div class="mobile-profile"><UserAvatar :src="profile.avatar" :name="profile.nickname" :size="48"/><strong>{{profile.nickname}}</strong></div><button v-for="item in [{id:'growth',name:'学习成长'},{id:'calendar',name:'学习日历'},{id:'stats',name:'学习统计'},{id:'settings',name:'设置'},{id:'account',name:'账号与同步'}]" :key="item.id" class="mobile-more-item" :aria-label="item.name" @click="navigate(item.id)"><AppIcon :name="item.id"/><span>{{item.name}}</span><span>›</span></button></section></div>
    <TaskEditor v-if="editorOpen && state" :task="editingTask" :goals="state.goals" :date="activePage==='plan' ? state.selectedDate : localDay()" :mode="state.mode" :error="editorError" @close="editorOpen=false" @save="saveTask" />
    <NoteReader v-if="readingNote" :note="readingNote" @close="readingNoteId=null" @edit="note=>{readingNoteId=null;editNote(note)}" @review="note=>{readingNoteId=null;openReview(note)}" />
    <NoteEditor v-if="noteEditorOpen && state" :note="editingNote" :error="noteError" @close="noteEditorOpen=false" @save="saveNote" />
    <div v-if="commandOpen && state" class="modal-overlay" @click.self="commandOpen=false"><section class="edit-dialog command-dialog" role="dialog" aria-modal="true" aria-label="搜索与快捷操作"><div class="dialog-title"><h2>搜索与快捷操作</h2><button class="icon-button" @click="commandOpen=false" aria-label="关闭">×</button></div><input v-model="commandQuery" autofocus type="search" placeholder="搜索任务、日期、科目或笔记标签" aria-label="全局搜索" /><div class="command-results"><button v-for="item in commandResults" :key="`${item.type}:${item.record.id}`" @click="chooseSearch(item)"><span>{{item.type}} · {{item.record.subject}}</span><strong>{{item.record.title}}</strong><small>{{item.record.due||item.record.updated}}</small></button><p v-if="commandQuery && !commandResults.length" class="empty-state">没有找到匹配的记录。</p></div><div class="shortcut-grid"><button @click="commandOpen=false;openCreate()">新建任务 <kbd>Ctrl N</kbd></button><button @click="commandOpen=false;navigate('home')">今日任务 <kbd>Ctrl 1</kbd></button><button @click="commandOpen=false;navigate('focus')">专注计时 <kbd>Ctrl 3</kbd></button><button :disabled="!undoEntries.length" @click="commandOpen=false;undoDelete()">撤销删除 <kbd>Ctrl Z</kbd></button></div></section></div>
    <div v-if="reviewCandidate" class="modal-overlay" @click.self="reviewCandidate=null"><section class="edit-dialog" role="dialog" aria-modal="true" aria-labelledby="review-title"><div class="dialog-title"><h2 id="review-title">{{reviewCandidate.title}}</h2><button class="icon-button" aria-label="关闭复习" @click="reviewCandidate=null">×</button></div><p class="subtle"><span v-if="reviewTotal>1">第 {{reviewTotal-reviewQueue.length+1}} / {{reviewTotal}} 道 · </span>先回想，再查看记录。</p><button v-if="!reviewRevealed" class="sf-button primary" @click="reviewRevealed=true">查看错题记录</button><template v-else><StudyDocument class="review-content" :content="reviewCandidate.content" /><NoteImages :attachments="reviewCandidate.attachments||[]" /><p v-if="reviewCandidate.reason" class="subtle">错误原因：{{reviewCandidate.reason}}</p><div class="review-actions"><button class="sf-button secondary" @click="reviewStudyNote(reviewCandidate,'again')">仍不会</button><button class="sf-button secondary" @click="reviewStudyNote(reviewCandidate,'hard')">有些困难</button><button class="sf-button secondary" @click="reviewStudyNote(reviewCandidate,'ok')">可以掌握</button><button class="sf-button primary" @click="reviewStudyNote(reviewCandidate,'easy')">熟练掌握</button></div></template></section></div>
    <input ref="backupFileInput" type="file" accept=".json,application/json" style="display:none" @change="onBackupFile">
    <div v-if="deleteCandidate" class="modal-overlay" @click.self="deleteCandidate=null"><section class="confirm-dialog" role="alertdialog" aria-modal="true"><h2>删除这项学习任务？</h2><p>「{{ deleteCandidate.title }}」将从计划中移除。已记录的专注时长仍然保留。</p><div class="dialog-actions"><button class="sf-button secondary" @click="deleteCandidate=null">取消</button><button class="sf-button danger" @click="deleteTask">确定删除</button></div></section></div>
    <div v-if="noteDeleteCandidate" class="modal-overlay" @click.self="noteDeleteCandidate=null"><section class="confirm-dialog" role="alertdialog" aria-modal="true"><h2>删除这条学习记录？</h2><p>「{{noteDeleteCandidate.title}}」将从错题本／笔记中移除，删除后可以撤销。</p><div class="dialog-actions"><button class="sf-button secondary" @click="noteDeleteCandidate=null">取消</button><button class="sf-button danger" @click="deleteNote">确认删除</button></div></section></div>
    <div v-if="confirmDiscard" class="modal-overlay" @click.self="confirmDiscard=false"><section class="confirm-dialog" role="alertdialog" aria-modal="true"><h2>舍弃这次专注计时？</h2><p>本次还没有写入正式学习记录的时间将被丢弃，此操作无法撤销。</p><div class="dialog-actions"><button class="sf-button secondary" @click="confirmDiscard=false">继续保留</button><button class="sf-button danger" @click="discardFocusConfirmed">确认舍弃</button></div></section></div>
    <div v-if="toastText" class="native-toast" role="status">{{ toastText }}<button v-if="undoEntries.length" @click="undoDelete">撤销删除</button></div>
  </main>
</template>
