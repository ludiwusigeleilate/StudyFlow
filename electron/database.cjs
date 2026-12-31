'use strict';
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const DATE = /^\d{4}-\d{2}-\d{2}$/;
// 与新版一致使用 schema v4，便于新旧版本交替打开同一份数据。
const SCHEMA_VERSION = 4;
const TASK_FIELDS = new Set(['id', 'title', 'subject', 'minutes', 'done', 'actual', 'priority', 'start', 'end', 'due']);
const NOTE_FIELDS = new Set(['id', 'type', 'subject', 'title', 'content', 'reason', 'tags', 'reviewed', 'updated', 'nextReview', 'reviewCount']);
const string = (value, max = 8000) => String(value ?? '').slice(0, max);
const number = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const identifier = value => {
  const id = Number(value);
  if (!Number.isFinite(id) || id <= 0) throw new Error('无效的记录标识符');
  return String(id);
};

// 保留主分支不认识的扩展字段（排期、分类、依赖、状态等），写回 learning_json，
// 避免降级使用期间丢失新版数据。
function extraFields(record, fields) {
  const extra = {};
  if (!record || typeof record !== 'object') return extra;
  for (const key of Object.keys(record)) {
    if (!fields.has(key) && record[key] !== undefined) extra[key] = record[key];
  }
  return extra;
}

function parseExtra(json, fields) {
  try {
    const value = JSON.parse(json || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    for (const key of Object.keys(value)) if (fields.has(key)) delete value[key];
    return value;
  } catch {
    return {};
  }
}

function normalizeSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(snapshot.tasks) ||
      !Array.isArray(snapshot.notes) || !Array.isArray(snapshot.sessions) ||
      !Array.isArray(snapshot.checkins)) throw new Error('不完整的学习数据');
  if (JSON.stringify(snapshot).length > 8_000_000) throw new Error('学习数据文件过大');
  if (snapshot.tasks.length > 20000 || snapshot.notes.length > 20000 ||
      snapshot.sessions.length > 100000 || snapshot.checkins.length > 10000) throw new Error('学习数据条数超限');

  const tasks = snapshot.tasks.map((t, position) => ({
    id: identifier(t.id), position, title: string(t.title, 120), subject: string(t.subject, 32),
    minutes: Math.max(0, Math.round(number(t.minutes))), done: t.done ? 1 : 0,
    actual: Math.max(0, Math.round(number(t.actual))), priority: string(t.priority, 16),
    start: string(t.start, 5), end: string(t.end, 5), due: string(t.due, 10),
    learning: JSON.stringify(extraFields(t, TASK_FIELDS)),
  }));
  const notes = snapshot.notes.map((n, position) => ({
    id: identifier(n.id), position, type: string(n.type, 16), subject: string(n.subject, 32),
    title: string(n.title, 120), content: string(n.content, 50000), reason: string(n.reason, 10000),
    tags: string(n.tags, 500), reviewed: n.reviewed ? 1 : 0, updated: string(n.updated, 10),
    nextReview: DATE.test(n.nextReview) ? n.nextReview : '',
    reviewCount: Math.max(0, Math.min(10000, Math.floor(number(n.reviewCount)))),
    learning: JSON.stringify(extraFields(n, NOTE_FIELDS)),
  }));
  const sessions = snapshot.sessions.map((s, position) => {
    const minutes = Math.max(0, Math.round(number(s.minutes)));
    const progress = Number(s.taskProgressMinutes);
    return {
      id: identifier(s.id), position,
      taskId: s.taskId == null ? null : identifier(s.taskId), subject: string(s.subject, 32),
      date: string(s.date, 10), minutes,
      taskProgressMinutes: Number.isInteger(progress) && progress >= 0 ? Math.min(minutes, progress) : null,
    };
  });
  const checkins = [...new Set(snapshot.checkins.filter(d => typeof d === 'string' && DATE.test(d)))];
  const { tasks: _tasks, notes: _notes, sessions: _sessions, checkins: _checkins, ...ui } = snapshot;
  return { tasks, notes, sessions, checkins, ui };
}

