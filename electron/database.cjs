'use strict';
const fs=require('node:fs');
const {validateGrowthSnapshot,cleanAttachments,taskGrowthDetails}=require('./growth-contract.cjs');
const { DatabaseSync } = require('node:sqlite');
const {contentOf}=require('./sync-merge.cjs');

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const string = (value, max = 8000) => String(value ?? '').slice(0, max);
const number = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const identifier = value => {
  const id = Number(value);
  if (!Number.isFinite(id) || id <= 0) throw new Error('无效的记录标识符');
  return String(id);
};

function normalizeSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(snapshot.tasks) ||
      !Array.isArray(snapshot.notes) || !Array.isArray(snapshot.sessions) ||
      !Array.isArray(snapshot.checkins)) throw new Error('不完整的学习数据');
  validateGrowthSnapshot(snapshot);
  if (JSON.stringify(snapshot).length > 8_000_000) throw new Error('学习数据文件过大');
  if (snapshot.tasks.length > 20000 || snapshot.notes.length > 20000 ||
      snapshot.sessions.length > 100000 || snapshot.checkins.length > 10000) throw new Error('学习数据条数超限');

  const tasks = snapshot.tasks.map((t, position) => ({
    id: identifier(t.id), position, title: string(t.title, 120), subject: string(t.subject, 32),
    minutes: Math.max(0, Math.round(number(t.minutes))), done: t.done ? 1 : 0,
    actual: Math.max(0, Math.round(number(t.actual))), priority: string(t.priority, 16),
    start: string(t.start, 5), end: string(t.end, 5), due: string(t.due, 10),
    learning:JSON.stringify({
      ...taskGrowthDetails(t),
      ...(['learning','work','life'].includes(t.category)?{category:t.category}:{}),
      ...(t.autoCompletedByFocus===true?{autoCompletedByFocus:true}:{}),
      ...(['pending','paused','skipped','done'].includes(t.status)?{status:t.status}:{}),
      ...(Array.isArray(t.scheduleBlocks)?{scheduleBlocks:t.scheduleBlocks.slice(0,30).map(b=>({id:string(b.id,80),date:string(b.date,10),start:string(b.start,5),end:string(b.end,5)}))}:{}),
      ...(Number.isSafeInteger(t.reviewNoteId)&&t.reviewNoteId>0?{reviewNoteId:t.reviewNoteId}:{}),
      ...(Array.isArray(t.dependsOn)?{dependsOn:[...new Set(t.dependsOn.filter(id=>Number.isSafeInteger(id)&&id>0))].slice(0,30)}:{}),...(typeof t.deadline==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(t.deadline)?{deadline:t.deadline}:{}),...(Number.isInteger(t.remainingMinutes)&&t.remainingMinutes>=0&&t.remainingMinutes<=600?{remainingMinutes:t.remainingMinutes}:{}),...(typeof t.completionCriteria==='string'?{completionCriteria:string(t.completionCriteria,500)}:{}),
      ...(t.locked===true?{locked:true}:{}),
      ...(typeof t.description==='string'&&t.description.trim()?{description:string(t.description,4000)}:{}),
      ...(Array.isArray(t.checklist)&&t.checklist.length?{checklist:t.checklist.slice(0,20).filter(s=>s&&typeof s.title==='string'&&s.title.trim()).map((s,i)=>({id:typeof s.id==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(s.id)?s.id:`step-${i}`,title:string(s.title,120),done:s.done===true}))}:{}),
    }),
  }));
  const notes = snapshot.notes.map((n, position) => ({
    id: identifier(n.id), position, type: string(n.type, 16), subject: string(n.subject, 32),
    title: string(n.title, 120), content: string(n.content, 50000), reason: string(n.reason, 10000),
    tags: string(n.tags, 500), reviewed: n.reviewed ? 1 : 0, updated: string(n.updated, 10),
    nextReview: DATE.test(n.nextReview) ? n.nextReview : '',
    reviewCount: Math.max(0,Math.min(10000,Math.floor(number(n.reviewCount)))),
    learning:JSON.stringify({...(n.attachments!==undefined?{attachments:cleanAttachments(n.attachments)}:{}),...(typeof n.textbook==='string'?{textbook:string(n.textbook,100)}:{}),...(typeof n.chapter==='string'?{chapter:string(n.chapter,100)}:{}),...(typeof n.knowledgePoint==='string'?{knowledgePoint:string(n.knowledgePoint,120)}:{}),
      ...(['again','hard','ok','easy'].includes(n.reviewLevel)?{reviewLevel:n.reviewLevel}:{}),
      ...(Number.isInteger(n.intervalDays)&&n.intervalDays>0?{intervalDays:Math.min(365,n.intervalDays)}:{}),...(Number.isFinite(n.easeFactor)?{easeFactor:Math.max(1.3,Math.min(3,n.easeFactor))}:{}),
      ...(Array.isArray(n.reviewHistory)?{reviewHistory:n.reviewHistory.slice(-120).filter(r=>DATE.test(r?.date)&&['again','hard','ok','easy'].includes(r?.level)).map(r=>({date:r.date,level:r.level}))}:{}),
    }),
  }));
  const sessions = snapshot.sessions.map((s, position) => {
    const minutes=Math.max(0,Math.round(number(s.minutes)));
    const progress=Number(s.taskProgressMinutes);
    return {
      id: identifier(s.id), position,
      taskId: s.taskId == null ? null : identifier(s.taskId), subject: string(s.subject, 32),
      date: string(s.date, 10), minutes,
      taskProgressMinutes:Number.isInteger(progress)&&progress>=0?Math.min(minutes,progress):null,
    };
  });
  const checkins = [...new Set(snapshot.checkins.filter(d => typeof d === 'string' && DATE.test(d)))];
  const { tasks: _tasks, notes: _notes, sessions: _sessions, checkins: _checkins, ...ui } = snapshot;
  return { tasks, notes, sessions, checkins, ui };
}

