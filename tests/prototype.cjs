const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'studyflow.html'), 'utf8');
const match = html.match(/<script>([\s\S]*?)<\/script>/);
assert(match, 'inline script present');
new vm.Script(match[1]);

const elements = new Map();
const listeners = {};
const storage = new Map();
const hostMessages=[];
const hostListeners={};
const parentWindow={postMessage(message){hostMessages.push(message);}};
const mockWindow={parent:parentWindow,addEventListener(type,callback){hostListeners[type]=callback;}};
function element(id) {
  if (!elements.has(id)) elements.set(id, {
    innerHTML: '', textContent: '', value: '',
    classList: { toggle: () => {} },
  });
  return elements.get(id);
}
const document = {
  getElementById: element,
  addEventListener(type, callback) { listeners[type] = callback; },
  body: { classList: { add: () => {} } },
};
const localStorage = {
  getItem(key) { return storage.get(key) || null; },
  setItem(key, value) { storage.set(key, value); },
};
class FakeFormData {
  constructor(form) { this.values = form.values; }
  get(name) { return this.values[name] ?? null; }
}
const ctx = vm.createContext({
  document, localStorage, window:mockWindow, FormData: FakeFormData, Date, Math, JSON, String, Number,
  Array, Object, console, confirm: () => true,
  setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {},
});
vm.runInContext(match[1], ctx);

assert(element('view').innerHTML.includes('今日总览'), 'dashboard visible');
assert.strictEqual(vm.runInContext('state.tasks.length',ctx),0,'new public accounts start with no sample tasks');
vm.runInContext('state={...state,tasks:JSON.parse(JSON.stringify(seedTasks)),notes:JSON.parse(JSON.stringify(seedNotes)),sessions:JSON.parse(JSON.stringify(seedSessions))};render();',ctx);
assert.strictEqual(vm.runInContext('counts().done', ctx), 3, 'seed completed task count');

function click(action, extra = {}) {
  const button = { dataset: { action, ...extra }, innerHTML: '' };
  listeners.click({ target: { closest: () => button } });
}
function submit(id, values) {
  listeners.submit({ preventDefault() {}, target: { id, values } });
}

click('theme');
assert.strictEqual(vm.runInContext('state.theme', ctx), 'dark', 'dark theme toggles');
click('nav', { page: 'plan' });
assert(element('view').innerHTML.includes('学习计划'), 'plan page loads');
click('mode', { mode: 'fixed' });
assert(element('view').innerHTML.includes('固定时间安排'), 'fixed mode loads');
click('toggle', { id: '4' });
assert.strictEqual(vm.runInContext('state.tasks.find(t=>t.id===4).done', ctx), true, 'completion updates');
click('add');
assert(element('modal-root').innerHTML.includes('新建学习任务'), 'task dialog opens');

const day = vm.runInContext('todayIso', ctx);
submit('task-form', {
  title: '冲突时段', subject: '数学', minutes: 30, due: day,
  priority: '中', start: '08:30', end: '09:00',
});
assert(element('form-error').textContent.includes('冲突'), 'conflict is blocked');
submit('task-form', {
  title: '晚间复盘', subject: '数学', minutes: 45, due: day,
  priority: '中', start: '20:00', end: '20:45',
});
assert.strictEqual(vm.runInContext('state.tasks.length', ctx), 7, 'new fixed task persisted');
assert(element('view').innerHTML.includes('晚间复盘'), 'new task appears in fixed timeline');
click('mode', { mode: 'flex' });
assert(element('view').innerHTML.includes('晚间复盘'), 'task survives mode change');
assert(storage.has('studyflow-demo-v2'), 'demo state saved');

click('nav', { page: 'notes' });
assert(element('view').innerHTML.includes('错题与笔记'), 'notes page loads');
click('note-type', { type: 'mistake' });
assert(element('view').innerHTML.includes('定积分换元'), 'mistake filter works');
click('new-note');
assert(element('modal-root').innerHTML.includes('note-form'), 'note editor opens');
submit('note-form', {
  id: '', type: 'note', subject: '408', title: '散列表复习',
  content: '复习哈希冲突解决策略', reason: '', tags: '数据结构,哈希', reviewed: 'on',
});
assert.strictEqual(vm.runInContext('state.notes.length', ctx), 4, 'new note is saved');

click('nav', { page: 'calendar' });
assert(element('view').innerHTML.includes('学习日历'), 'calendar loads');
click('checkin');
assert.strictEqual(vm.runInContext('state.checkins.length', ctx), 1, 'checkin persisted');

click('nav', { page: 'stats' });
assert(element('view').innerHTML.includes('学习时长趋势'), 'stats loads');
click('stats-range', { range: 'month' });
assert.strictEqual(vm.runInContext('state.statsRange', ctx), 'month', 'stats range changes');