function openStudyDatabase(file) {
  const db = new DatabaseSync(file, { timeout: 5000 });
  const schemaVersion = db.prepare('PRAGMA user_version').get().user_version;
  if (schemaVersion > SCHEMA_VERSION) {
    db.close();
    throw new Error('数据库来自较新版本，请升级 StudyFlow，防止覆盖数据');
  }
  const hasTables = db.prepare(
    "SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
  ).get().count > 0;
  // 升级旧库前先用 VACUUM INTO 生成包含 WAL 内容的独立副本；备份失败则拒绝迁移。
  if (schemaVersion < SCHEMA_VERSION && hasTables && file !== ':memory:' && fs.existsSync(file)) {
    try {
      db.prepare('VACUUM INTO ?').run(`${file}.pre-v${SCHEMA_VERSION}-${Date.now()}.sqlite`);
    } catch (error) {
      db.close();
      throw new Error(`迁移前备份失败：${error.message}`);
    }
  }
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY, position INTEGER NOT NULL, title TEXT NOT NULL, subject TEXT NOT NULL,
      minutes INTEGER NOT NULL, done INTEGER NOT NULL, actual INTEGER NOT NULL,
      priority TEXT, start TEXT, end TEXT, due TEXT NOT NULL,
      learning_json TEXT NOT NULL DEFAULT '{}'
    );
    CREATE INDEX IF NOT EXISTS tasks_due_idx ON tasks(due);
    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY, position INTEGER NOT NULL, type TEXT NOT NULL, subject TEXT NOT NULL,
      title TEXT NOT NULL, content TEXT NOT NULL, reason TEXT, tags TEXT,
      reviewed INTEGER NOT NULL, updated TEXT,
      next_review TEXT NOT NULL DEFAULT '', review_count INTEGER NOT NULL DEFAULT 0,
      learning_json TEXT NOT NULL DEFAULT '{}'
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
    CREATE TABLE IF NOT EXISTS sync_state (
      id INTEGER PRIMARY KEY CHECK(id = 1), json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS agent_checkpoints (
      thread_id TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at TEXT NOT NULL
    );
  `);

  if (schemaVersion < 3) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const noteColumns = new Set(db.prepare('PRAGMA table_info(notes)').all().map(col => col.name));
      if (!noteColumns.has('next_review')) db.exec("ALTER TABLE notes ADD COLUMN next_review TEXT NOT NULL DEFAULT ''");
      if (!noteColumns.has('review_count')) db.exec('ALTER TABLE notes ADD COLUMN review_count INTEGER NOT NULL DEFAULT 0');
      if (!noteColumns.has('learning_json')) db.exec("ALTER TABLE notes ADD COLUMN learning_json TEXT NOT NULL DEFAULT '{}'");
      if (!db.prepare('PRAGMA table_info(tasks)').all().some(col => col.name === 'learning_json')) {
        db.exec("ALTER TABLE tasks ADD COLUMN learning_json TEXT NOT NULL DEFAULT '{}'");
      }
      db.exec('PRAGMA user_version = 3');
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      db.close();
      throw error;
    }
  }
  if (schemaVersion < 4) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const sessionColumns = new Set(db.prepare('PRAGMA table_info(sessions)').all().map(col => col.name));
      if (!sessionColumns.has('task_progress_minutes')) {
        db.exec('ALTER TABLE sessions ADD COLUMN task_progress_minutes INTEGER');
      }
      db.exec('PRAGMA user_version = 4');
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      db.close();
      throw error;
    }
  }

  const insertTask = db.prepare('INSERT INTO tasks (id,position,title,subject,minutes,done,actual,priority,start,end,due,learning_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
  const insertNote = db.prepare('INSERT INTO notes (id,position,type,subject,title,content,reason,tags,reviewed,updated,next_review,review_count,learning_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const insertSession = db.prepare('INSERT INTO sessions (id,position,task_id,subject,date,minutes,task_progress_minutes) VALUES (?,?,?,?,?,?,?)');
  const insertCheckin = db.prepare('INSERT INTO checkins(date) VALUES (?)');
  const updateUi = db.prepare('INSERT OR REPLACE INTO ui_state(id,json,saved_at) VALUES (1,?,?)');
  const readSyncState = db.prepare('SELECT json FROM sync_state WHERE id=1');
  const writeSyncState = db.prepare('INSERT OR REPLACE INTO sync_state(id,json) VALUES (1,?)');
  let lastCollections = null;
  let lastUi = null;
  // 打开库时记住现有集合的规范化签名：如果新版界面回写的内容没有变化，
  // 就不重写 v4 数据行，也不误增共享同步版本号。
  {
    const row = db.prepare('SELECT json FROM ui_state WHERE id=1').get();
    if (row) {
      try {
        const safe = normalizeSnapshot(loadState());
        lastCollections = JSON.stringify([safe.tasks, safe.notes, safe.sessions, safe.checkins]);
        lastUi = JSON.stringify(safe.ui);
      } catch {
        // 旧数据异常时保留首次保存重新规范化的机会。
      }
    }
  }

  // 新版把同步基线放在 sync_state 表中；没有主分支的基线文件时回退读取它。
  function readSyncBase() {
    try {
      const row = readSyncState.get();
      if (!row || row.json.length > 8_000_000) return null;
      const base = JSON.parse(row.json)?.base;
      if (!base || typeof base.updatedAt !== 'string' || !base.snapshot ||
          !['tasks', 'notes', 'sessions', 'checkins'].every(key => Array.isArray(base.snapshot[key]))) return null;
      return { updatedAt: base.updatedAt, snapshot: base.snapshot };
    } catch {
      return null;
    }
  }

  function writeSyncBase(data) {
    if (!data || typeof data.updatedAt !== 'string' || !data.snapshot ||
        !['tasks', 'notes', 'sessions', 'checkins'].every(key => Array.isArray(data.snapshot[key]))) {
      throw new Error('同步基线无效');
    }
    let meta = { revision: 0, dirty: true, base: null, attempts: 0, nextRetry: 0, lastSuccess: null, conflicts: [] };
    try {
      const row = readSyncState.get();
      if (row) meta = { ...meta, ...(JSON.parse(row.json) || {}) };
    } catch {
      // 旧同步元数据损坏时使用安全的默认结构重建。
    }
    meta = { ...meta, base: { updatedAt: data.updatedAt, snapshot: data.snapshot }, dirty: false,
      attempts: 0, nextRetry: 0, lastSuccess: Date.now(), conflicts: [], blocked: false, error: '' };
    const json = JSON.stringify(meta);
    if (json.length > 8_000_000) throw new Error('同步状态超出大小限制');
    writeSyncState.run(json);
    return { ok: true };
  }

  function forgetSyncBase() {
    try {
      const row = readSyncState.get();
      if (!row) return;
      const meta = JSON.parse(row.json) || {};
      writeSyncState.run(JSON.stringify({ ...meta, base: null, dirty: true, conflicts: [], blocked: false, error: '' }));
    } catch {
      // 同步元数据损坏时无需额外清理，读取基线本来就会返回空。
    }
  }

  function saveState(snapshot) {
    const safe = normalizeSnapshot(snapshot);
    const collectionSignature = JSON.stringify([safe.tasks, safe.notes, safe.sessions, safe.checkins]);
    const uiJSON = JSON.stringify(safe.ui);
    const recordsChanged = collectionSignature !== lastCollections;
    if (!recordsChanged && uiJSON === lastUi) return { ok: true, tasks: safe.tasks.length, sessions: safe.sessions.length };
    db.exec('BEGIN IMMEDIATE');
    try {
      if (recordsChanged) {
        db.exec('DELETE FROM tasks; DELETE FROM notes; DELETE FROM sessions; DELETE FROM checkins;');
        for (const t of safe.tasks) insertTask.run(t.id, t.position, t.title, t.subject, t.minutes, t.done, t.actual, t.priority, t.start, t.end, t.due, t.learning);
        for (const n of safe.notes) insertNote.run(n.id, n.position, n.type, n.subject, n.title, n.content, n.reason, n.tags, n.reviewed, n.updated, n.nextReview, n.reviewCount, n.learning);
        for (const s of safe.sessions) insertSession.run(s.id, s.position, s.taskId, s.subject, s.date, s.minutes, s.taskProgressMinutes);
        for (const day of safe.checkins) insertCheckin.run(day);
        // 主分支修改了记录时把新版的同步状态标记为待上传，之后切回新版不会漏同步。
        const row = readSyncState.get();
        if (row) {
          try {
            const meta = JSON.parse(row.json) || {};
            meta.revision = (Number.isFinite(Number(meta.revision)) ? Number(meta.revision) : 0) + 1;
            meta.dirty = true;
            meta.nextRetry = 0;
            writeSyncState.run(JSON.stringify(meta));
          } catch {
            // 同步元数据损坏时不阻断学习记录保存。
          }
        }
      }
      updateUi.run(uiJSON, new Date().toISOString());
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    lastCollections = collectionSignature;
    lastUi = uiJSON;
    return { ok: true, tasks: safe.tasks.length, sessions: safe.sessions.length };
  }

  function loadState() {
    const row = db.prepare('SELECT json FROM ui_state WHERE id=1').get();
    if (!row) return null; // The renderer can migrate existing v0.2 localStorage data.
    const ui = JSON.parse(row.json);
    const tasks = db.prepare('SELECT * FROM tasks ORDER BY position').all().map(t => ({
      id: Number(t.id), title: t.title, subject: t.subject, minutes: t.minutes, done: !!t.done,
      actual: t.actual, priority: t.priority, start: t.start, end: t.end, due: t.due,
      ...parseExtra(t.learning_json, TASK_FIELDS),
    }));
    const notes = db.prepare('SELECT * FROM notes ORDER BY position').all().map(n => ({
      id: Number(n.id), type: n.type, subject: n.subject, title: n.title, content: n.content,
      reason: n.reason, tags: n.tags, reviewed: !!n.reviewed, updated: n.updated, nextReview: n.next_review, reviewCount: n.review_count,
      ...parseExtra(n.learning_json, NOTE_FIELDS),
    }));
    const sessions = db.prepare('SELECT * FROM sessions ORDER BY position').all().map(s => ({
      id: Number(s.id), taskId: s.task_id == null ? null : Number(s.task_id), subject: s.subject, date: s.date, minutes: s.minutes,
      ...(s.task_progress_minutes == null ? {} : { taskProgressMinutes: s.task_progress_minutes }),
    }));
    const checkins = db.prepare('SELECT date FROM checkins ORDER BY date').all().map(x => x.date);
    return { ...ui, tasks, notes, sessions, checkins };
  }

  return { saveState, loadState, readSyncBase, writeSyncBase, forgetSyncBase, close: () => db.close() };
}

module.exports = { openStudyDatabase, normalizeSnapshot };
