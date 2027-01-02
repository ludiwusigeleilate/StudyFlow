<script setup>
import inkSeal from './ink-seal.svg';
import LiquidToggle from './components/bencho/LiquidToggle.vue';
const brandIcon = import.meta.env.BASE_URL + 'icon-192.png';
import { nextTick, computed, defineAsyncComponent, provide, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import TodayOverview from './pages/TodayOverview.vue';
import StudyHub from './pages/StudyHub.vue';
import {APPEARANCES,normalizeAppearance} from './lib/appearance.mjs';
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
import EventEditor from './components/EventEditor.vue';
import StudyTour from './components/StudyTour.vue';
import StudyManual from './components/StudyManual.vue';
import {ONBOARDING_VERSION,shouldShowGuide} from './lib/onboarding.mjs';
import {normalizeTaskSchedule,isTaskActive,taskBlocks} from './lib/task-schedule.mjs';
import {reminderSchedule} from './lib/task-reminders.mjs';
import {validateScheduleCapacity} from './lib/schedule-capacity.mjs';
import {TOOL_REGISTRY} from './lib/agent-tools.mjs';
import {applyWriteTool,undoWriteTool} from './lib/agent-write-tools.mjs';
import NoteReader from './components/NoteReader.vue';
import NoteImages from './components/NoteImages.vue';
import {validateGrowthSnapshot,cleanGoals,cleanExams,cleanTimetable} from './lib/growth-contract.mjs';
import {chapterTask,examReviewFields,weeklyTaskBatch,materializeReplan,undoReplan,sameRecord} from './lib/growth.mjs';
import {BOOK_TASK_LIMIT,editableLearningProfile,serializeLearningProfile} from './lib/learning-profile.mjs';
import StudyDocument from './components/StudyDocument.vue';
import {resolveExamCalendar,saveExamCalendar} from './lib/exam.mjs';
import {fetchOfficialCalendar} from '../shared/exam-calendar.mjs';
import {removeFocusSession} from './lib/focus-core.mjs';
import {applyTaskFocusMinutes,taskProgressMinutes,restoreSessionProgress} from './lib/task-progress.mjs';
import {DAY_CLOCK} from './lib/day-clock.mjs';
import NoteEditor from './components/NoteEditor.vue';
import AccountMenu from './components/AccountMenu.vue';
import {taskDetails} from './lib/task-details.mjs';
import {cleanEvents} from './lib/calendar-events.mjs';
import {validAvatar} from './lib/avatar.mjs';
import AppIcon from './components/AppIcon.vue';
import {appendPlanRevision,scheduleVersion} from './lib/plan-history.mjs';
import {dependencyError} from './lib/task-constraints.mjs';
import {rescheduleTasks,taskChangeError,restoreDeletedTasks,editableSeries,seriesUpdate} from './lib/task-actions.mjs';
import {noteIsDue} from './lib/notes.mjs';
import {suggestAdaptivePlan,reviewTaskCandidates} from './lib/learning.mjs';
import {rebaseStudyState} from './lib/rebase.mjs';
import { createTaskBatch, createTaskInstances, detectConflict, localDay, suggestSchedule, suggestRecovery, validateTaskFields } from './lib/planner.mjs';
import { normalizeNoteInput, reviewNote } from './lib/notes.mjs';
import { BACKUP_FORMAT, BACKUP_TEXT_LIMIT, createBackup, parseBackup } from './lib/backup.mjs';
import { checkpointFocus, emptyFocus, finishFocus, FOCUS_CHECKPOINT_MS, FOCUS_INTERRUPTION_MS, focusElapsedSeconds, focusTargetSeconds, normalizeFocus, pauseFocus, restoreFocus, startFocus } from './lib/focus-core.mjs';
import { playFocusChime, prepareFocusAudio } from './lib/focus-sound.mjs';
import { copyStudySnapshot, createSaveQueue } from './lib/save-queue.mjs';
import {scheduleAIPlan,undoAIPlan} from './lib/ai-planner.mjs';
import {applyOverdueRecovery,undoOverdueRecovery} from './lib/overdue-recovery.mjs';
import {applyAssistantActions,undoAssistantActions} from './lib/assistant-actions.mjs';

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
const taskEditorPreset=ref(null);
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
const focusNotice = ref(null);
const focusNoticeButton=ref(null);
let focusReturnTarget=null;
const settingsSectionRequest=ref(null);
const undoEntries=ref([]);
const plannerEpoch=ref(0),aiPlanHistory=ref([]);
const adjustmentHistory=ref([]);
const overdueHistory=ref([]);
const assistantHistory=ref([]);
let applyingAdjustment=false;
let applyingAIPlan=false;
let applyingAssistant=false;
function rememberDelete(collection,records,details={}){undoEntries.value=[...undoEntries.value.slice(-19),{collection,records:copyStudySnapshot(records),...details}];}
function undoDelete(){
 const entry=undoEntries.value.at(-1);if(!entry||!state.value||dataError.value)return;
 const ids=new Set(state.value[entry.collection].map(r=>r.id));
 const restoring=entry.records.filter(r=>!ids.has(r.id));
 const updates={[entry.collection]:[...state.value[entry.collection],...restoring]};
 if(entry.collection==='tasks'){
   const restored=restoreDeletedTasks(state.value,entry.records);
   if(restored.error){notify(restored.error);return;}
   updates.tasks=restored.tasks;
 }else if(entry.collection==='sessions'&&entry.taskBefore&&restoring.length){
   const current=state.value.tasks.find(t=>t.id===entry.taskBefore.id);
   const restored=restoreSessionProgress(current,entry.taskBefore,entry.taskAfter);
   if(current&&!restored){notify('任务进度已变化，未覆盖新记录。');return;}
   if(restored)updates.tasks=state.value.tasks.map(t=>t.id===restored.id?restored:t);
 }
 if(!commitGrowth(updates))return;
 undoEntries.value=undoEntries.value.slice(0,-1);notify('已恢复删除的记录');
}
function openAccountSection(section){
 if(section==='account'){navigate('account');return;}
 const sections={profile:'settings-profile',appearance:'settings-appearance',models:'settings-models',preferences:'settings-preferences',widget:'settings-widget'};
 navigate('settings');
 settingsSectionRequest.value=sections[section]?{id:sections[section]}:null;
}

const timerNow = ref(Date.now());
const currentDay=computed(()=>localDay(new Date(timerNow.value)));
provide(DAY_CLOCK,currentDay);
const backupFileInput=ref(null);
const eventEditorOpen=ref(false),editingEvent=ref(null),eventEditorDate=ref(localDay()),eventEditorError=ref('');
const externalBusy=ref(false);
const activeCloudMethod=ref('');
let cloudActionEpoch=0;
const cloudInfo=ref({configured:false,user:null,managed:false,canRemember:false});
const canLocalSignOut=computed(()=>!!cloudInfo.value.user&&(!externalBusy.value||activeCloudMethod.value==='cloudRestore'));
const cloudHistory=ref([]);
const syncStatus=ref({state:'idle',error:'',conflicts:[],lastSuccess:null});
const updateStatus=ref({configured:false,state:'unavailable',reason:'尚未配置正式发布地址'});
const localBackups=ref([]);
const examCalendarBusy=ref(false),examCalendarMessage=ref('');
let examCalendarLastCheck=0;
function applyExamDate(snapshot){const enabled=snapshot.settings?.examToolsEnabled===true,calendar=enabled?resolveExamCalendar(snapshot.profile?.examYear):null;return {...snapshot,...(enabled?{examDate:calendar.date,examDateEstimated:calendar.estimated}:{}),focusDraft:normalizeFocus(snapshot.focusDraft,snapshot.tasks)};}
async function refreshExamCalendar(force=false){
 if(examCalendarBusy.value||(!force&&Date.now()-examCalendarLastCheck<86400000))return;
 examCalendarBusy.value=true;
 try{
  const result=await (window.studyflowDesktop?.examCalendar?.()||fetchOfficialCalendar());
  if(result.ok&&saveExamCalendar(result.record)){
   examCalendarLastCheck=Date.now();
   if(state.value)commit({examDate:resolveExamCalendar(state.value.profile.examYear).date});
   const selectedYear=state.value?.profile?.examYear;
   const calendar=resolveExamCalendar(selectedYear);
   examCalendarMessage.value=Number(selectedYear)===result.record.year?'已联网核对官方公告。':calendar.estimated?'所选年份暂用预计日期规划，获取官方公告后会自动替换。':calendar.date?'已获取最新官方公告，所选年份继续使用已核验的历史公告。':'暂未获取所选招生年份的官方日期，后续可刷新更新。';
  }else examCalendarMessage.value=result.error||'日期已核对，但本机缓存未能保存，请检查存储空间。';
 }catch{examCalendarMessage.value='暂时无法获取官方公告，仍可使用已核验日期。';}
 finally{examCalendarBusy.value=false;}
}
const windowStudyflowIsDesktop = !!window.studyflowDesktop;
const mobileRuntime=window.studyflowDesktop?.platform==='mobile';
const startsOnToday=mobileRuntime||window.matchMedia('(max-width:767px), (pointer:coarse) and (max-height:540px) and (max-width:1100px)').matches;
const manualOpen=ref(false);
const tourOpen=ref(false),tourStep=ref(0);
let tourTaskCount=0;
const mobileTabs=[{id:'today',name:'今天',icon:'home'},{id:'plan',name:'计划',icon:'plan'},{id:'home',name:'小砚',icon:'ai'},{id:'learning',name:'学习',icon:'notes'},{id:'settings',name:'我的',icon:'account'}];
const squareAvailable=computed(()=>!!cloudInfo.value.user?.id&&typeof window.studyflowDesktop?.square==='function');
const learningPages=['learning','focus','notes','square'];
const mobileTabActive=id=>id==='learning'?learningPages.includes(activePage.value):id==='settings'?['settings','account'].includes(activePage.value):id==='home'?agentActive.value:activePage.value===id;
let mobileBackground=false;
let activeWorkspaceId=null;
let hydrationBase=null;
let removeSyncListener=null,removeQuitListener=null,removeSuspendListener=null,removeWidgetListener=null,removeLifecycleListener=null;
const saveQueue = createSaveQueue(async (snapshot,base) => {
 const result=await window.studyflowDesktop.saveData(snapshot,base,activeWorkspaceId);
 if(result?.ok&&result.data&&state.value&&(!result.workspaceId||result.workspaceId===activeWorkspaceId)){
   const merged=rebaseStudyState(snapshot,state.value,result.data);
   if(JSON.stringify(merged)!==JSON.stringify(state.value)){state.value=applyExamDate(merged);stateRevision++;}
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
  { id: 'home', name: '小砚', symbol: '▦' },
  {id:'today',name:'今日总览',symbol:'▦'},
  { id: 'plan', name: '计划与日历', symbol: '▤' },
  { id: 'focus', name: '专注计时', symbol: '◷' },
  { id: 'notes', name: '错题与笔记', symbol: '▣' },
  { id: 'square', name: '学习广场' },
];
const navSecondary = [{id:'settings',name:'设置',symbol:'⚙'}];
const pageNames={learning:'学习',stats:'学习数据',ai:'小砚',account:'账号与同步',settings:'设置'};
const overviewSection=ref('daily'),planView=ref('tasks'),statsReviewRange=ref(null);
watch(()=>state.value?.page,page=>{if(page==='calendar')planView.value='calendar';if(page==='stats'||page==='growth')overviewSection.value=page;});
const activePage = computed(() => {
  const page=state.value?.page;
  if(['stats','growth'].includes(page))return 'today';
  if(page==='calendar')return 'plan';
  return page==='square'&&!squareAvailable.value?'home':page||'home';
});
const isNativePage = computed(() => ['home','today','plan','focus','notes','calendar','stats','ai','growth','account','settings','learning','square'].includes(activePage.value));
const agentActive=computed(()=>['home','ai'].includes(activePage.value));
// Load LangGraph only on first visit. Keep the mounted conversation alive
// while navigating so an unsent message isn't lost.
const agentVisited=ref(false);
watch(()=>!!state.value&&!initializing.value&&agentActive.value,active=>{
  if(active)agentVisited.value=true;
});
const activeName = computed(() => activePage.value==='today'&&overviewSection.value!=='daily'?overviewSection.value==='stats'?'学习数据':'成长进度':activePage.value==='plan'&&planView.value==='calendar'?'计划与日历': [...navPrimary,...navSecondary].find(n => n.id === activePage.value)?.name || pageNames[activePage.value] || '今日总览');
const navGroups=computed(()=>[{name:'我的计划',ids:['home','today']},{name:'任务工作区',ids:['plan','focus']},{name:'积累与成长',ids:squareAvailable.value?['notes','square']:['notes']}].map(group=>({...group,items:group.ids.map(id=>navPrimary.find(item=>item.id===id))})));
const appearance=computed(()=>normalizeAppearance(state.value?.settings?.appearance));
const sidebarCompact=computed(()=>!!state.value?.compactSidebar);
const isDark = computed(() => state.value?.theme === 'dark');
const focusDraft = computed(() => normalizeFocus(state.value?.focusDraft, state.value?.tasks, currentDay.value));
const profile=computed(()=>({nickname:state.value?.profile?.nickname||'学习同学',examYear:state.value?.profile?.examYear||2028,avatar:state.value?.profile?.avatar||''}));

function queueDesktopSave(snapshot,base=null){
 if(window.studyflowDesktop?.saveData)saveQueue.enqueue(snapshot,base);
 else {try{localStorage.setItem(BROWSER_STATE_KEY,JSON.stringify(snapshot));}catch{dataError.value='本地存储已满，请导出备份后清理空间。';}}
}
async function loadDesktopData(){
 agentVisited.value=false;
 agentEntry.value=null;
 focusNotice.value=null;
 undoEntries.value=[];deleteCandidate.value=null;confirmDiscard.value=false;editorOpen.value=false;editingTask.value=null;readingNoteId.value=null;noteEditorOpen.value=false;noteDeleteCandidate.value=null;reviewCandidate.value=null;
 plannerEpoch.value++;aiPlanHistory.value=[];adjustmentHistory.value=[];overdueHistory.value=[];assistantHistory.value=[];
 try{
  const bridge=window.studyflowDesktop;
  const result=bridge?.loadData?await bridge.loadData():{ok:true,data:JSON.parse(localStorage.getItem(BROWSER_STATE_KEY)||localStorage.getItem('studyflow-demo-v1')||'null')};
  if(!result?.ok)throw new Error(result?.error||'无法读取学习数据');
  activeWorkspaceId=result.workspaceId||null;hydrationBase=result.data||null;
  // Never overwrite a damaged collection with the empty installation defaults.
  if(result.data!=null){
    const raw=result.data;
    const collections=['tasks','notes','sessions','checkins','goals','exams','events','habits','habitLogs'];
    if(typeof raw!=='object'||Array.isArray(raw)||collections.some(key=>key in raw&&!Array.isArray(raw[key]))){
      throw new Error('本地记录格式异常，已保留原始数据。');
    }
  }
  const snapshot=initialState(result.data);
  // A restart must not fetch a shared feed until the user opens it again.
  if(snapshot.page==='square')snapshot.page='home';
  state.value=applyExamDate(startsOnToday?{...snapshot,page:'today'}:snapshot);queueDesktopSave(state.value,hydrationBase);syncReminder(state.value);hydrationBase=null;initializing.value=false;bridge?.flushWidgetActions?.();
  void refreshExamCalendar();
  if(state.value.focusDraft?.status==='running'){commit({focusDraft:restoreFocus(state.value.focusDraft,state.value.tasks)});notify('已恢复上次专注进度，计时安全暂停');}
  if(bridge?.cloudStatus){
   cloudInfo.value=await bridge.cloudStatus();if(cloudInfo.value.recoveryPending)navigate('account');
   else if(shouldShowGuide({authenticated:!!cloudInfo.value.user,workspaceId:String(activeWorkspaceId||''),completedVersion:state.value.settings.onboardingVersion,dismissed:state.value.settings.onboardingDismissed})){
    const savedStep=Number(state.value.settings.onboardingStep)||0;
    // The task editor is not restored after restart.
    tourStep.value=[2,3].includes(savedStep)?1:Math.min(5,Math.max(0,savedStep));
    tourOpen.value=true;
    if(tourStep.value>0)navigate(tourStep.value>=4?'home':'plan');
   }
   await refreshLocalBackups();await refreshUpdateStatus();scheduleCloudSync();
  }
 }catch(error){dataError.value=`数据库加载失败，为保护现有数据已暂停：${error.message}`;initializing.value=false;}
}

function commit(updates,reason='更新学习安排') {
  if (!state.value || dataError.value) return;
  const previous=state.value;
  const next=applyExamDate({ ...state.value, ...copyStudySnapshot(updates) });
  if(reason!==null&&Array.isArray(updates.tasks)){
    const beforeById=new Map(previous.tasks.map(task=>[task.id,task]));
    next.tasks=next.tasks.map(task=>{
      const before=beforeById.get(task.id);
      if(before?.autoCompletedByFocus===true&&(before.done!==task.done||before.status!==task.status)){
        const {autoCompletedByFocus:_autoCompletedByFocus,...manualTask}=task;
        return manualTask;
      }
      return task;
    });
  }
  const snapshot = reason===null?next:appendPlanRevision(previous,next,reason);
  state.value = snapshot;
  stateRevision++;
  queueDesktopSave(snapshot,previous);
  syncReminder(snapshot);
  // The main process persists the queue and schedules every saved content change.
}
function setTourStep(step){tourStep.value=step;commit({settings:{...state.value.settings,onboardingStep:step}},null);}
function closeTour(){tourOpen.value=false;commit({settings:{...state.value.settings,onboardingStep:tourStep.value}},null);}
function dismissTour(){tourOpen.value=false;commit({settings:{...state.value.settings,onboardingDismissed:true,onboardingStep:tourStep.value}},null);}
function advanceTour(){
 if(tourStep.value===0){setTourStep(1);navigate('plan');return;}
 if(tourStep.value===2){setTourStep(3);return;}
 if(tourStep.value===4){setTourStep(5);return;}
 if(tourStep.value===5){commit({settings:{...state.value.settings,onboardingVersion:ONBOARDING_VERSION},},null);tourOpen.value=false;notify('互动指引已完成，可在设置里随时重看');return;}
 }
function updateAgentSettings(fields){
 commit({settings:{...state.value.settings,agentIncludeContext:true,agentWebSearch:fields.agentWebSearch!==false}});notify('小砚选项已保存');
}
watch(editorOpen,open=>{
 if(!tourOpen.value)return;
 if(open&&tourStep.value===1){
   tourTaskCount=state.value.tasks.length;
   setTourStep(2);
 }else if(!open&&[2,3].includes(tourStep.value)){
   if(state.value.tasks.length>tourTaskCount){setTourStep(windowStudyflowIsDesktop?4:5);navigate('home');}
   else setTourStep(1);
 }
});

async function retryDatabaseSave() {
  if (!state.value || !dataError.value) return;
  dataError.value = '';
  if (window.studyflowDesktop?.saveData) {
    saveQueue.retry(state.value);
    await saveQueue.flush();
  } else {
    queueDesktopSave(state.value);
  }
  if (!dataError.value) notify('当前学习记录已重新保存');
}

function notify(message) {
  toastText.value = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastText.value = ''; }, 2800);
}

const agentEntry=ref(null);
function openAgent(prompt){agentEntry.value={prompt,at:Date.now()};navigate('home');}
function openReviewStats(report){
 navigate('stats');
 statsReviewRange.value={start:report.start,end:report.end,subjects:report.scopeSubjects};
}
function navigate(page) { if(page==='settings')settingsSectionRequest.value=null;if(page==='ai')page='home';const planningEntry=page==='plan'||page==='calendar';
 const date=activePage.value==='plan'?(planView.value==='calendar'?state.value.calendarDate:state.value.selectedDate):localDay();
 if(page==='calendar'){planView.value='calendar';page='plan';}else if(page==='plan'){planView.value='tasks';}if(page==='stats'||page==='growth'){statsReviewRange.value=null;overviewSection.value=page;page='today';}else if(page==='today')overviewSection.value='daily';if(page==='account'&&window.studyflowDesktop?.cloudStatus)window.studyflowDesktop.cloudStatus().then(status=>{cloudInfo.value=status;}).catch(()=>{});if (state.value && !dataError.value){commit({page,...(planningEntry?{selectedDate:date,calendarDate:date,calendarMonth:date.slice(0,7)}:{})});document.querySelector('.content-container')?.scrollTo({top:0});} }
function saveHabits({habits,logs}){commit({habits,habitLogs:logs});}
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
 if(applyingAdjustment||applyingAIPlan||applyingAssistant){payload.done({error:'另一批日程正在保存，请稍后重试'});return;}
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
 if(applyingAdjustment||applyingAIPlan||applyingAssistant||dataError.value||externalBusy.value)return;const changes=adjustmentHistory.value.at(-1);if(!changes)return;
 const result=undoReplan(state.value,changes);commit({tasks:result.tasks});adjustmentHistory.value=adjustmentHistory.value.slice(0,-1);notify(`已恢复 ${result.restored} 项原安排，保留 ${result.kept} 项已有修改或学习记录的任务`);
}
async function applyAIPlan({answer,input,scope,expected,expectedChapterLinks,expectedUnscheduled,profileBaseline,isCurrent,onCommit,done,baseScheduleVersion,plannedAt}){
 if(applyingAIPlan||applyingAdjustment||applyingAssistant){done({error:'另一批规划正在保存，请稍后重试'});return;}
 applyingAIPlan=true;
 const workspace=activeWorkspaceId;
 const check=()=>{
   if(!isCurrent()||scope!==plannerEpoch.value||workspace!==activeWorkspaceId||externalBusy.value)throw new Error('日程或账号操作已变化，本次规划未添加，请重试');
   if(!state.value||dataError.value)throw new Error('数据暂时无法保存，请先处理保存错误');
   if(baseScheduleVersion&&scheduleVersion(state.value)!==baseScheduleVersion)throw Error('计划版本已经变化，请重新生成预览后确认');
   if(profileBaseline!==undefined&&profileBaseline!==JSON.stringify(state.value.settings?.learningProfile||{}))throw Error('学习档案已更新，请按最新进度重新生成计划。');
 };
 const verifyPreview=result=>{
   if(!expected||!sameRecord(result.created.map(({id,...task})=>task),expected)||!sameRecord(result.chapterLinks,expectedChapterLinks||[]))throw Error('可用时间、任务或教材关联已变化，请重新检查预览。');
   if(expectedUnscheduled&&!sameRecord(result.unscheduled,expectedUnscheduled))throw Error('未排入的任务已变化，请重新检查预览。');
   return result;
 };
 try{
   const previewTime=Number.isFinite(plannedAt)?new Date(plannedAt):new Date();
   check();verifyPreview(scheduleAIPlan(answer,input,state.value,previewTime));
   await saveQueue.flush();check();
   if(window.studyflowDesktop?.workspaceCheckpoint){
     const checkpoint=await window.studyflowDesktop.workspaceCheckpoint('manual');
     if(!checkpoint?.ok)throw new Error(`未能备份原日程，已取消添加：${checkpoint?.error||'未知错误'}`);
   }
   check();
   // Check again after async persistence: edits/sync may have changed capacity.
   const result=verifyPreview(scheduleAIPlan(answer,input,state.value,previewTime));
   const updates={tasks:[...state.value.tasks,...result.created],selectedDate:result.created[0].due,filter:'全部',mode:'fixed',
    ...(result.learningProfile?{settings:{...state.value.settings,learningProfile:result.learningProfile}}:{})};
   if(JSON.stringify({...state.value,...updates}).length>8000000)throw Error('学习数据已超过 8 MB，请导出备份并整理图片。');
   const entry={records:copyStudySnapshot(result.created),count:result.created.length,range:`${input.startDate} — ${input.endDate}`,summary:result.summary};
   onCommit();
   aiPlanHistory.value=[...aiPlanHistory.value.slice(-19),entry];
   commit(updates,'确认智能体生成计划');
   recordToolRuns([{name:'apply_schedule_changes',status:'success',source:'user_confirmed'}]);await saveQueue.flush();
   if(dataError.value)throw new Error('AI 任务已在当前页面保留，但本机保存失败；请先重试保存，勿重复生成');
   done({message:`已加入 ${result.created.length} 项任务${result.unscheduled.length?`，另有 ${result.unscheduled.length} 项未排入`:''}。可在计划与日历查看。`});
 }catch(e){done({error:e.message});}finally{applyingAIPlan=false;}
}
function undoLastAIPlan(){
 if(applyingAIPlan||applyingAssistant||!state.value||dataError.value||externalBusy.value)return;
 const entry=aiPlanHistory.value.at(-1);if(!entry)return;
 const result=undoAIPlan(state.value,entry.records);
 commit({tasks:result.tasks});aiPlanHistory.value=aiPlanHistory.value.slice(0,-1);
 notify(`已撤销 ${result.removed} 项 AI 任务${result.kept?`；保留 ${result.kept} 项已有修改或专注记录的任务`:''}`);
}
function moveTasks({ids,date}){
 const result=rescheduleTasks(state.value.tasks,ids,date,state.value);
 if(result.error){notify(result.error);return;}
 commit({tasks:result.tasks},'批量修改任务日期');notify(`已将 ${result.count} 项任务移至 ${date}`);
}
async function applyAssistantProposal(payload){
 if(applyingAssistant||applyingAIPlan||applyingAdjustment){payload.done({error:'另一批日程正在保存，请稍后重试'});return;}
 applyingAssistant=true;const workspace=activeWorkspaceId;
 const check=()=>{if(!payload.isCurrent()||payload.scope!==plannerEpoch.value||workspace!==activeWorkspaceId||externalBusy.value||dataError.value)throw Error('账号、页面或保存状态已经变化，请重新生成调整预览');};
 try{
  check();applyAssistantActions(state.value,payload.proposal);
  await saveQueue.flush();check();
  if(window.studyflowDesktop?.workspaceCheckpoint){const result=await window.studyflowDesktop.workspaceCheckpoint('manual');if(!result?.ok)throw Error('未能备份当前日程，已取消调整');}
  check();const updates=applyAssistantActions(state.value,payload.proposal);
  payload.onCommit();assistantHistory.value=[...assistantHistory.value.slice(-19),copyStudySnapshot(payload.proposal)];
  commit(updates,'确认智能体调整');recordToolRuns([{name:payload.proposal.preferences?'save_user_preference':'apply_schedule_changes',status:'success',source:'user_confirmed'}]);await saveQueue.flush();
  if(dataError.value)throw Error('调整已保留在当前页面，但本机保存失败；请先重试保存，勿重复提交');
  payload.done({message:payload.proposal.preferences?'已保存学习偏好，可撤销本次修改。':`已应用 ${payload.proposal.changes.length} 项任务调整${payload.proposal.timetable?'和课表更新':''}，可撤销本次调整。`});
 }catch(error){payload.done({error:error.message});}finally{applyingAssistant=false;}
}
function recordToolRuns(runs){
 if(!state.value||dataError.value)return;
 const at=new Date().toISOString();
 const records=runs.filter(run=>TOOL_REGISTRY.some(tool=>tool.name===run.name)&&['success','failed'].includes(run.status)).slice(0,3).map(run=>({requestId:crypto.randomUUID(),workspaceId:String(plannerEpoch.value),name:run.name,status:run.status,source:run.source==='user_confirmed'?'user_confirmed':'assistant',...(run.status==='failed'?{reasonCode:['SCOPE_UNAVAILABLE','INVALID_ARGUMENT','EXECUTION_FAILED','SAVE_FAILED'].includes(run.reasonCode)?run.reasonCode:'EXECUTION_FAILED'}:{}),at}));
 if(!records.length)return;
 commit({settings:{...state.value.settings,agentToolRuns:[...(state.value.settings.agentToolRuns||[]),...records].slice(-2000)}},null);
}
async function applyAgentTool(payload){
 if(applyingAssistant||applyingAIPlan||applyingAdjustment){payload.done({error:'另一批修改正在保存，请稍后重试'});return;}
 applyingAssistant=true;const workspace=activeWorkspaceId;
 const check=()=>{if(!payload.isCurrent()||payload.scope!==plannerEpoch.value||workspace!==activeWorkspaceId||externalBusy.value||dataError.value)throw Error('账号或学习资料已变化，请重新预览');};
 try{
  check();await saveQueue.flush();check();
  const result=applyWriteTool(state.value,payload.proposal,{workspaceId:String(plannerEpoch.value),requestId:payload.proposal.request.requestId,confirmed:true,userTriggered:true,onFocusAction:()=>{}});
  if(window.studyflowDesktop?.workspaceCheckpoint){const backup=await window.studyflowDesktop.workspaceCheckpoint('manual');if(!backup?.ok)throw Error('本地备份失败，未执行工具');}
  check();const fresh=applyWriteTool(state.value,payload.proposal,{workspaceId:String(plannerEpoch.value),requestId:payload.proposal.request.requestId,confirmed:true,userTriggered:true,onFocusAction:()=>{}});
  if(fresh.focusAction){if(fresh.focusAction.name==='start_study_session'){focusTask(fresh.focusAction.taskId);if(focusDraft.value.taskId!==fresh.focusAction.taskId)throw Error('专注任务发生变化，请重新选择');startFocusSession();if(focusDraft.value.status!=='running')throw Error('未能开始专注，请检查前置任务');}else finishFocusSession();}
  if(!fresh.focusAction){
    const {updates,...undoEntry}=payload.proposal;
    assistantHistory.value=[...assistantHistory.value.slice(-19),copyStudySnapshot(undoEntry)];
  }
  commit(fresh.updates,'确认智能体工具操作');await saveQueue.flush();
  if(dataError.value)throw Error('修改已保留，但本地保存失败，请先重试保存，不要重复确认');
  payload.done({message:result.focusAction?'已执行专注操作。':payload.proposal.request.name==='delete_overdue_tasks'?'已删除 '+payload.proposal.changes.length+' 项逾期任务。':'已确认保存工具修改。'});
 }catch(error){payload.done({error:error.message});}finally{applyingAssistant=false;}
}
async function undoAssistantProposal(){
 if(applyingAssistant||applyingAIPlan||applyingAdjustment||externalBusy.value||dataError.value||!assistantHistory.value.length)return;
 applyingAssistant=true;const workspace=activeWorkspaceId,entry=assistantHistory.value.at(-1);
 try{
  await saveQueue.flush();if(dataError.value||externalBusy.value||workspace!==activeWorkspaceId)throw Error('保存或账号状态已变化，请稍后重试撤销');
  const result=entry.request?undoWriteTool(state.value,entry):undoAssistantActions(state.value,entry);
  if(result.restored)commit(result.updates);
  assistantHistory.value=assistantHistory.value.slice(0,-1);await saveQueue.flush();
  if(dataError.value)throw Error('撤销已在当前页面保留，但本机保存失败，请重试保存');
  notify(`已恢复 ${result.restored} 项安排${result.kept?`，保留 ${result.kept} 项后续修改或学习记录`:''}`);
 }catch(error){notify(error.message);}finally{applyingAssistant=false;}
}
function openCreate() { editorError.value = '';editingTask.value = null;taskEditorPreset.value=null;editorOpen.value = true; }
function openRepeatTask(preset){openCreate();taskEditorPreset.value=preset;}
async function saveRepeatGroup({rows,due,count,scope},done){
 try{
  if(scope!==plannerEpoch.value||!state.value||dataError.value||externalBusy.value)throw Error('学习记录暂不可修改，请检查保存状态或账号。');
  if(!Array.isArray(rows)||rows.length<2||rows.length>10||!Number.isInteger(count)||count<2||rows.length*count>365||due<localDay())throw Error('重复任务的日期或数量无效。');
  const current=state.value,created=[];
  for(const [index,row] of rows.entries()){
   const fields={title:row.title,minutes:row.minutes,subject:row.subject||'',due,priority:'中',start:'',end:''};
   if(fields.subject&&!subjects.value.includes(fields.subject))throw Error(`第 ${index+1} 项的科目已变更，请重新选择。`);
   const existing=[...current.tasks,...created];
   const result=createTaskInstances(existing,fields,'daily',count);
   if(result.error)throw Error(`第 ${index+1} 项：${result.error}`);
   if(result.created.some(task=>current.settings.examToolsEnabled&&current.examDate&&task.due>current.examDate))throw Error('重复任务会超过考试日期，请调整起始日或天数。');
   if(result.created.some(task=>existing.some(other=>other.title===task.title&&other.subject===task.subject&&other.due===task.due)))throw Error(`「${fields.title}」在这段日期内已有同名任务，请检查后再提交。`);
   created.push(...result.created);
  }
  const tasks=[...current.tasks,...created],next={...current,tasks};
  for(const candidate of created.slice(0,count)){
   const error=validateScheduleCapacity(next,candidate);
   if(error)throw Error(error);
  }
  if(JSON.stringify(next).length>8000000)throw Error('学习数据已超过 8 MB，请先整理图片或导出备份。');
  commit({tasks,selectedDate:due},'创建每日重复任务系列');
  await saveQueue.flush();
  if(scope!==plannerEpoch.value||dataError.value){
   done({error:'本次任务已提交，请核对保存状态后再继续。',committed:true});return;
  }
  done({message:`已创建 ${rows.length} 个重复系列，共 ${created.length} 项任务。`});
 }catch(error){done({error:error.message});}
}
function openEdit(task) { editorError.value = '';editingTask.value = task;taskEditorPreset.value=null;editorOpen.value = true; }
function openEventEditor(date=state.value?.calendarDate||localDay(),event=null){eventEditorDate.value=date;editingEvent.value=event;eventEditorError.value='';eventEditorOpen.value=true;}
async function saveCalendarEvent(input){
 try{
  if(mobileRuntime){let permission;try{permission=await window.studyflowDesktop.requestNotificationPermission?.();}catch{}if(!permission?.ok)notify('事件已保存；请在手机系统设置中允许通知，提醒才能送达');}
  const events=cleanEvents([...(state.value.events||[]).filter(item=>item.id!==input.id),input]);
  commit({events:events.sort((a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time))},'更新日历事件');
  eventEditorOpen.value=false;editingEvent.value=null;notify('日历事件已保存');
 }catch(error){eventEditorError.value=error.message;}
}
function toggleCalendarEvent(id){commit({events:(state.value.events||[]).map(event=>event.id===id?{...event,done:!event.done}:event)},null);}
function deleteCalendarEvent(id){const event=state.value.events.find(item=>item.id===id);if(!event||!window.confirm(`删除事件「${event.title}」？`))return;commit({events:state.value.events.filter(item=>item.id!==id)},'删除日历事件');notify('事件已删除');}

