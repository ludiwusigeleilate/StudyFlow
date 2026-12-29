<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import TodayOverview from './pages/TodayOverview.vue';
import StudyPlan from './pages/StudyPlan.vue';
import FocusTimer from './pages/FocusTimer.vue';
import StudyNotes from './pages/StudyNotes.vue';
import StudyCalendar from './pages/StudyCalendar.vue';
import StudyStats from './pages/StudyStats.vue';
import StudyAI from './pages/StudyAI.vue';
import StudySettings from './pages/StudySettings.vue';
import StudyAccount from './pages/StudyAccount.vue';
import TaskEditor from './components/TaskEditor.vue';
import NoteEditor from './components/NoteEditor.vue';
import LiquidToggle from './components/bencho/LiquidToggle.vue';
import { createTaskInstances, detectConflict, localDay, suggestSchedule, suggestRecovery, validateTaskFields } from './lib/planner.mjs';
import { normalizeNoteInput, reviewNote } from './lib/notes.mjs';
import { BACKUP_FORMAT, createBackup, parseBackup } from './lib/backup.mjs';
import { checkpointFocus, emptyFocus, finishFocus, FOCUS_CHECKPOINT_MS, FOCUS_INTERRUPTION_MS, focusElapsedSeconds, normalizeFocus, pauseFocus, POMODORO_SECONDS, restoreFocus, startFocus } from './lib/focus-core.mjs';
import { copyStudySnapshot, createSaveQueue } from './lib/save-queue.mjs';

const studyFrame = ref(null);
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
const noteError = ref('');
const noteDeleteCandidate = ref(null);
const confirmDiscard = ref(false);
const toastText = ref('');
const timerNow = ref(Date.now());
const breakEndsAt = ref(0);
function beginBreak(minutes) {
  if (![5, 15].includes(minutes) || focusDraft.value.status === 'running') return;
  timerNow.value = Date.now();
  breakEndsAt.value = timerNow.value + minutes * 60_000;
}
const backupFileInput=ref(null);
const externalBusy=ref(false);
const cloudInfo=ref({configured:false,user:null,managed:false,canRemember:false});
const cloudHistory=ref([]);
const syncStatus=ref({state:'idle',error:'',conflicts:[],lastSuccess:null});
const updateStatus=ref({configured:false,state:'unavailable',reason:'尚未配置正式发布地址'});
const localBackups=ref([]);
const windowStudyflowIsDesktop = !!window.studyflowDesktop;
const saveQueue = createSaveQueue(snapshot => window.studyflowDesktop.saveData(snapshot),
  error => { dataError.value = `SQLite 保存失败：${error.message}`; });
let toastTimer = null;
let focusTicker = null;
let lastTickAt = Date.now();
let lastTickMonotonic = 0;
let syncTimer=null;
let updateTimer=null;
let syncDebounce=null;
let syncBusy=false;
let stateRevision=0;

const navPrimary = [
  { id: 'home', name: '今日总览', no: '01' },
  { id: 'plan', name: '学习计划', no: '02' },
  { id: 'focus', name: '专注计时', no: '03' },
  { id: 'notes', name: '错题与笔记', no: '04' },
  { id: 'calendar', name: '学习日历', no: '05' },
];
const navSecondary = [
  { id: 'stats', name: '数据统计', no: '06' },
  { id: 'ai', name: 'AI 学习助手', no: '07' },
  { id: 'account', name: '账号中心', no: '08' },
  { id: 'settings', name: '设置与数据', no: '09' },
];
const navAll = [...navPrimary, ...navSecondary];
const activePage = computed(() => state.value?.page || 'home');
const isNativePage = computed(() => ['home','plan','focus','notes','calendar','stats','ai','account','settings'].includes(activePage.value));
const activeName = computed(() => [...navPrimary,...navSecondary].find(n => n.id === activePage.value)?.name || '今日总览');
const isDark = computed(() => state.value?.theme === 'dark');
const focusDraft = computed(() => normalizeFocus(state.value?.focusDraft, state.value?.tasks));
const profile=computed(()=>({nickname:state.value?.profile?.nickname||'考研同学',examYear:state.value?.profile?.examYear||2028}));

function sendLegacy(type, payload) {
  studyFrame.value?.contentWindow?.postMessage({ type, payload }, '*');
}
function queueDesktopSave(snapshot){
  if (!window.studyflowDesktop?.saveData) return;
  saveQueue.enqueue(snapshot);
}