function openStudyDatabase(file) {
  const db = new DatabaseSync(file, { timeout: 5000 });
  const schemaVersion=db.prepare('PRAGMA user_version').get().user_version;
  if(schemaVersion>4){db.close();throw new Error('数据库来自较新版本，请升级 StudyFlow，防止覆盖数据');}
  if(schemaVersion>0&&schemaVersion<4&&file!==':memory:'&&fs.existsSync(file)){
    // Include WAL content in an independent SQLite copy before any DDL.
    try{db.prepare('VACUUM INTO ?').run(`${file}.pre-v4-${Date.now()}.sqlite`);}
    catch(error){db.close();throw new Error(`迁移前备份失败：${error.message}`);}
  }
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY, position INTEGER NOT NULL, title TEXT NOT NULL, subject TEXT NOT NULL,
      minutes INTEGER NOT NULL, done INTEGER NOT NULL, actual INTEGER NOT NULL,
      priority TEXT, start TEXT, end TEXT, due TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS tasks_due_idx ON tasks(due);
    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY, position INTEGER NOT NULL, type TEXT NOT NULL, subject TEXT NOT NULL,
      title TEXT NOT NULL, content TEXT NOT NULL, reason TEXT, tags TEXT,
      reviewed INTEGER NOT NULL, updated TEXT,
      next_review TEXT NOT NULL DEFAULT '', review_count INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY, position INTEGER NOT NULL, task_id TEXT, subject TEXT NOT NULL,
      date TEXT NOT NULL, minutes INTEGER NOT NULL, task_progress_minutes INTEGER
    );
    CREATE INDEX IF NOT EXISTS sessions_date_idx ON sessions(date);
    CREATE TABLE IF NOT EXISTS checkins (date TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS ui_state (
      id INTEGER PRIMARY KEY CHECK(id = 1), json TEXT NOT NULL, saved_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS agent_checkpoints (
      thread_id TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at TEXT NOT NULL
    );
  `);

  if(schemaVersion<3){
    db.exec('BEGIN IMMEDIATE');
    try{
      const columns=new Set(db.prepare('PRAGMA table_info(notes)').all().map(col=>col.name));
      if(!columns.has('next_review'))db.exec("ALTER TABLE notes ADD COLUMN next_review TEXT NOT NULL DEFAULT ''");
      if(!columns.has('review_count'))db.exec('ALTER TABLE notes ADD COLUMN review_count INTEGER NOT NULL DEFAULT 0');
      if(!columns.has('learning_json'))db.exec("ALTER TABLE notes ADD COLUMN learning_json TEXT NOT NULL DEFAULT '{}'");
      if(!db.prepare('PRAGMA table_info(tasks)').all().some(c=>c.name==='learning_json'))db.exec("ALTER TABLE tasks ADD COLUMN learning_json TEXT NOT NULL DEFAULT '{}'");
      db.exec("CREATE TABLE IF NOT EXISTS sync_state (id INTEGER PRIMARY KEY CHECK(id=1), json TEXT NOT NULL)");
      db.exec('PRAGMA user_version = 3');
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');db.close();throw error;}
  }

  if(schemaVersion<4){
    db.exec('BEGIN IMMEDIATE');
    try{
      const columns=new Set(db.prepare('PRAGMA table_info(sessions)').all().map(col=>col.name));
      if(!columns.has('task_progress_minutes'))db.exec('ALTER TABLE sessions ADD COLUMN task_progress_minutes INTEGER');
      db.exec('PRAGMA user_version = 4');
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');db.close();throw error;}
  }

  const insertTask = db.prepare('INSERT INTO tasks (id,position,title,subject,minutes,done,actual,priority,start,end,due,learning_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const insertNote = db.prepare('INSERT INTO notes (id,position,type,subject,title,content,reason,tags,reviewed,updated,next_review,review_count,learning_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const insertSession = db.prepare('INSERT INTO sessions (id,position,task_id,subject,date,minutes,task_progress_minutes) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const insertCheckin = db.prepare('INSERT INTO checkins(date) VALUES (?)');
  const updateUi = db.prepare('INSERT OR REPLACE INTO ui_state(id,json,saved_at) VALUES (1,?,?)');
  let lastCollections = null;
  let lastUi = null;
  let lastCloud = null;
  function readSyncState(){
    const row=db.prepare('SELECT json FROM sync_state WHERE id=1').get();
    return row?JSON.parse(row.json):{revision:0,dirty:true,base:null,attempts:0,nextRetry:0,lastSuccess:null,conflicts:[]};
  }
  function patchSyncState(patch){
    const next={...readSyncState(),...patch};
    db.prepare('INSERT OR REPLACE INTO sync_state(id,json) VALUES (1,?)').run(JSON.stringify(next));
    return next;
  }
  const checkpointThread=id=>{
    const value=String(id||'');
    if(!/^[a-zA-Z0-9_-]{1,100}$/.test(value)||['__proto__','constructor','prototype'].includes(value))throw new Error('智能体检查点标识无效');
    return value;
  };
  function getAgentCheckpoint(threadId){
    const row=db.prepare('SELECT json FROM agent_checkpoints WHERE thread_id=?').get(checkpointThread(threadId));
    return row?JSON.parse(row.json):null;
  }
  function putAgentCheckpoint(threadId,record){
    const id=checkpointThread(threadId),json=JSON.stringify(record);
    if(!record||typeof record.updatedAt!=='string'||!Array.isArray(record.tuples)||json.length>1_000_000)throw new Error('智能体检查点内容无效或超出限制');
    db.prepare('INSERT OR REPLACE INTO agent_checkpoints(thread_id,json,updated_at) VALUES(?,?,?)').run(id,json,record.updatedAt);
    return {ok:true};
  }
  function listAgentCheckpoints(){
    return db.prepare('SELECT thread_id,json FROM agent_checkpoints ORDER BY updated_at DESC').all().map(row=>({threadId:row.thread_id,...JSON.parse(row.json)}));
  }
  function deleteAgentCheckpoint(threadId){db.prepare('DELETE FROM agent_checkpoints WHERE thread_id=?').run(checkpointThread(threadId));return {ok:true};}

  function saveState(snapshot, syncResult=null) {
    const safe = normalizeSnapshot(snapshot);
    const collectionSignature = JSON.stringify([safe.tasks, safe.notes, safe.sessions, safe.checkins]);
    const uiJSON = JSON.stringify(safe.ui);
    const recordsChanged = collectionSignature !== lastCollections;
    if (!syncResult && !recordsChanged && uiJSON === lastUi) return { ok: true, tasks: safe.tasks.length, sessions: safe.sessions.length };
    db.exec('BEGIN IMMEDIATE');
    try {
      if (recordsChanged) {
        db.exec('DELETE FROM tasks; DELETE FROM notes; DELETE FROM sessions; DELETE FROM checkins;');
        for (const t of safe.tasks) insertTask.run(t.id,t.position,t.title,t.subject,t.minutes,t.done,t.actual,t.priority,t.start,t.end,t.due,t.learning);
        for (const n of safe.notes) insertNote.run(n.id,n.position,n.type,n.subject,n.title,n.content,n.reason,n.tags,n.reviewed,n.updated,n.nextReview,n.reviewCount,n.learning);
        for (const s of safe.sessions) insertSession.run(s.id,s.position,s.taskId,s.subject,s.date,s.minutes,s.taskProgressMinutes);
        for (const day of safe.checkins) insertCheckin.run(day);
      }
      updateUi.run(uiJSON, new Date().toISOString());
      const signature=JSON.stringify(contentOf(snapshot));
      const metadata=readSyncState();
      const contentChanged=signature!==lastCloud;
      patchSyncState({revision:metadata.revision+(contentChanged?1:0),dirty:contentChanged?true:metadata.dirty,
        ...(syncResult?{base:syncResult.base,dirty:syncResult.pending,attempts:0,nextRetry:0,lastSuccess:syncResult.at,conflicts:[],blocked:false,error:''}:{}),
        ...(!syncResult&&contentChanged?{nextRetry:0}:{}),
      });
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    lastCollections = collectionSignature;
    lastUi = uiJSON;
    lastCloud=JSON.stringify(contentOf(snapshot));
    return { ok: true, tasks: safe.tasks.length, sessions: safe.sessions.length };
  }

  function loadState() {
    const row = db.prepare('SELECT json FROM ui_state WHERE id=1').get();
    if (!row) return null; // The renderer can migrate existing v0.2 localStorage data.
    const ui = JSON.parse(row.json);
    const tasks = db.prepare('SELECT * FROM tasks ORDER BY position').all().map(t => ({
      id:Number(t.id),title:t.title,subject:t.subject,minutes:t.minutes,done:!!t.done,
      actual:t.actual,priority:t.priority,start:t.start,end:t.end,due:t.due,...JSON.parse(t.learning_json||'{}'),
    }));
    const notes = db.prepare('SELECT * FROM notes ORDER BY position').all().map(n => ({
      id:Number(n.id),type:n.type,subject:n.subject,title:n.title,content:n.content,
      reason:n.reason,tags:n.tags,reviewed:!!n.reviewed,updated:n.updated,nextReview:n.next_review,reviewCount:n.review_count,...JSON.parse(n.learning_json||'{}'),
    }));
    const sessions = db.prepare('SELECT * FROM sessions ORDER BY position').all().map(s => ({
      id:Number(s.id),taskId:s.task_id==null?null:Number(s.task_id),subject:s.subject,date:s.date,minutes:s.minutes,
      ...(s.task_progress_minutes==null?{}:{taskProgressMinutes:s.task_progress_minutes}),
    }));
    const checkins = db.prepare('SELECT date FROM checkins ORDER BY date').all().map(x=>x.date);
    return { ...ui, tasks, notes, sessions, checkins };
  }

  const initial=loadState();lastCloud=initial?JSON.stringify(contentOf(initial)):null;
  return { saveState, loadState, readSyncState, patchSyncState,
    getAgentCheckpoint,putAgentCheckpoint,listAgentCheckpoints,deleteAgentCheckpoint,
    saveSyncResult:(snapshot,base,pending,at)=>saveState(snapshot,{base,pending,at}),close:()=>db.close() };
}

module.exports = { openStudyDatabase, normalizeSnapshot };