function saveTask({ fields, repeat, count, editId, editScope='one' }) {
  if (!state.value) return;
  fields=normalizeTaskSchedule({...fields,done:fields.status?fields.status==='done':fields.done});
  const deadlineError=task=>{const deadline=[task.deadline,state.value.settings.examToolsEnabled?state.value.examDate:'',state.value.goals.find(goal=>goal.id===task.goalId)?.deadline].filter(Boolean).sort()[0];return isTaskActive(task)&&[task.due,...taskBlocks(task).map(block=>block.date)].some(date=>deadline&&date>deadline)?'学习时段超过任务、目标或考试截止日期':'';};
  if(deadlineError(fields)){editorError.value=deadlineError(fields);return;}
  if(fields.goalId){const goal=state.value.goals.find(g=>g.id===fields.goalId);if(!goal||goal.subject!==fields.subject||fields.chapterId&&!goal.chapters.some(c=>c.id===fields.chapterId)){editorError.value='关联目标或章节已变更，请重新选择';return;}if(fields.due>goal.deadline){editorError.value='计划日期超过关联目标截止日期';return;}}
  if (editId !== null) {
    const original=state.value.tasks.find(task=>task.id===editId);
    if(!original||!sameRecord(original,editingTask.value)){
      editorError.value='这项任务已在其他位置修改或删除，请关闭编辑框后重新查看。';
      return;
    }
    const series=original.seriesId&&editScope==='future'?editableSeries(state.value,original):[];
    if(series.length){
      const ids=new Set(series.map(task=>task.id));
      const outside=state.value.tasks.filter(task=>!ids.has(task.id));
      const changed=series.map(task=>seriesUpdate(task,original,fields));
      const proposed=[...outside,...changed];
      for(const candidate of changed){
        const error=validateTaskFields(candidate)||deadlineError(candidate)||dependencyError(candidate,proposed);
        if(error){editorError.value=error;return;}
        const conflict=detectConflict(candidate,proposed,candidate.id);
        if(conflict){editorError.value=`${candidate.due} 的时段与「${conflict.title}」冲突，请更换时间。`;return;}
        if(taskBlocks(candidate).length){
          const capacity=validateScheduleCapacity({...state.value,tasks:proposed},candidate);
          if(capacity){editorError.value=capacity;return;}
        }
      }
      const invalid=taskChangeError(proposed,ids);
      if(invalid){editorError.value=invalid;return;}
      if(!isTaskActive(fields)&&focusDraft.value.taskId===editId&&focusDraft.value.status==='running')pauseFocusSession();
      const byId=new Map(changed.map(task=>[task.id,task]));commit({tasks:state.value.tasks.map(task=>byId.get(task.id)||task),selectedDate:fields.due});notify(`已修改这次及之后的 ${changed.length} 项重复任务`);editorOpen.value=false;editingTask.value=null;editorError.value='';return;
    }
    const error = validateTaskFields(fields);
    if (error) { editorError.value = error;return; }
    const conflict = detectConflict(fields, state.value.tasks, editId);
    if (conflict) { editorError.value = `该时段与「${conflict.title}」冲突，请更换时间。`;return; }
    const tasks = state.value.tasks.map(t => t.id === editId ? normalizeTaskSchedule({ ...t, ...fields,...taskDetails(fields), minutes: Number(fields.minutes), title: fields.title.trim() }) : t);
    const changed=tasks.find(task=>task.id===editId);const dependency=dependencyError(changed,tasks);if(dependency){editorError.value=dependency;return;}
    if(taskBlocks(changed).length){const capacity=validateScheduleCapacity(state.value,changed);if(capacity){editorError.value=capacity;return;}}
    const invalid=taskChangeError(tasks,[editId]);
    if(invalid){editorError.value=invalid;return;}
    if(!isTaskActive(changed)&&focusDraft.value.taskId===changed.id&&focusDraft.value.status==='running')pauseFocusSession();
    commit({ tasks, selectedDate: fields.due });
    notify('任务修改已保存');
  } else {
    let result;
    try { result = createTaskInstances(state.value.tasks, fields, repeat, count); }
    catch (error) { editorError.value = error.message;return; }
    if (result.error) { editorError.value = result.error;return; }
    const constraints=taskChangeError([...state.value.tasks,...result.created],result.created.map(t=>t.id));
    if(constraints){editorError.value=constraints;return;}
    if(result.created.some(deadlineError)){editorError.value='重复任务的学习时段超过截止日期';return;}
    for(const candidate of result.created){if(taskBlocks(candidate).length){const capacity=validateScheduleCapacity({...state.value,tasks:[...state.value.tasks,...result.created]},candidate);if(capacity){editorError.value=capacity;return;}}}
    commit({ tasks: [...state.value.tasks, ...result.created], selectedDate: result.created[0].due });
    notify(`已创建 ${result.created.length} 项学习任务`);
  }
  editorOpen.value = false;editingTask.value = null;editorError.value = '';
}
function duplicateTask(task){
 const fields={title:task.title,category:task.category||'learning',subject:task.subject,minutes:task.minutes,priority:task.priority,due:activePage.value==='plan'?state.value.selectedDate:localDay(),start:'',end:'',description:task.description||'',checklist:(task.checklist||[]).map((s,i)=>({...s,id:`step-${Date.now()}-${i}`,done:false}))};
 taskEditorPreset.value=null;editorError.value='';editingTask.value={...fields,id:null};editorOpen.value=true;
}
function toggleTaskStep({taskId,stepId}){
 if(!state.value||dataError.value)return;
 commit({tasks:state.value.tasks.map(t=>t.id===taskId?{...t,checklist:(t.checklist||[]).map(s=>s.id===stepId?{...s,done:!s.done}:s)}:t)});
}
function toggleTask(id) {
 if(!state.value)return;const task=state.value.tasks.find(t=>t.id===id);
 if(task&&!task.done&&task.dependsOn?.some(id=>!state.value.tasks.find(item=>item.id===id)?.done)){notify('请先完成前置任务');return;}
 if(task&&!task.done&&task.reviewNoteId){const note=state.value.notes.find(n=>n.id===task.reviewNoteId);if(note){openReview(note,task.id);return;}}
 const tasks=state.value.tasks.map(t=>t.id===id?{...t,done:!t.done,status:t.done?'pending':'done'}:t);
 const error=taskChangeError(tasks,[id]);
 if(error){notify(error);return;}
 commit({tasks});
 if(task&&!task.done&&!dataError.value)notify('✓ 已完成 · '+task.title);
}
function batchTasks({ids,action,date}){
 if(!state.value||!Array.isArray(ids))return;const records=state.value.tasks.filter(t=>ids.includes(t.id));
 if(!records.length)return;
 if(action==='move'){moveTasks({ids,date});return;}
 if(action==='delete'){
   if(state.value.tasks.some(task=>!ids.includes(task.id)&&task.dependsOn?.some(id=>ids.includes(id)))){notify('仍有其他任务依赖所选任务，请先解除依赖');return;}
   if(!window.confirm(`删除所选 ${records.length} 项任务？历史专注记录保留，删除后可撤销。`))return;
   rememberDelete('tasks',records);commit({tasks:state.value.tasks.filter(t=>!ids.includes(t.id))});notify(`已删除 ${records.length} 项任务`);
 }else if(action==='done'){
 if(records.some(task=>task.dependsOn?.some(id=>!ids.includes(id)&&!state.value.tasks.find(item=>item.id===id)?.done))){notify('所选任务的前置任务尚未完成');return;}
 const ordinary=records.filter(t=>!t.reviewNoteId||!state.value.notes.some(n=>n.id===t.reviewNoteId));
 const completed=new Set(ordinary.map(t=>t.id));
 const tasks=state.value.tasks.map(t=>completed.has(t.id)?{...t,done:true,status:'done'}:t);
 const error=taskChangeError(tasks,completed);
 if(error){notify(error);return;}
 commit({tasks});
 const reviews=state.value.notes.filter(n=>records.some(t=>!t.done&&t.reviewNoteId===n.id));
 if(reviews.length)startReviewQueue(reviews,records.filter(t=>!t.done&&t.reviewNoteId).map(t=>t.id));else notify(`已完成 ${ordinary.length} 项任务`);
 }
}
function confirmDelete(task) { deleteCandidate.value = task; }
function deleteTask() {
  if (!deleteCandidate.value || !state.value) return;
  if(state.value.tasks.some(task=>task.dependsOn?.includes(deleteCandidate.value.id))){notify('仍有其他任务依赖它，请先解除依赖');deleteCandidate.value=null;return;}
  rememberDelete('tasks',[deleteCandidate.value]);
  commit({ tasks: state.value.tasks.filter(t => t.id !== deleteCandidate.value.id) });
  deleteCandidate.value = null;
  notify('任务已删除；历史学习时长不会删除');
}
const startNoteAI=ref(false);
function createNote(mode) { startNoteAI.value=mode==='ai'; noteError.value='';editingNote.value=null;noteEditorOpen.value=true; }
function editNote(note) { noteError.value='';editingNote.value=note;noteEditorOpen.value=true; }
function noteFromAnswer({title,content}){
 noteError.value='';
 editingNote.value={id:null,type:'note',subject:subjects.value[0],title:String(title||'学习助手笔记').slice(0,80),content:String(content||''),reason:'',tags:'学习助手',knowledgePoint:''};
 noteEditorOpen.value=true;
}
function saveNote(input) {
  if (!state.value) return false;
  const result=normalizeNoteInput(input);
  if(result.error){noteError.value=result.error;return false;}
  const fields=result.fields;
  const old=state.value.notes.find(n=>n.id===input.id);
  const noteId=old?.id??state.value.notes.reduce((max,n)=>Math.max(max,Math.ceil(n.id)+1),Date.now());
  const notes=old?state.value.notes.map(n=>n.id===input.id?{...n,...fields}:n):
    [{id:noteId,...fields,
      reviewed:false,reviewCount:0,nextReview:fields.type==='mistake'?localDay():''},...state.value.notes];
  try{validateGrowthSnapshot({...state.value,notes});if(JSON.stringify({...state.value,notes}).length>8000000)throw new Error('学习数据超过 8 MB，请导出备份并整理图片');}catch(e){noteError.value=e.message;return false;}
  commit({notes});noteError.value='';
  if(!input.organized){noteEditorOpen.value=false;notify('学习记录已保存');}
  return noteId;
}
async function saveOrganizedNote(input,done){
 try{
  if(dataError.value)throw Error('本机保存暂不可用，请先处理保存错误。');
  if(input.id&&!state.value.notes.some(note=>note.id===input.id))throw Error('原记录已删除，请重新打开整理结果。');
  const workspace=activeWorkspaceId;
  const noteId=saveNote({...input,type:['mistake','note'].includes(input?.type)?input.type:'mistake',organized:true});
  if(!noteId)throw Error(noteError.value||'无法保存整理结果');
  await saveQueue.flush();
  if(workspace!==activeWorkspaceId){done?.({ok:false,error:'账号已切换，请在原账号查看保存结果。'});return;}
  if(dataError.value){done?.({ok:false,noteId,error:'本机保存失败，请先重试保存。'});return;}
  notify('学习记录已保存');done?.({ok:true,noteId});
 }catch(error){done?.({ok:false,error:error.message});}
}
function readOrganizedNote(id){
 const note=state.value?.notes.find(item=>item.id===id);
 if(note)readNote(note);
}
function startReviewQueue(notes,taskIds=[]){reviewTaskIds.value=taskIds;reviewQueue.value=notes.map(n=>n.id);reviewTotal.value=notes.length;nextReview();}
function nextReview(){const next=reviewQueue.value.map(id=>state.value.notes.find(n=>n.id===id)).find(Boolean);reviewCandidate.value=next||null;reviewRevealed.value=false;}
function openReview(note,taskId=null){startReviewQueue([note],taskId===null?[]:[taskId]);}
function reviewDue(ids){startReviewQueue(state.value.notes.filter(n=>(!Array.isArray(ids)||ids.includes(n.id))&&noteIsDue(n,localDay())).sort((a,b)=>(a.nextReview||'').localeCompare(b.nextReview||'')));}