async function loadDesktopData() {
  if (!studyFrame.value) return;
  try {
    const bridge = window.studyflowDesktop;
    const result = bridge?.loadData ? await bridge.loadData() : { ok: true, data: null };
    if (!result?.ok) throw new Error(result?.error || '无法读取学习数据');
    sendLegacy('studyflow:data-ready', { desktop: !!bridge, state: result.data, workspaceKind: result.workspaceKind });
  } catch (error) {
    dataError.value = `数据库加载失败，为保护现有数据已暂停：${error.message}`;
    initializing.value = false;
  }
}

async function onLegacyMessage(event) {
  if (event.source !== studyFrame.value?.contentWindow) return;
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;
  try {
    if (msg.type === 'studyflow:load-error') {
      dataError.value = '读取学习记录失败，已停止写入，请检查原始数据和备份。';
      initializing.value = false;
    } else if (msg.type === 'studyflow:storage-error' && !windowStudyflowIsDesktop) {
      dataError.value = '浏览器存储不可用或空间不足，请先导出当前学习记录。';
      toastText.value = '';
    } else if (msg.type === 'studyflow:reminder-state') {
      await window.studyflowDesktop?.updateReminder(msg.payload);
    } else if (msg.type === 'studyflow:preview-reminder') {
      await window.studyflowDesktop?.previewReminder();
    } else if (msg.type === 'studyflow:state-update') {
      const snapshot = msg.payload?.state;
      if (!snapshot || !Array.isArray(snapshot.tasks) || !Array.isArray(snapshot.notes) || !Array.isArray(snapshot.sessions) || !Array.isArray(snapshot.checkins)) return;
      // Vue owns all nine visible pages. Ignore iframe echoes of Vue edits to
      // prevent stale asynchronous postMessage replies from reverting new data.
      if (!state.value || !isNativePage.value) {
        state.value = copyStudySnapshot(snapshot);
        queueDesktopSave(snapshot);
      }
    } else if (msg.type === 'studyflow:hydrated') {
      initializing.value = false;
      // Pause recovered sessions before awaiting any optional network or desktop service.
      if (state.value?.focusDraft?.status === 'running') {
        commit({ focusDraft: restoreFocus(state.value.focusDraft, state.value.tasks) });
        notify('已恢复上次专注进度，计时安全暂停');
      }
      const configuration=state.value?.cloudConfig;
      if(window.studyflowDesktop?.cloudStatus){
        cloudInfo.value=await window.studyflowDesktop.cloudStatus();
        if(configuration?.provider==='cloudbase'&&configuration.envId&&configuration.anonKey&&!cloudInfo.value?.managed){
          const result=await window.studyflowDesktop.configureCloud(configuration);
          if(result?.ok)cloudInfo.value=await window.studyflowDesktop.cloudStatus();
        }
        await refreshLocalBackups();
        await refreshUpdateStatus();
        if(cloudInfo.value?.user) scheduleCloudSync(2000);
      }
    }
  } catch (error) {
    console.warn('桌面能力暂不可用：', error);
  }
}

function commit(updates) {
  if (!state.value || dataError.value) return;
  const snapshot = copyStudySnapshot({ ...state.value, ...updates });
  state.value = snapshot;
  stateRevision++;
  queueDesktopSave(snapshot);
  sendLegacy('studyflow:replace-state', { state: snapshot });
  if(cloudInfo.value?.user)scheduleCloudSync(18_000);
}

function retryDatabaseSave() {
  if (!state.value) return;
  dataError.value = '';
  if (!windowStudyflowIsDesktop) {
    sendLegacy('studyflow:replace-state', { state: state.value });
  } else saveQueue.retry(state.value);
  notify('正在重新尝试保存…');
}

function notify(message) {
  toastText.value = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastText.value = ''; }, 2800);
}

function navigate(page) { if (state.value && !dataError.value) commit({ page }); }
function openCreate() { editorError.value = '';editingTask.value = null;editorOpen.value = true; }
function openEdit(task) { editorError.value = '';editingTask.value = task;editorOpen.value = true; }