click('nav', { page: 'ai' });
click('generate-advice');
assert(vm.runInContext('state.advice.length', ctx) > 10, 'rule-based advice generates');
const oldTomorrow=vm.runInContext('offsetDay(1)', ctx);
click('apply-advice');
assert(vm.runInContext('state.tasks.some(t=>t.due===offsetDay(1))', ctx), 'accepted advice shifts a task');

click('nav', { page: 'focus' });
assert(element('view').innerHTML.includes('专注计时'), 'focus page loads');
vm.runInContext('inlineFocus.seconds=65;inlineFocus.running=true;inlineFocus.startedAt=Date.now()-61000', ctx);
assert(vm.runInContext('inlineElapsed()',ctx)>=126,'elapsed time includes timer throttling while hidden');
const sessionBefore=vm.runInContext('state.sessions.length', ctx);
click('inline-stop');
assert.strictEqual(vm.runInContext('state.sessions.length', ctx), sessionBefore+1, 'focus time stored as a session');

click('nav', { page: 'settings' });
assert(element('view').innerHTML.includes('设置与数据'), 'settings loads');
listeners.change({ target: {id:'setting-reminder-time',value:'09:30'} });
assert.strictEqual(vm.runInContext('state.settings.reminderTime',ctx),'09:30','reminder preference persists');
assert.strictEqual(vm.runInContext('validBackupState(state)',ctx),true,'current data is a valid backup');
assert.strictEqual(vm.runInContext("validBackupState({...state,tasks:[{...state.tasks[0],id:'<img src=x onerror=alert(1)>'}]})",ctx),false,'malformed backup IDs are rejected');
assert.strictEqual(hostMessages.length,0,'initial UI does not overwrite SQLite before hydration');
const browserCache=storage.get('studyflow-demo-v2');
const restored=JSON.parse(vm.runInContext('JSON.stringify(state)',ctx));
restored.tasks[0].title='SQLite 恢复成功';
hostListeners.message({source:parentWindow,data:{type:'studyflow:data-ready',payload:{desktop:true,state:restored}}});
assert.strictEqual(vm.runInContext('state.tasks[0].title',ctx),'SQLite 恢复成功');
assert(hostMessages.some(m=>m.type==='studyflow:hydrated'),'desktop hydration acknowledged');
assert(hostMessages.some(m=>m.type==='studyflow:state-update'),'hydrated data is persisted to desktop');
const reminder=hostMessages.find(m=>m.type==='studyflow:reminder-state');
assert.strictEqual(reminder.payload.time,'09:30');
assert(Array.isArray(reminder.payload.taskSchedule),'dated tasks bridge to desktop');
const changed={...restored,tasks:restored.tasks.map(t=>t.id===4?{...t,title:'Vue 新增联动任务'}:t),page:'plan'};
hostListeners.message({source:parentWindow,data:{type:'studyflow:replace-state',payload:{state:changed}}});
assert.strictEqual(vm.runInContext('state.tasks.find(t=>t.id===4).title',ctx),'Vue 新增联动任务','Vue changes appear inside legacy modules');
assert(hostMessages.some(m=>m.type==='studyflow:state-update'&&m.payload.state.tasks.some(t=>t.title==='Vue 新增联动任务')),'changes bridge back to SQLite');
hostListeners.message({source:parentWindow,data:{type:'studyflow:select-focus-task',payload:{taskId:4}}});
assert.strictEqual(vm.runInContext('state.page',ctx),'focus','native focus shortcut navigates to legacy timer');
assert.strictEqual(vm.runInContext('inlineFocus.taskId',ctx),4,'timer targets native selected task');
const focusDraft={taskId:4,subject:'英语',mode:'pomodoro',status:'running',activeStart:Date.now(),segments:[],interrupted:false};
hostListeners.message({source:parentWindow,data:{type:'studyflow:replace-state',payload:{state:{...changed,focusDraft}}}});
assert.equal(storage.get('studyflow-demo-v2'),browserCache,'desktop data never enters browser storage');
function hydrate(payload){
  hostListeners.message({source:parentWindow,data:{type:'studyflow:data-ready',payload}});
}
hydrate({desktop:true,workspaceKind:'account',state:null});
assert.equal(vm.runInContext('state.tasks.length',ctx),0,'empty account cannot inherit a previous workspace');
hydrate({desktop:true,workspaceKind:'guest',state:null});
assert.equal(vm.runInContext('state.tasks.length',ctx),7,'confirmed legacy guest migration');
hydrate({desktop:true,workspaceKind:'account',state:{tasks:[]}});
assert.equal(hostMessages.at(-1).type,'studyflow:load-error','incomplete data cannot trigger an empty save');

click('reminder-preview');
assert(hostMessages.some(m=>m.type==='studyflow:preview-reminder'),'native preview requested');
console.log('PASS V4: legacy modules, Vue two-way bridge, focus navigation and reminders');