function reviewStudyNote(note,level='ok') {
  if(!note||!state.value)return;
  const doneIds=new Set(state.value.tasks.filter(t=>t.done).map(t=>t.id));
  const tasks=state.value.tasks.map(t=>t.reviewNoteId===note.id&&(t.due<=localDay()||reviewTaskIds.value.includes(t.id))&&
    isTaskActive(t)&&!t.dependsOn?.some(id=>!doneIds.has(id))?{...t,done:true,status:'done'}:t);
  commit({notes:state.value.notes.map(n=>n.id===note.id?reviewNote(n,localDay(),level):n),tasks});
  reviewQueue.value=reviewQueue.value.filter(id=>id!==note.id);nextReview();
  if(!reviewCandidate.value)notify('复习完成，下次日期已更新');
}
const knownBooks=computed(()=>[...new Set([...(state.value?.notes||[]).map(n=>n.textbook),...(state.value?.settings?.learningProfile?.courses||[]).flatMap(c=>(c.books||[]).map(b=>b.title))].filter(Boolean))]);
function createReviewTasks(ids){
 const scope=new Set(ids);
 const candidates=reviewTaskCandidates({...state.value,notes:state.value.notes.filter(n=>scope.has(n.id))},localDay(),7);if(!candidates.length)return;
 if(!window.confirm(`确认加入以下复习任务？\n${candidates.map(t=>t.due+' '+t.title+' · '+t.minutes+' 分钟').join('\n')}`))return;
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
function calendarNavigate(page){navigate(page);}
function focusTask(id) {
  if (!state.value) return;
  const task = state.value.tasks.find(t => t.id === id);
  if (!task||!isTaskActive(task)) return;
  if (focusDraft.value.status === 'running' || focusElapsedSeconds(focusDraft.value) > 0) {
    navigate('focus');
    if (focusDraft.value.taskId !== id) notify('请先结束或舍弃正在进行的计时，再切换任务');
    return;
  }
  commit({ page:'focus', focusDraft:{...emptyFocus(task.id,task.subject||'其他',focusDraft.value.mode,false,focusDraft.value.customMinutes),selectedOn:localDay()} });
}

function selectFocusTask(id) {
  if(id===0&&focusDraft.value.status!=='running'&&focusElapsedSeconds(focusDraft.value)===0){const mode=focusDraft.value.mode==='task-countdown'?'stopwatch':focusDraft.value.mode;commit({focusDraft:emptyFocus(null,focusDraft.value.subject||subjects.value[0],mode,true,focusDraft.value.customMinutes)});return;}
  if (!state.value || focusDraft.value.status === 'running' || focusElapsedSeconds(focusDraft.value) > 0) return;
  const task=state.value.tasks.find(t=>t.id===id);
  if (task) commit({focusDraft:emptyFocus(task.id,task.subject,focusDraft.value.mode,false,focusDraft.value.customMinutes)});
}
function selectFocusSubject(subject){if(focusDraft.value.free&&subjects.value.includes(subject)&&focusDraft.value.status!=='running'&&focusElapsedSeconds(focusDraft.value)===0)commit({focusDraft:{...focusDraft.value,subject}});}
function changeFocusMode(mode) {
  if (!['stopwatch','pomodoro','task-countdown','countdown'].includes(mode) || focusDraft.value.status === 'running' || focusElapsedSeconds(focusDraft.value) > 0) return;
  if(mode==='task-countdown'&&(!focusDraft.value.taskId||!state.value.tasks.find(task=>task.id===focusDraft.value.taskId)))return;
  commit({focusDraft:{...focusDraft.value,mode}});
}
function changeFocusDuration(minutes){if(focusDraft.value.status==='running'||focusElapsedSeconds(focusDraft.value)>0)return;commit({focusDraft:{...focusDraft.value,customMinutes:Math.max(5,Math.min(600,Math.round(Number(minutes)||25)))}});}
function startFocusSession() {
  const task=state.value?.tasks.find(task=>task.id===focusDraft.value.taskId);
  if(task&&!isTaskActive(task)){notify('请先恢复这个任务，再开始专注');return;}
  if(task?.dependsOn?.some(id=>!state.value.tasks.find(item=>item.id===id)?.done)){notify('请先完成前置任务，再开始此任务');return;}
  if(focusDraft.value.mode==='task-countdown'&&focusTargetSeconds(focusDraft.value,task)===null){notify('该任务时长已用完，请标记完成或编辑剩余量');return;}
  const now=Date.now();
  if (focusDraft.value.status === 'running' || (!focusDraft.value.taskId&&!focusDraft.value.free)) return;
  prepareFocusAudio();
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
function showFocusNotice(title, detail, kind='focus') {
  if(!focusNotice.value)focusReturnTarget=document.activeElement;
  focusNotice.value={title,detail};
  nextTick(()=>focusNoticeButton.value?.focus());
  void playFocusChime(kind);
  window.studyflowDesktop?.focusNotify?.(kind==='break'?'break-done':'pomodoro-done')?.catch?.(()=>{});
}
function dismissFocusNotice(){
  focusNotice.value=null;
  const target=focusReturnTarget;
  focusReturnTarget=null;
  nextTick(()=>{if(target?.isConnected)target.focus();});
}
function finishFocusBreak() {
  showFocusNotice('休息结束','可以开始下一轮学习。','break');
}
function finishFocusSession(auto=false, now=Date.now()) {
  if (!state.value || (focusDraft.value.status === 'idle' && focusElapsedSeconds(focusDraft.value,now)===0)) return;
  const current=focusDraft.value;
  const result=finishFocus(current,now);
  const minutes=result.minutes.reduce((sum,d)=>sum+d.minutes,0);
  const task=state.value.tasks.find(t=>t.id===current.taskId);
  const subject=task?.subject || current.subject || subjects.value[0];
  let nextId=state.value.sessions.reduce((max,s)=>Math.max(max,Math.ceil(s.id)+1),Math.max(Date.now(),1));
  let remainingCredit=task?taskProgressMinutes(task,minutes):0;
  const newSessions=result.minutes.map(day=>{
    const taskCredit=task?Math.min(day.minutes,remainingCredit):0;
    remainingCredit-=taskCredit;
    return {id:nextId++,taskId:current.taskId,subject,date:day.date,minutes:day.minutes,...(task?{taskProgressMinutes:taskCredit}:{})};
  });
  commit({focusDraft:result.draft,
    sessions:[...state.value.sessions,...newSessions],
    tasks:state.value.tasks.map(t=>t.id===current.taskId&&task?applyTaskFocusMinutes(t,minutes):t),
  });
  timerNow.value=now;
  const targetLabel=current.mode==='pomodoro'?'番茄钟':current.mode==='task-countdown'?'任务倒计时':'自定义倒计时';
  const record=minutes?`已保存 ${minutes} 分钟专注记录`:'不足一分钟，本次未计入学习时长';
  if(auto)showFocusNotice(`${targetLabel}结束`,`${task?.title||'本次专注'} · ${record}`);
  else notify(record);
}
function discardFocusSession() { confirmDiscard.value = true; }
function deleteFocusSession(id){
 const session=state.value?.sessions.find(s=>s.id===id);
 if(!session||!window.confirm('删除这条专注记录？对应学习时长会从统计中扣除，删除后可撤销。'))return;
 if(dataError.value||externalBusy.value)return;
 const updates=removeFocusSession(state.value,id);
 const taskBefore=state.value.tasks.find(t=>t.id===session.taskId);
 const taskAfter=updates.tasks.find(t=>t.id===session.taskId);
 rememberDelete('sessions',[session],copyStudySnapshot({taskBefore,taskAfter}));commit(updates);notify('已删除专注记录，统计时长已更新，可撤销');
}
function discardFocusConfirmed() {
  commit({focusDraft:emptyFocus(focusDraft.value.taskId,focusDraft.value.subject,focusDraft.value.mode,focusDraft.value.free,focusDraft.value.customMinutes)});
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
    } else if (focusTargetSeconds(focusDraft.value,state.value.tasks.find(task=>task.id===focusDraft.value.taskId))!==null && focusElapsedSeconds(focusDraft.value,now) >= focusTargetSeconds(focusDraft.value,state.value.tasks.find(task=>task.id===focusDraft.value.taskId))) {
      const target=focusTargetSeconds(focusDraft.value,state.value.tasks.find(task=>task.id===focusDraft.value.taskId));
      const delta=focusElapsedSeconds(focusDraft.value,now)-target;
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
function applySchedule(assignments) {
  if (!state.value || !assignments.length) return;
  const latest = suggestSchedule(state.value, state.value.selectedDate);
  const chosen = latest.assignments;
  if(!sameRecord(chosen,assignments)){notify('可用时间或任务已经变化，请重新查看排期预览');return;}
  const byId = new Map(chosen.map(x => [x.id, x]));
  commit({ tasks: state.value.tasks.map(t => byId.has(t.id) ? { ...t, start: byId.get(t.id).start, end: byId.get(t.id).end } : t), mode: 'fixed' });
  notify(`已应用 ${chosen.length} 项智能排期`);
}
function applyRecovery(assignments){
  if(!state.value||!assignments?.length)return;
  const latest=suggestAdaptivePlan(state.value,localDay());
  if(!sameRecord(latest.assignments,assignments)){notify('任务或可用时间已变更，请重新预览重排方案');return;}
  const slots=new Map(latest.assignments.map(({id,due,start,end,minutes})=>[id,{due,start,end,minutes}]));
  commit({tasks:state.value.tasks.map(task=>slots.has(task.id)?{...task,...slots.get(task.id)}:task)},'重排未来七天');
  notify('已调整 '+slots.size+' 项学习任务');
}
function changeAppearance(id){if(APPEARANCES.some(item=>item.id===id))commit({settings:{...state.value.settings,appearance:id}});}
function switchTheme() { commit({ theme: isDark.value ? 'light' : 'dark' }); }
function updatePlanningBuffer(percent){
  if(!Number.isInteger(percent)||percent<0||percent>40||applyingAIPlan||applyingAdjustment||applyingAssistant)return;
  commit({settings:{...state.value.settings,planningBufferPercent:percent}});
}
async function applyOverduePlan(payload){
  if(applyingAIPlan||applyingAdjustment||applyingAssistant){payload.done({error:'另一批计划正在保存，请稍后重试'});return;}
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
  if(applyingAIPlan||applyingAdjustment||applyingAssistant||dataError.value||externalBusy.value||!overdueHistory.value.length)return;
  const result=undoOverdueRecovery(state.value,overdueHistory.value.at(-1));
  commit({tasks:result.tasks});overdueHistory.value=overdueHistory.value.slice(0,-1);
  notify(`已恢复 ${result.restored} 项原任务，保留 ${result.kept} 项已有修改或学习记录的任务`);
}
async function saveLearningProfile({value,chapterTask:request,baseline,done}){
 try{
  if(!state.value||dataError.value||externalBusy.value)throw Error('档案暂时无法保存，请稍后重试。');
  const current=state.value.settings?.learningProfile||{};
  if(baseline!==undefined&&baseline!==JSON.stringify(current))throw Error('档案已更新，请重新打开教材后编辑。');
  let tasks;
  if(request){
    const profile=editableLearningProfile(current);
    const course=profile.courses[request.courseIndex],book=course?.books[request.bookIndex];
    const chapter=String(request.chapter||'').trim();
    if(!book?.title||!chapter||chapter.length>100)throw Error('请先保存教材名称，再填写具体章节。');
    if(!subjects.value.includes(course.subject))throw Error('这门科目已变更，请先更新学习档案。');
    const taskIds=new Set(state.value.tasks.map(task=>task.id));
    const links=(book.chapterTasks||[]).filter(link=>taskIds.has(link.taskId));
    if(links.some(link=>link.chapter===chapter))throw Error('这个章节已关联任务，请在计划里查看或修改。');
    if(links.length>=BOOK_TASK_LIMIT)throw Error('这本教材已达到可关联的章节任务数。');
    let taskId=request.taskId;
    if(request.useExisting){
      const task=state.value.tasks.find(task=>task.id===taskId&&task.subject===course.subject);
      const linked=profile.courses.some(item=>item.books.some(material=>material.chapterTasks?.some(link=>link.taskId===taskId)));
      if(!task||linked)throw Error('这项任务已关联教材或科目已变更，请重新选择。');
    }else{
      if(!request.date||request.date<localDay())throw Error('请选择今天或之后的计划日期。');
      const {created,error}=createTaskBatch(state.value.tasks,[{title:`${book.title.slice(0,28)} · ${chapter}`.slice(0,60),subject:course.subject,
        due:request.date,minutes:request.minutes,priority:'中',start:'',end:'',description:`教材：${book.title}\n章节：${chapter}`}]);
      if(error)throw Error(error);
      tasks=[...state.value.tasks,...created];
      taskId=created[0].id;
    }
    book.chapterTasks=[...links,{taskId,chapter}];
    value=serializeLearningProfile(profile);
  }
  let validationError='';
  if(!commitGrowth({settings:{...state.value.settings,learningProfile:value},...(tasks?{tasks}:{})},error=>{validationError=error;}))throw Error(validationError);
  await saveQueue.flush();
  if(dataError.value)throw Error(dataError.value);
  done({ok:true});
 }catch(error){done({error:error.message});}
}
async function updateSettings(fields){
  if(mobileRuntime&&fields.reminderEnabled){const permission=await window.studyflowDesktop.requestNotificationPermission?.();if(!permission?.ok){notify('请在手机系统设置中允许通知，学习记录会照常保存');fields={...fields,reminderEnabled:false};}}
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(fields.reminderTime)){notify('提醒时间无效');return;}
  commit({settings:{...state.value.settings,reminderEnabled:!!fields.reminderEnabled,reminderTime:fields.reminderTime,autoStart:!!fields.autoStart}});
  notify('提醒设置已保存');
}
function updateExamTools(enabled){commit({settings:{...state.value.settings,examToolsEnabled:enabled===true}});notify(enabled?'考研工具已开启':'考研工具已收起，原有资料已保留');}
function updateProfile(input){
  const year=Number(input.examYear);
  commit({profile:{...state.value.profile,nickname:String(input.nickname||'学习同学').trim().slice(0,24)||'学习同学',...(Number.isInteger(year)&&year>=2000&&year<=2100?{examYear:year}:{}),avatar:validAvatar(input.avatar)?input.avatar:''}});
  notify('个人资料已保存');
}
function updateSubjects(items){const result=changeSubjects(state.value,items);if(result.error){notify(result.error);return;}commit(result.updates);notify('科目已保存');}
async function openWidget(){try{const result=await window.studyflowDesktop?.widgetOpen?.();if(!result?.ok)notify(result?.error||'小组件暂不可用');else if(result.message)window.alert(result.message);}catch{notify('小组件未能打开，请稍后重试；安卓可长按桌面手动添加。');}}
let reminderSignature='';
function syncReminder(snapshot){
 const payload={enabled:snapshot.settings.reminderEnabled,time:snapshot.settings.reminderTime,autoStart:snapshot.settings.autoStart,workspaceId:activeWorkspaceId,taskSchedule:reminderSchedule(snapshot.tasks),taskReminders:snapshot.settings.taskReminders||[],events:snapshot.events||[]};
 const signature=JSON.stringify(payload);
 if(signature===reminderSignature||!window.studyflowDesktop?.updateReminder)return;
 reminderSignature=signature;
 const retry=()=>{if(reminderSignature===signature)reminderSignature='';};
 Promise.resolve().then(()=>window.studyflowDesktop.updateReminder(payload)).then(result=>{
   if(result?.ok===false)retry();
 },retry);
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
  if(focusDraft.value.status==='running'||focusDraft.value.segments.length){
    notify('请先结束并保存当前专注，再恢复备份。');return false;
  }
  const revision=stateRevision;
  const confirmed=window.confirm(`确定用${source}替换本机全部学习记录吗？\n备份：${incoming.tasks.length} 项任务、${incoming.notes.length} 条笔记、${incoming.sessions.length} 条专注记录。\n\n当前：${state.value.tasks.length} 项任务、${state.value.notes.length} 条笔记、${state.value.sessions.length} 条专注记录。\n已登录时，恢复可能同步到其他设备。建议先导出本地备份。此操作无法直接撤销。`);
  if(!confirmed)return false;
  await saveQueue.flush();
  if(dataError.value)throw new Error('现有数据未能安全保存，已取消恢复');
  if(window.studyflowDesktop?.workspaceCheckpoint){
    const kind=source.startsWith('云端')?'before-cloud-pull':source==='访客区'?'before-guest-copy':'before-import';
    const checkpoint=await window.studyflowDesktop.workspaceCheckpoint(kind);
    if(!checkpoint?.ok)throw new Error(`未能备份原有数据，已取消恢复：${checkpoint?.error||'未知错误'}`);
  }
  if(revision!==stateRevision||dataError.value)throw new Error('当前记录已变化或保存失败，请检查后重新恢复');
  // Restored records can reuse old IDs. Never apply the previous undo stack to them.
  undoEntries.value=[];
  plannerEpoch.value++;aiPlanHistory.value=[];adjustmentHistory.value=[];assistantHistory.value=[];overdueHistory.value=[];
  commit({...initialState(incoming),cloudConfig:state.value.cloudConfig||null},null);
  await saveQueue.flush();
  if(dataError.value)throw new Error(dataError.value);
  notify(`${source}恢复完成`);
  await refreshLocalBackups();
  return true;
}
async function refreshLocalBackups(){
  try{
    const result=await window.studyflowDesktop?.workspaceListBackups?.();
    if(result?.ok)localBackups.value=Array.isArray(result.items)?result.items:[];
    else if(result)notify('未能读取历史备份列表');
  }catch{notify('未能读取历史备份列表');}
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
  if(file.size>BACKUP_TEXT_LIMIT*3){notify('备份超过容量限制');return;}
  if(externalBusy.value)return;
  externalBusy.value=true;
  try{await applyBackup(await file.text());}catch(e){notify(`恢复失败：${e.message}`);}finally{externalBusy.value=false;}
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
   if(JSON.stringify(merged)!==JSON.stringify(state.value))commit(merged,null);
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
  if(!window.studyflowDesktop||(externalBusy.value&&!(method==='cloudSignOut'&&activeCloudMethod.value==='cloudRestore')))return;
  const epoch=++cloudActionEpoch;
  const isCurrent=()=>epoch===cloudActionEpoch;
  activeCloudMethod.value=method;
  externalBusy.value=true;
  try{
    const changesWorkspace=['cloudSignIn','cloudSignUp','cloudSignOut','cloudRestore','cloudDeleteAccount','configureCloud'].includes(method);
    if(changesWorkspace||method==='cloudPasswordReset'){
      await saveQueue.flush();
      if(!isCurrent())return null;
      if(dataError.value)throw new Error('请先处理本机 SQLite 保存失败问题，避免切换账号时丢失修改');
    }
    const result=await window.studyflowDesktop[method](input);
    if(!isCurrent())return null;
    if(!result?.ok)throw new Error(result?.error||'操作失败');
    const status=await window.studyflowDesktop.cloudStatus();
    if(!isCurrent())return null;
    cloudInfo.value=status;
    if(result.warning)window.alert(result.warning);
    if(!result.confirmationRequired&&(changesWorkspace||(method==='cloudPasswordReset'&&result.signedIn))){window.location.reload();return result;}
    notify(result.message || (method==='configureCloud'?'云项目已配置':'云账户操作成功'));
    return result;
  }catch(e){if(isCurrent())notify(e.message);return null;}
  finally{if(isCurrent()){activeCloudMethod.value='';externalBusy.value=false;}}
}
function restoreCloudSession(){return cloudAction('cloudRestore');}
function configureCloud(input){return cloudAction('configureCloud',input);}
function onKeydown(event) {
 if(event.isComposing||event.keyCode===229)return;
 if(tourOpen.value||manualOpen.value){if((event.ctrlKey||event.metaKey)&&/^[nz123]$/i.test(event.key))event.preventDefault();return;}
 const modal=[...document.querySelectorAll('.modal-overlay')].at(-1)||document.querySelector('.agent-preview-dialog');
 if(event.key==='Tab'&&modal){
   const focusable=[...modal.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary,[tabindex="0"]')].filter(el=>el.getClientRects().length);
   const first=focusable[0],last=focusable.at(-1);
   if(event.shiftKey&&(document.activeElement===first||!modal.contains(document.activeElement))){event.preventDefault();last?.focus();}
   if(!event.shiftKey&&(document.activeElement===last||!modal.contains(document.activeElement))){event.preventDefault();first?.focus();}
 }
 if(event.key==='Escape'&&focusNotice.value){dismissFocusNotice();return;}
 if(event.key==='Escape'&&modal?.matches('.agent-preview-dialog')){modal.querySelector('.agent-preview-close').click();return;}
 if(event.key==='Escape'){readingNoteId.value=null;reviewCandidate.value=null;editorOpen.value=false;deleteCandidate.value=null;noteEditorOpen.value=false;noteDeleteCandidate.value=null;confirmDiscard.value=false;return;}
 const typing=event.target?.closest?.('input,textarea,select,[contenteditable="true"]');
 if(!(event.ctrlKey||event.metaKey)||event.altKey)return;
 const key=event.key.toLowerCase();
 if(typing||modal)return;
 if(key==='n'){event.preventDefault();openCreate();}
 if(key==='z'&&!event.shiftKey){event.preventDefault();undoDelete();}
 if(key==='1'){event.preventDefault();navigate('home');}
 if(key==='2'){event.preventDefault();navigate('plan');}
 if(key==='3'){event.preventDefault();navigate('focus');}
}


function goBack(){
 if(agentActive.value){
  const dismiss=document.querySelector('.agent-preview-close')||document.querySelector('.agent-home .skill-menu-trigger[aria-expanded="true"]');
  if(dismiss){dismiss.click();return;}
 }
 const page=activePage.value;
 if(!startsOnToday){if(agentActive.value)window.studyflowDesktop?.minimizeApp?.();else navigate('home');return;}
 if(page==='focus'||page==='notes'||page==='square')navigate('learning');
 else if(page==='account')navigate('settings');
 else if(page==='plan'&&planView.value==='calendar')navigate('plan');
 else if(page!=='today'||overviewSection.value!=='daily')navigate('today');
 else window.studyflowDesktop?.minimizeApp?.();
}
onMounted(() => {
 removeWidgetListener=window.studyflowDesktop?.onWidgetAction?.(input=>{if(!state.value||initializing.value)return;if(input.type==='recovery'){navigate('account');if(input.error)notify(input.error);}else if(input.type==='back')goBack();else if(input.type==='focus')navigate('focus');else if(input.type==='calendar')navigate('calendar');else if(input.type==='settings')navigate('settings');else if(input.type==='task'){const task=state.value.tasks.find(t=>t.id===input.id);if(task){navigate('plan');chooseDate(task.due);openEdit(task);}}else navigate(startsOnToday?'today':'home');});
 removeSyncListener=window.studyflowDesktop?.onSyncEvent?.(receiveSyncEvent);
 removeQuitListener=window.studyflowDesktop?.onBeforeQuit?.(flushBeforeQuit);
 removeSuspendListener=window.studyflowDesktop?.onSuspend?.(()=>{if(focusDraft.value.status==='running')pauseFocusSession();});
 removeLifecycleListener=window.studyflowDesktop?.onLifecycle?.(async isActive=>{if(!state.value||initializing.value)return;if(!isActive){mobileBackground=true;if(focusDraft.value.status==='running')commit({focusDraft:checkpointFocus(focusDraft.value,Date.now())});await saveQueue.flush();}else{lastTickAt=Date.now();lastTickMonotonic=performance.now();tickFocus();mobileBackground=false;}});
 loadDesktopData();window.addEventListener('keydown', onKeydown);lastTickMonotonic=performance.now();focusTicker=setInterval(tickFocus,1000); });
onBeforeUnmount(() => {removeLifecycleListener?.();removeWidgetListener?.();removeSyncListener?.();removeQuitListener?.();removeSuspendListener?.(); window.removeEventListener('keydown', onKeydown);clearInterval(focusTicker);clearTimeout(toastTimer); });
</script>

<template>
  <main class="app-shell agent-redesign" :data-appearance="appearance" :class="{ dark: isDark, 'sidebar-compact':sidebarCompact, 'agent-open':agentActive }">
    <a class="skip-link" href="#study-content">跳到学习内容</a>
    <div class="desktop-titlebar" aria-hidden="true"></div>
    <div class="desktop-layout"><aside class="desktop-sidebar"><div class="brand-row"><img class="brand-square" :src="appearance==='journal'?inkSeal:brandIcon" alt="" /><div><strong>研序</strong></div></div>
      <nav class="desktop-nav" aria-label="学习空间"><section v-for="group in navGroups" :key="group.name" class="nav-group"><h2 class="nav-group-label">{{group.name}}</h2><button v-for="item in group.items" :key="item.id" :class="{active:activePage===item.id}" :aria-label="item.name" :title="item.name" :disabled="initializing||!!dataError" @click="navigate(item.id)"><i v-if="appearance==='journal'&&!sidebarCompact" class="nav-symbol" aria-hidden="true">{{String(navPrimary.indexOf(item)+1).padStart(2,'0')}}</i><AppIcon v-else :name="item.id==='home'?'ai':item.id==='today'?'home':item.id"/><span class="nav-label">{{item.name}}</span><i v-if="item.id==='focus'&&focusDraft.status==='running'" class="nav-running-dot"></i></button></section></nav>

      <div class="sidebar-footer">
        <div v-if="appearance==='journal'&&!sidebarCompact" class="theme-row">夜读模式<LiquidToggle size="sm" aria-label="夜读模式" :disabled="initializing||!!dataError" :model-value="isDark" @update:model-value="switchTheme"/></div>
        <button class="sidebar-toggle" :disabled="initializing||!!dataError" :aria-label="sidebarCompact?'展开侧栏':'收起侧栏'" :title="sidebarCompact?'展开侧栏':'收起侧栏'" @click="commit({compactSidebar:!state.compactSidebar})"><AppIcon name="panel" /></button></div>
    </aside>
    <section class="desktop-main"><header class="desktop-topbar" :class="{'mobile-show-back': activePage==='account'||(activePage==='today'&&overviewSection!=='daily')||['focus','notes'].includes(activePage)}"><div class="topbar-left"><button v-if="learningPages.includes(activePage)&&activePage!=='learning'" class="mobile-learning-back link-button" aria-label="返回学习入口" @click="navigate('learning')">← 学习</button><button v-if="activePage==='account'" class="link-button" @click="navigate('settings')">← 设置</button><button v-if="activePage==='today'&&overviewSection!=='daily'" class="link-button" aria-label="返回今日总览" @click="navigate('today')">← 今日总览</button><span v-else>{{activeName}}</span></div><div class="topbar-right"><button v-if="['offline','error','conflict'].includes(syncStatus.state)" class="status-badge" :class="syncStatus.state" @click="navigate('account')" :title="syncStatus.error"><i></i>{{syncStatus.state==='conflict'?'处理同步冲突':syncStatus.state==='offline'?'离线使用':'同步稍后重试'}}</button>
<AccountMenu :profile="profile" :disabled="initializing||!!dataError" :desktop="windowStudyflowIsDesktop && !mobileRuntime" @open="openAccountSection" /></div></header>
      <div id="study-content" tabindex="-1" class="content-container" v-if="state && !initializing" v-show="isNativePage && !dataError"><StudyAI v-if="agentActive||agentVisited" @create="openCreate" @connect="openAccountSection('models')" @guide="manualOpen=true" @repeat-task="openRepeatTask" @apply-repeat-group="saveRepeatGroup" @agent-settings="updateAgentSettings" @apply-tool="applyAgentTool" @tool-runs="recordToolRuns" @learning-profile="saveLearningProfile" :active="agentActive" :state="state" :entry="agentEntry" :can-undo-plan="!!aiPlanHistory.length" @apply-plan="applyAIPlan" @undo-plan="undoLastAIPlan" @navigate="navigate" :desktop="windowStudyflowIsDesktop" :workspace-key="plannerEpoch" :agent-workspace-id="String(activeWorkspaceId||'guest')" :can-undo="!!assistantHistory.length" @apply-actions="applyAssistantProposal" @undo-actions="undoAssistantProposal" @focus="focusTask" @review-due="reviewDue" @review-stats="openReviewStats" @create-note="createNote" @save-answer="noteFromAnswer" @save-organized-note="saveOrganizedNote" @read-organized-note="readOrganizedNote" /><TodayOverview v-if="activePage==='today'&&overviewSection==='daily'" :state="state" @create="openCreate" @move="moveTasks" @review-due="reviewDue" @navigate="navigate" @batch="batchTasks" @toggle="toggleTask" @edit="openEdit" @duplicate="duplicateTask" @step="toggleTaskStep" @delete="confirmDelete" @focus="focusTask" @habits-change="saveHabits" /><StudySquare v-else-if="activePage==='square'" :state="state" :cloud-status="cloudInfo" @navigate="navigate"/><StudyHub v-else-if="activePage==='learning'" :square-available="squareAvailable" @navigate="navigate"/><StudyPlan @agent="openAgent" v-else-if="activePage==='plan'&&planView==='tasks'" :state="state" :workspace-key="plannerEpoch" :ai-history="aiPlanHistory" :can-undo-adjustment="!!adjustmentHistory.length" :can-undo-recovery="!!overdueHistory.length" @apply-overdue="applyOverduePlan" @undo-overdue="undoOverduePlan" @buffer="updatePlanningBuffer" @ai-adjust="applyDynamicPlan" @undo-adjust="undoDynamicPlan" @navigate="navigate" @ai-plan="applyAIPlan" @ai-undo="undoLastAIPlan" @create="openCreate" @move="moveTasks" @date="chooseDate" @filter="changeFilter" @batch="batchTasks" @toggle="toggleTask" @edit="openEdit" @duplicate="duplicateTask" @step="toggleTaskStep" @delete="confirmDelete" @focus="focusTask" @apply-schedule="applySchedule" @apply-recovery="applyRecovery" /><FocusTimer v-else-if="activePage==='focus'" :state="state" :draft="focusDraft" :now="timerNow" @start="startFocusSession" @pause="pauseFocusSession" @finish="()=>finishFocusSession()" @discard="discardFocusSession" @task="selectFocusTask" @subject="selectFocusSubject" @mode="changeFocusMode" @duration="changeFocusDuration" @break-finish="finishFocusBreak" @delete-task="confirmDelete" @delete-session="deleteFocusSession" /><StudyNotes v-else-if="activePage==='notes'" :state="state" @create="createNote" @open="readNote" @edit="editNote" @delete="confirmDeleteNote" @review="note=>openReview(note)" @review-due="reviewDue" @review-plan="createReviewTasks"/><StudyCalendar @move="moveTasks" v-else-if="activePage==='plan'&&planView==='calendar'" :state="state" @month="changeCalendarMonth" @date="changeCalendarDate" @navigate="calendarNavigate" @add-event="openEventEditor" @edit-event="event=>openEventEditor(event.date,event)" @toggle-event="toggleCalendarEvent" @delete-event="deleteCalendarEvent" /><StudyGrowth @exam="saveGrowthExam" @exam-review="addExamReview" @delete-exam="record=>deleteGrowthRecord('exams',record)" @agent="openAgent" v-else-if="activePage==='today'&&overviewSection==='growth'" :state="state" @goal="saveGrowthGoal" @chapter="changeGoalChapter" @chapter-task="addChapterTask" @delete-goal="record=>deleteGrowthRecord('goals',record)" @timetable="saveTimetable" @weekly-tasks="addWeeklyTasks" @note="noteFromAnswer" @navigate="navigate" /><StudyStats v-else-if="activePage==='today'&&overviewSection==='stats'" :state="state" :review-range="statsReviewRange" /><StudyAccount v-else-if="activePage==='account'" :state="state" :desktop="windowStudyflowIsDesktop" :busy="externalBusy" :cloud-status="cloudInfo" :sync-status="syncStatus" :cloud-history="cloudHistory" :can-local-sign-out="canLocalSignOut" @configure="configureCloud" @signin="input=>cloudAction('cloudSignIn',input)" @restore="restoreCloudSession" @signup="input=>cloudAction('cloudSignUp',input)" @send-code="input=>cloudAction('cloudSendCode',input)" @signout="()=>cloudAction('cloudSignOut')" @navigate="navigate" @guest-import="importGuestData" @password-code="()=>cloudAction('cloudPasswordCode')" @password-change="input=>cloudAction('cloudPasswordChange',input)" @recovery-code="input=>cloudAction('cloudRecoveryCode',input)" @recovery-link="input=>cloudAction('cloudOpenRecovery',input)" @password-reset="input=>cloudAction('cloudPasswordReset',input)" @delete-code="()=>cloudAction('cloudDeleteCode')" @delete-account="deleteCloudAccount" @sync-now="()=>syncStudyData({})" @sync-resolve="choices=>syncStudyData(choices)" @history-refresh="refreshCloudHistory" @history-restore="restoreCloudHistory" /><StudySettings @guide="manualOpen=true" @tour="tourOpen=true;tourStep=0;navigate('plan')" @agent-settings="updateAgentSettings" @learning-profile="saveLearningProfile" v-else-if="activePage==='settings'" :state="state" :desktop="windowStudyflowIsDesktop" :busy="externalBusy" :backups="localBackups" :cloud-status="cloudInfo" :update-status="updateStatus" :sync-status="syncStatus" :section-request="settingsSectionRequest" :exam-calendar-busy="examCalendarBusy" :exam-calendar-message="examCalendarMessage" @exam-refresh="refreshExamCalendar(true)" @theme="switchTheme" @appearance="changeAppearance" @update-check="()=>updateAction('updateCheck')" @update-download="()=>updateAction('updateDownload')" @update-install="()=>updateAction('updateInstall')" @settings="updateSettings" @exam-tools="updateExamTools" @subjects="updateSubjects" @widget="openWidget" @profile="updateProfile" @preview="previewReminder" @export="()=>exportBackup()" @import="importBackup" @restore-backup="restoreLocalBackup" @refresh-backups="refreshLocalBackups" @cloud-configure="configureCloud" @cloud-signin="input=>cloudAction('cloudSignIn',input)" @cloud-signup="input=>cloudAction('cloudSignUp',input)" @cloud-signout="()=>cloudAction('cloudSignOut')" @navigate="navigate" /></div>
      <div v-if="initializing && !dataError" class="loading-state">正在加载研序学习记录…</div>
      <div v-if="dataError" class="database-warning" role="alert"><h3>学习数据暂时未写入磁盘</h3><p>{{ dataError }}</p><p v-if="state">当前会话里的学习记录仍在内存中。请先导出 JSON 备份，再尝试重新保存。</p><div class="settings-actions" v-if="state"><button class="sf-button primary" @click="exportBackup(true)">先导出当前记录</button><button class="sf-button secondary" @click="retryDatabaseSave">重新尝试保存</button></div></div>
    </section></div>
    <nav class="mobile-bottom-nav" aria-label="手机学习导航"><button v-for="item in mobileTabs" :key="item.id" :class="{active:mobileTabActive(item.id), 'mobile-agent-tab':item.id==='home'}" :aria-current="mobileTabActive(item.id)?'page':undefined" :disabled="initializing||!!dataError" @click="navigate(item.id)"><span class="mobile-tab-icon"><AppIcon :name="item.icon"/><i v-if="item.id==='learning'&&focusDraft.status==='running'" class="nav-running-dot" aria-label="专注进行中"></i></span><span>{{item.name}}</span></button></nav>
    <StudyTour v-if="tourOpen" :step="tourStep" :ready="![1,3,4].includes(tourStep)" @next="advanceTour" @close="closeTour" @dismiss="dismissTour"/><StudyManual v-if="manualOpen" @close="manualOpen=false" @navigate="page=>{manualOpen=false;navigate(page)}" @prompt="prompt=>{manualOpen=false;openAgent(prompt)}"/>
    <TaskEditor :tasks="state?.tasks||[]" v-if="editorOpen && state" :task="editingTask" :preset="taskEditorPreset" :goals="state.goals" :date="activePage==='plan' ? state.selectedDate : localDay()" :mode="taskEditorPreset?'flex':state.mode" :error="editorError" @close="editorOpen=false" @save="saveTask" />
    <EventEditor v-if="eventEditorOpen&&state" :event="editingEvent" :date="eventEditorDate" :error="eventEditorError" @close="eventEditorOpen=false" @save="saveCalendarEvent" />
    <datalist v-if="state" id="known-books"><option v-for="book in knownBooks" :key="book" :value="book"/></datalist>
    <NoteReader :key="readingNoteId" v-if="readingNote" :note="readingNote" @close="readingNoteId=null" @edit="note=>{readingNoteId=null;editNote(note)}" @review="note=>{readingNoteId=null;openReview(note)}" />
    <NoteEditor v-if="noteEditorOpen && state" :note="editingNote" :start-ai="!editingNote&&startNoteAI" :error="noteError" @close="noteEditorOpen=false" @save="saveNote" @save-ai="saveOrganizedNote" @review="id=>{noteEditorOpen=false;reviewDue([id])}" />
    <div v-if="reviewCandidate" class="modal-overlay" @click.self="reviewCandidate=null"><section class="edit-dialog" role="dialog" aria-modal="true" aria-labelledby="review-title"><div class="dialog-title"><h2 id="review-title">{{reviewCandidate.title}}</h2><button class="icon-button" aria-label="关闭复习" @click="reviewCandidate=null">×</button></div><p class="subtle"><span v-if="reviewTotal>1">第 {{reviewTotal-reviewQueue.length+1}} / {{reviewTotal}} 道 · </span>先回想，再查看记录。</p><button v-if="!reviewRevealed" class="sf-button primary" @click="reviewRevealed=true">查看错题记录</button><template v-else><StudyDocument class="review-content" :content="reviewCandidate.content" /><NoteImages :attachments="reviewCandidate.attachments||[]" /><p v-if="reviewCandidate.reason" class="subtle">错误原因：{{reviewCandidate.reason}}</p><div class="review-actions"><button class="sf-button secondary" @click="reviewStudyNote(reviewCandidate,'again')">仍不会</button><button class="sf-button secondary" @click="reviewStudyNote(reviewCandidate,'hard')">有些困难</button><button class="sf-button secondary" @click="reviewStudyNote(reviewCandidate,'ok')">可以掌握</button><button class="sf-button primary" @click="reviewStudyNote(reviewCandidate,'easy')">熟练掌握</button></div></template></section></div>
    <input ref="backupFileInput" type="file" accept=".json,application/json" style="display:none" @change="onBackupFile">
    <div v-if="deleteCandidate" class="modal-overlay" @click.self="deleteCandidate=null"><section class="confirm-dialog" role="alertdialog" aria-modal="true"><h2>删除这项学习任务？</h2><p>「{{ deleteCandidate.title }}」将从计划中移除。已记录的专注时长仍然保留。</p><div class="dialog-actions"><button class="sf-button secondary" @click="deleteCandidate=null">取消</button><button class="sf-button danger" @click="deleteTask">确定删除</button></div></section></div>
    <div v-if="noteDeleteCandidate" class="modal-overlay" @click.self="noteDeleteCandidate=null"><section class="confirm-dialog" role="alertdialog" aria-modal="true"><h2>删除这条学习记录？</h2><p>「{{noteDeleteCandidate.title}}」将从错题本／笔记中移除，删除后可以撤销。</p><div class="dialog-actions"><button class="sf-button secondary" @click="noteDeleteCandidate=null">取消</button><button class="sf-button danger" @click="deleteNote">确认删除</button></div></section></div>
    <div v-if="confirmDiscard" class="modal-overlay" @click.self="confirmDiscard=false"><section class="confirm-dialog" role="alertdialog" aria-modal="true"><h2>舍弃这次专注计时？</h2><p>本次还没有写入正式学习记录的时间将被丢弃，此操作无法撤销。</p><div class="dialog-actions"><button class="sf-button secondary" @click="confirmDiscard=false">继续保留</button><button class="sf-button danger" @click="discardFocusConfirmed">确认舍弃</button></div></section></div>
    <div v-if="focusNotice" class="modal-overlay focus-completion-overlay">
      <section class="confirm-dialog focus-completion" role="alertdialog" aria-modal="true" aria-labelledby="focus-completion-title" aria-describedby="focus-completion-detail" @keydown.esc.stop.prevent="dismissFocusNotice">
        <AppIcon name="focus"/>
        <h2 id="focus-completion-title">{{focusNotice.title}}</h2>
        <p id="focus-completion-detail">{{focusNotice.detail}}</p>
        <button ref="focusNoticeButton" class="sf-button primary" @click="dismissFocusNotice">知道了</button>
      </section>
    </div>
    <div v-if="toastText" class="native-toast" role="status">{{ toastText }}<button v-if="undoEntries.length" @click="undoDelete">撤销删除</button></div>
  </main>
</template>