function saveTask({ fields, repeat, count, editId }) {
  if (!state.value) return;
  const filter = state.value.filter === fields.subject ? fields.subject : '全部';
  if (editId !== null) {
    if (!state.value.tasks.some(task => task.id === editId)) {
      editorError.value = '任务已被移除，请关闭后重新检查计划。';
      return;
    }
    const error = validateTaskFields(fields);
    if (error) { editorError.value = error;return; }
    const conflict = detectConflict(fields, state.value.tasks, editId);
    if (conflict) { editorError.value = `该时段与「${conflict.title}」冲突，请更换时间。`;return; }
    const tasks = state.value.tasks.map(t => t.id === editId ? { ...t, ...fields, minutes: Number(fields.minutes), title: fields.title.trim() } : t);
    commit({ tasks, selectedDate: fields.due, filter });
    notify('任务修改已保存');
  } else {
    let result;
    try { result = createTaskInstances(state.value.tasks, fields, repeat, count); }
    catch (error) { editorError.value = error.message;return; }
    if (result.error) { editorError.value = result.error;return; }
    commit({ tasks: [...state.value.tasks, ...result.created], selectedDate: result.created[0].due, filter });
    notify(`已创建 ${result.created.length} 项学习任务`);
  }
  editorOpen.value = false;editingTask.value = null;editorError.value = '';
}
function toggleTask(id) { if (state.value) commit({ tasks: state.value.tasks.map(t => t.id === id ? { ...t, done: !t.done } : t) }); }
function confirmDelete(task) { deleteCandidate.value = task; }
function deleteTask() {
  if (!deleteCandidate.value || !state.value) return;
  commit({ tasks: state.value.tasks.filter(t => t.id !== deleteCandidate.value.id) });
  deleteCandidate.value = null;
  notify('任务已删除；历史学习时长不会删除');
}
function createNote() { noteError.value='';editingNote.value=null;noteEditorOpen.value=true; }
function editNote(note) { noteError.value='';editingNote.value=note;noteEditorOpen.value=true; }
function saveNote(input) {
  if (!state.value) return;
  const result=normalizeNoteInput(input);
  if(result.error){noteError.value=result.error;return;}
  const fields=result.fields;
  const old=state.value.notes.find(n=>n.id===input.id);
  const notes=old?state.value.notes.map(n=>n.id===input.id?{...n,...fields}:n):
    [{id:state.value.notes.reduce((max,n)=>Math.max(max,Math.ceil(n.id)+1),Date.now()),...fields,
      reviewed:false,reviewCount:0,nextReview:fields.type==='mistake'?localDay():''},...state.value.notes];
  commit({notes});noteEditorOpen.value=false;notify('学习记录已保存');
}
function reviewStudyNote(note) {
  commit({notes:state.value.notes.map(n=>n.id===note.id?reviewNote(n):n)});
  notify('已记录本次复习，并安排下一次回顾');
}
function confirmDeleteNote(note){noteDeleteCandidate.value=note;}
function deleteNote(){
  if(!noteDeleteCandidate.value)return;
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
  if (!state.value || focusDraft.value.status === 'running' || focusElapsedSeconds(focusDraft.value) > 0) return;
  const task=state.value.tasks.find(t=>t.id===id);
  if (task) commit({focusDraft:emptyFocus(task.id,task.subject,focusDraft.value.mode)});
}
function changeFocusMode(mode) {
  if (!['stopwatch','pomodoro'].includes(mode) || focusDraft.value.status === 'running' || focusElapsedSeconds(focusDraft.value) > 0) return;
  commit({focusDraft:emptyFocus(focusDraft.value.taskId,focusDraft.value.subject,mode)});
}
function startFocusSession() {
  const now=Date.now();
  if (focusDraft.value.status === 'running' || !focusDraft.value.taskId) return;
  breakEndsAt.value = 0;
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
  const subject=task?.subject || current.subject || '408';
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
  commit({focusDraft:emptyFocus(focusDraft.value.taskId,focusDraft.value.subject,focusDraft.value.mode)});
  confirmDiscard.value=false;
  notify('本次未保存的计时已舍弃');
}
function tickFocus() {
  const now=Date.now();
  if (breakEndsAt.value && now >= breakEndsAt.value) {
    breakEndsAt.value = 0;
    notify('休息结束，可以继续专注了');
    window.studyflowDesktop?.focusNotify?.('break-done')?.catch?.(() => {});
  }
  const monotonic=performance.now();
  const wallGap=now-lastTickAt;
  const monotonicGap=monotonic-lastTickMonotonic;
  lastTickAt=now;lastTickMonotonic=monotonic;
  if (!initializing.value && !dataError.value && focusDraft.value.status === 'running') {
    if (wallGap > FOCUS_INTERRUPTION_MS || Math.abs(wallGap-monotonicGap) > 15_000) {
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
  const latest = suggestSchedule(state.value.tasks, state.value.selectedDate);
  const chosen = latest.assignments.filter(x => assignments.some(a =>
    a.id === x.id && a.due === x.due && a.start === x.start && a.end === x.end));
  if (chosen.length !== assignments.length) { notify('任务已变更，请重新预览排期'); return; }
  const byId = new Map(chosen.map(x => [x.id, x]));
  commit({ tasks: state.value.tasks.map(t => byId.has(t.id) ? { ...t, start: byId.get(t.id).start, end: byId.get(t.id).end } : t), mode: 'fixed' });
  notify(`已应用 ${chosen.length} 项智能排期`);
}
function applyRecovery(assignments){
  if(!state.value||!assignments?.length)return;
  const latest=suggestRecovery(state.value.tasks,localDay());
  const agreed=latest.assignments.filter(item=>assignments.some(a=>a.id===item.id&&a.from===item.from&&a.due===item.due));
  if(agreed.length!==assignments.length){notify('任务已变更，请重新预览重排方案');return;}
  const destinations=new Map(agreed.map(item=>[item.id,item.due]));
  commit({tasks:state.value.tasks.map(task=>destinations.has(task.id)?{...task,due:destinations.get(task.id)}:task)});
  notify(`已重排 ${agreed.length} 项逾期任务`);
}
function switchTheme() { commit({ theme: isDark.value ? 'light' : 'dark' }); }
function updateSettings(fields){
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(fields.reminderTime)){notify('提醒时间无效');return;}
  commit({settings:{...state.value.settings,reminderEnabled:!!fields.reminderEnabled,reminderTime:fields.reminderTime,autoStart:!!fields.autoStart}});
  notify('提醒设置已保存');
}
function updateProfile(input){
  const year=Number(input.examYear);
  commit({profile:{nickname:String(input.nickname||'考研同学').trim().slice(0,24)||'考研同学',examYear:year>=2027&&year<=2031?year:2028}});
  notify('个人资料已保存');
}
function updateExam(date){
  if(date&&!/^\d{4}-\d{2}-\d{2}$/.test(date)){notify('日期格式有误');return;}
  commit({examDate:date});
}
async function previewReminder(){
  const result=await window.studyflowDesktop?.previewReminder?.();
  notify(result?.ok?'已发送系统通知预览':'系统通知不可用，请检查 Windows 通知权限');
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
function cloudSnapshot(){
  const {cloudConfig:_cloud,...snapshot}=copyStudySnapshot({...state.value,page:'home',focusDraft:null});
  return snapshot;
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
function scheduleCloudSync(delay=18_000){
  clearTimeout(syncDebounce);
  if(!cloudInfo.value?.user||!window.studyflowDesktop?.cloudSync)return;
  syncDebounce=setTimeout(()=>syncStudyData(),delay);
}
async function syncStudyData(resolutions){
  if(!state.value||initializing.value||dataError.value||externalBusy.value||syncBusy||!cloudInfo.value?.user)return;
  if(syncStatus.value.conflicts?.length&&!resolutions)return;
  if (dialogOpen.value) { scheduleCloudSync(); return; }
  syncBusy=true;
  syncStatus.value={...syncStatus.value,state:'syncing',error:''};
  const revision=stateRevision;
  try{
    await saveQueue.flush();
    if(dataError.value)throw new Error('本地尚有未保存的修改，已暂停云同步');
    const snapshot=cloudSnapshot();
    const result=await window.studyflowDesktop.cloudSync({snapshot,resolutions});
    if(!result?.ok){
      if(result?.conflict&&result.conflicts?.length){
        syncStatus.value={...syncStatus.value,state:'conflict',conflicts:result.conflicts,error:result.error};
        return;
      }
      throw new Error(result?.error||'自动同步暂时不可用');
    }
    if(revision!==stateRevision || dialogOpen.value){
      // A study edit took place during the network operation. Do not replace
      // it with a stale roundtrip; the next sync will reconcile both changes.
      syncStatus.value={...syncStatus.value,state:'pending',conflicts:[],error:''};
      scheduleCloudSync(1000);
      return;
    }
    if(result.changed){
      const check=await window.studyflowDesktop.workspaceCheckpoint('before-cloud-pull');
      if(!check?.ok)throw new Error(`同步前本地检查点失败：${check?.error||'未知原因'}`);
      // A save can finish while the checkpoint dialog or disk write is pending.
      if (revision !== stateRevision || dialogOpen.value || dataError.value) {
        syncStatus.value = { ...syncStatus.value, state: 'pending', conflicts: [] };
        scheduleCloudSync(1000);
        return;
      }
      // The outgoing cloud snapshot deliberately clears the local timer and page.
      commit({ ...result.snapshot, page: state.value.page, focusDraft: state.value.focusDraft,
        cloudConfig: state.value.cloudConfig || null });
      await saveQueue.flush();
      if(dataError.value)throw new Error(dataError.value);
      await refreshLocalBackups();
    }
    const acknowledged=await window.studyflowDesktop.cloudSyncAcknowledge({updatedAt:result.updatedAt});
    if(!acknowledged?.ok)throw new Error(acknowledged?.error||'同步基线未保存');
    syncStatus.value={state:'synced',error:'',conflicts:[],lastSuccess:Date.now()};
    cloudInfo.value=await window.studyflowDesktop.cloudStatus();
  }catch(error){
    syncStatus.value={...syncStatus.value,state:'error',error:`云同步暂停：${error.message}`};
  }finally{syncBusy=false;}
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
      if (syncBusy) throw new Error('正在同步学习记录，请稍后再切换账号');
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
async function pushCloud(){
  if(!state.value||externalBusy.value||syncBusy)return;
  if(!window.confirm('将用本机全部学习数据覆盖云端快照。云端旧版本可能无法恢复，确定上传吗？'))return;
  externalBusy.value=true;
  try{
    await saveQueue.flush();
    if(dataError.value)throw new Error(dataError.value);
    const snapshot=cloudSnapshot();
    let result=await window.studyflowDesktop.cloudPush(snapshot);
    if(result?.conflict){
      const overwrite=window.confirm('检测到云端已经有其他版本的学习数据。\n\n建议取消后分别导出两台电脑的 JSON 备份，先核对差异。\n\n如果继续，将强制覆盖云端现有数据，可能丢失另一台电脑的修改。确定继续吗？');
      if(!overwrite)return;
      result=await window.studyflowDesktop.cloudPush({snapshot,force:true});
    }
    if(!result?.ok)throw new Error(result?.error||'上传失败');
    cloudInfo.value=await window.studyflowDesktop.cloudStatus();
    syncStatus.value={state:'synced',conflicts:[],error:'',lastSuccess:Date.now()};
    notify('已上传学习数据至云端');
  }catch(e){notify(`云端上传失败：${e.message}`);}finally{externalBusy.value=false;}
}
async function pullCloud(){
  if(!state.value||externalBusy.value||syncBusy)return;
  externalBusy.value=true;
  try{
    const result=await window.studyflowDesktop.cloudPull();
    if(!result?.ok)throw new Error(result?.error||'下载失败');
    if(!result.found){notify('云端还没有学习备份');return;}
    const serialized=JSON.stringify({format:BACKUP_FORMAT,state:result.snapshot});
    const applied=await applyBackup(serialized,`云端快照（${result.updatedAt?.slice(0,16).replace('T',' ')||'未知时间'}）`);
    if(applied){
      const acknowledgement=await window.studyflowDesktop.cloudAcknowledgePull(result.updatedAt);
      if(!acknowledgement?.ok)notify('本地数据已恢复，但同步基线未记录；下次上传时仍需核对冲突');
      cloudInfo.value=await window.studyflowDesktop.cloudStatus();
      syncStatus.value={state:'synced',conflicts:[],error:'',lastSuccess:Date.now()};
    }
  }catch(e){notify(`云端下载失败：${e.message}`);}finally{externalBusy.value=false;}
}
const dialogOpen = computed(() => !!(editorOpen.value || noteEditorOpen.value ||
  deleteCandidate.value || noteDeleteCandidate.value || confirmDiscard.value));
let opener = null;
watch(dialogOpen, async open => {
  if (open) opener = document.activeElement;
  await nextTick();
  if (open) {
    const dialog = document.querySelector('.modal-overlay');
    (dialog?.querySelector('[autofocus]') || dialog?.querySelector('button'))?.focus();
  } else {
    const target = opener?.isConnected ? opener : document.querySelector('.page-head button');
    target?.focus({ preventScroll: true });
    opener = null;
  }
});
function onKeydown(event) {
  if (!dialogOpen.value || event.isComposing || event.defaultPrevented) return;
  if (event.key === 'Escape') {
    editorOpen.value = false;
    noteEditorOpen.value = false;
    deleteCandidate.value = null;
    noteDeleteCandidate.value = null;
    confirmDiscard.value = false;
  } else if (event.key === 'Tab') {
    const controls = document.querySelectorAll(
      '.modal-overlay :is(button,input,select,textarea,[tabindex]):not(:disabled,[tabindex="-1"])'
    );
    const first = controls[0], last = controls[controls.length - 1];
    if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  }
}

onMounted(() => { window.addEventListener('message', onLegacyMessage);window.addEventListener('keydown', onKeydown);lastTickMonotonic=performance.now();focusTicker=setInterval(tickFocus,1000);syncTimer=setInterval(()=>syncStudyData(),120_000);updateTimer=setInterval(refreshUpdateStatus,30_000); });
onBeforeUnmount(() => { window.removeEventListener('message', onLegacyMessage);window.removeEventListener('keydown', onKeydown);clearInterval(focusTicker);clearInterval(syncTimer);clearInterval(updateTimer);clearTimeout(syncDebounce);clearTimeout(toastTimer); });
</script>

<template>
  <main class="app-shell" :class="{ dark: isDark }">
    <div class="desktop-titlebar">
      <div class="desktop-title"><span class="title-logo"></span><strong>StudyFlow</strong><span>/ 考研学习工作台</span></div>
      <div class="desktop-title-right"><span>Windows · v1.5 RC</span><span class="version-badge">开发验收版</span></div>
    </div>
    <div class="desktop-layout" :inert="dialogOpen">
      <aside class="desktop-sidebar">
        <div class="brand-row"><span class="brand-square">学</span><strong>StudyFlow</strong></div>
        <nav class="desktop-nav" aria-label="学习空间">
          <button
            v-for="item in navPrimary"
            :key="item.id"
            type="button"
            :class="{ active: activePage === item.id }"
            :aria-current="activePage === item.id ? 'page' : undefined"
            :disabled="initializing || !!dataError"
            @click="navigate(item.id)"
          >
            <i class="nav-symbol">{{ item.no }}</i><span>{{ item.name }}</span>
            <i v-if="item.id === 'focus' && focusDraft.status === 'running'" class="nav-running-dot"></i>
          </button>
        </nav>
        <div class="nav-gap"></div>
        <nav class="desktop-nav" aria-label="更多功能">
          <button
            v-for="item in navSecondary"
            :key="item.id"
            type="button"
            :class="{ active: activePage === item.id }"
            :aria-current="activePage === item.id ? 'page' : undefined"
            :disabled="initializing || !!dataError"
            @click="navigate(item.id)"
          >
            <i class="nav-symbol">{{ item.no }}</i><span>{{ item.name }}</span>
          </button>
        </nav>
        <div class="sidebar-footer">
          <div class="theme-row">
            <span class="theme-label">夜读模式</span>
            <LiquidToggle :model-value="isDark" :disabled="initializing || !!dataError" aria-label="夜读模式" @update:model-value="switchTheme" />
          </div>
          <button type="button" class="profile-block" :disabled="initializing || !!dataError" @click="navigate('account')">
            <span class="profile-avatar">{{ profile.nickname.charAt(0) }}</span>
            <span class="profile-text"><strong>{{ profile.nickname }}</strong><small>{{ cloudInfo.user ? '已登录' : '访客' }}</small></span>
          </button>
        </div>
      </aside>

      <section class="desktop-main">
        <header class="desktop-topbar">
          <div class="bread-crumb">工作台 <span>/</span> <strong>{{ activeName }}</strong></div>
          <div class="topbar-right">
            <button type="button" class="account-top-button" :disabled="initializing || !!dataError" @click="navigate('account')">{{ cloudInfo.user ? '我的账号' : '登录 / 注册' }}</button>
            <div class="status-badge"><i></i>{{ windowStudyflowIsDesktop ? (cloudInfo.user ? '账号本地库' : '访客本地库') : '浏览器预览' }}</div>
          </div>
        </header>

        <nav class="mobile-nav" aria-label="页面切换">
          <button
            v-for="item in navAll"
            :key="item.id"
            type="button"
            class="mnav"
            :class="{ active: activePage === item.id }"
            :aria-current="activePage === item.id ? 'page' : undefined"
            :disabled="initializing || !!dataError"
            @click="navigate(item.id)"
          >{{ item.name }}</button>
          <span class="mnav-gap"></span>
          <button type="button" class="mnav-theme" :aria-pressed="isDark" :disabled="initializing || !!dataError" @click="switchTheme">{{ isDark ? '日间' : '夜读' }}</button>
        </nav>

        <div v-if="state && !initializing && !dataError" v-show="isNativePage" class="content-container">
          <TodayOverview v-if="activePage === 'home'" :state="state" @create="openCreate" @navigate="navigate" @toggle="toggleTask" @edit="openEdit" @delete="confirmDelete" @focus="focusTask" @checkin="toggleCheckin" />
          <StudyPlan v-else-if="activePage === 'plan'" :state="state" @create="openCreate" @mode="changeMode" @date="chooseDate" @filter="changeFilter" @toggle="toggleTask" @edit="openEdit" @delete="confirmDelete" @focus="focusTask" @apply-schedule="applySchedule" @apply-recovery="applyRecovery" />
          <FocusTimer v-else-if="activePage === 'focus'" :state="state" :draft="focusDraft" :now="timerNow" :break-ends-at="breakEndsAt" @begin-break="beginBreak" @cancel-break="breakEndsAt = 0" @start="startFocusSession" @pause="pauseFocusSession" @finish="() => finishFocusSession()" @discard="discardFocusSession" @task="selectFocusTask" @mode="changeFocusMode" />
          <StudyNotes v-else-if="activePage === 'notes'" :state="state" @create="createNote" @edit="editNote" @delete="confirmDeleteNote" @review="reviewStudyNote" />
          <StudyCalendar v-else-if="activePage === 'calendar'" :state="state" @month="changeCalendarMonth" @date="changeCalendarDate" @checkin="calendarCheckin" @navigate="calendarNavigate" @view="changeCalendarView" @year="changeCalendarYear" />
          <StudyStats v-else-if="activePage === 'stats'" :state="state" />
          <StudyAI v-else-if="activePage === 'ai'" :state="state" :desktop="windowStudyflowIsDesktop" />
          <StudyAccount
            v-else-if="activePage === 'account'"
            :state="state"
            :desktop="windowStudyflowIsDesktop"
            :busy="externalBusy"
            :cloud-status="cloudInfo"
            :sync-status="syncStatus"
            :cloud-history="cloudHistory"
            @configure="configureCloud"
            @signin="input => cloudAction('cloudSignIn', input)"
            @restore="restoreCloudSession"
            @signup="input => cloudAction('cloudSignUp', input)"
            @send-code="input => cloudAction('cloudSendCode', input)"
            @signout="() => cloudAction('cloudSignOut')"
            @push="pushCloud"
            @pull="pullCloud"
            @navigate="navigate"
            @guest-import="importGuestData"
            @password-code="() => cloudAction('cloudPasswordCode')"
            @password-change="input => cloudAction('cloudPasswordChange', input)"
            @recovery-code="input => cloudAction('cloudRecoveryCode', input)"
            @password-reset="input => cloudAction('cloudPasswordReset', input)"
            @delete-code="() => cloudAction('cloudDeleteCode')"
            @delete-account="deleteCloudAccount"
            @sync-now="() => syncStudyData()"
            @sync-resolve="choices => syncStudyData(choices)"
            @history-refresh="refreshCloudHistory"
            @history-restore="restoreCloudHistory"
          />
          <StudySettings
            v-else-if="activePage === 'settings'"
            :state="state"
            :desktop="windowStudyflowIsDesktop"
            :busy="externalBusy"
            :backups="localBackups"
            :cloud-status="cloudInfo"
            :update-status="updateStatus"
            @update-check="() => updateAction('updateCheck')"
            @update-download="() => updateAction('updateDownload')"
            @update-install="() => updateAction('updateInstall')"
            @settings="updateSettings"
            @profile="updateProfile"
            @exam="updateExam"
            @preview="previewReminder"
            @export="() => exportBackup()"
            @import="importBackup"
            @restore-backup="restoreLocalBackup"
            @refresh-backups="refreshLocalBackups"
            @cloud-configure="configureCloud"
            @cloud-signin="input => cloudAction('cloudSignIn', input)"
            @cloud-signup="input => cloudAction('cloudSignUp', input)"
            @cloud-signout="() => cloudAction('cloudSignOut')"
            @cloud-push="pushCloud"
            @cloud-pull="pullCloud"
            @navigate="navigate"
          />
        </div>
        <iframe ref="studyFrame" class="legacy-content-frame" :src="windowStudyflowIsDesktop ? './studyflow.html?desktop' : './studyflow.html?embedded'" title="StudyFlow 其他学习模块" :style="{ visibility: initializing || isNativePage || !!dataError ? 'hidden' : 'visible', position: isNativePage ? 'absolute' : 'relative' }" @load="loadDesktopData"></iframe>
        <div v-if="initializing && !dataError" class="loading-state">正在加载 StudyFlow 学习记录…</div>
        <div v-if="dataError" class="database-warning" role="alert">
          <h3>学习数据暂时未写入磁盘</h3>
          <p>{{ dataError }}</p>
          <p v-if="state">当前会话里的学习记录仍在内存中。请先导出 JSON 备份，再尝试重新保存。</p>
          <div v-if="state" class="settings-actions">
            <button type="button" class="sf-button primary" @click="exportBackup(true)">先导出当前记录</button>
            <button type="button" class="sf-button secondary" @click="retryDatabaseSave">重新尝试保存</button>
          </div>
        </div>
      </section>
    </div>

    <TaskEditor v-if="editorOpen && state" :task="editingTask" :date="activePage === 'plan' ? state.selectedDate : localDay()" :mode="state.mode" :error="editorError" @close="editorOpen = false" @save="saveTask" />
    <NoteEditor v-if="noteEditorOpen && state" :note="editingNote" :error="noteError" @close="noteEditorOpen = false" @save="saveNote" />
    <input ref="backupFileInput" type="file" accept=".json,application/json" style="display:none" @change="onBackupFile">

    <div v-if="deleteCandidate" class="modal-overlay" @click.self="deleteCandidate = null">
      <section class="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-task-title">
        <h2 id="delete-task-title">删除这项学习任务？</h2>
        <p>「{{ deleteCandidate.title }}」将从计划中移除。已记录的专注时长仍然保留。</p>
        <div class="dialog-actions">
          <button type="button" class="sf-button secondary" @click="deleteCandidate = null">取消</button>
          <button type="button" class="sf-button danger" @click="deleteTask">确定删除</button>
        </div>
      </section>
    </div>
    <div v-if="noteDeleteCandidate" class="modal-overlay" @click.self="noteDeleteCandidate = null">
      <section class="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-note-title">
        <h2 id="delete-note-title">删除这条学习记录？</h2>
        <p>「{{ noteDeleteCandidate.title }}」将从错题本／笔记中移除，此操作无法撤销。</p>
        <div class="dialog-actions">
          <button type="button" class="sf-button secondary" @click="noteDeleteCandidate = null">取消</button>
          <button type="button" class="sf-button danger" @click="deleteNote">确认删除</button>
        </div>
      </section>
    </div>
    <div v-if="confirmDiscard" class="modal-overlay" @click.self="confirmDiscard = false">
      <section class="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="discard-focus-title">
        <h2 id="discard-focus-title">舍弃这次专注计时？</h2>
        <p>本次还没有写入正式学习记录的时间将被丢弃，此操作无法撤销。</p>
        <div class="dialog-actions">
          <button type="button" class="sf-button secondary" @click="confirmDiscard = false">继续保留</button>
          <button type="button" class="sf-button danger" @click="discardFocusConfirmed">确认舍弃</button>
        </div>
      </section>
    </div>

    <Transition name="toast">
      <div v-if="toastText" class="native-toast" role="status">{{ toastText }}</div>
    </Transition>
  </main>
</template>
