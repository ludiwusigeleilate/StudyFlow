'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {openStudyDatabase}=require('../electron/database.cjs');

const sample={
  tasks:[{id:1,title:'408 链表专题',subject:'408',minutes:60,done:false,actual:15,priority:'高',start:'10:00',end:'11:00',due:'2026-10-12'}],
  notes:[{id:101,type:'mistake',subject:'数学',title:'换元遗漏边界',content:'纠正上下限',reason:'粗心',tags:'定积分',reviewed:false,updated:'2026-10-11',nextReview:'2026-10-15',reviewCount:2}],
  sessions:[{id:501,taskId:1,subject:'408',date:'2026-10-11',minutes:15}],
  checkins:['2026-10-10','2026-10-11'],
  theme:'dark',page:'plan',mode:'flex',settings:{reminderTime:'10:00',reminderEnabled:true},
};

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studyflow-db-test-'));
const file=path.join(dir,'test.sqlite');
try {
  let db=openStudyDatabase(file);
  assert.equal(db.loadState(),null,'new database has no migrated data');
  db.saveState(sample);
  let data=db.loadState();
  assert.deepEqual(data,sample,'SQLite round-trip preserves all study records and UI settings');
  const monitor = new DatabaseSync(file);
  monitor.exec('CREATE TABLE test_deletes (count INTEGER NOT NULL); INSERT INTO test_deletes VALUES (0); CREATE TRIGGER test_task_deletes AFTER DELETE ON tasks BEGIN UPDATE test_deletes SET count=count+1; END;');
  db.saveState({...sample,page:'calendar'});
  assert.equal(monitor.prepare('SELECT count FROM test_deletes').get().count,0,'changing UI page does not delete/reinsert study records');
  db.saveState({...sample,tasks:[{...sample.tasks[0],title:'408 树结构专题'}]});
  assert.equal(monitor.prepare('SELECT count FROM test_deletes').get().count,1,'real task changes still write SQLite records');
  db.saveState(sample);
  monitor.close();
  assert.throws(()=>db.saveState({...sample,tasks:[{...sample.tasks[0],id:'invalid'}]}),/标识符/);
  assert.deepEqual(db.loadState(),sample,'invalid backup cannot destroy existing data');
  db.close();
  db=openStudyDatabase(file);
  assert.deepEqual(db.loadState(),sample,'records survive database reopen');
  db.saveState({...sample,tasks:[],checkins:[]});
  data=db.loadState();
  assert.equal(data.tasks.length,0,'removal persists');
  assert.equal(data.checkins.length,0,'check-ins can be cleared');
  db.close();

  // v0.5 旧库应原地升级到 v4，并先留下包含原有记录的独立备份
  const legacyFile=path.join(dir,'v05-legacy.sqlite');
  const legacy=new DatabaseSync(legacyFile);
  legacy.exec("CREATE TABLE notes (id TEXT PRIMARY KEY, position INTEGER NOT NULL, type TEXT NOT NULL, subject TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, reason TEXT, tags TEXT, reviewed INTEGER NOT NULL, updated TEXT); INSERT INTO notes VALUES ('99',0,'mistake','408','旧错题','完整保留','原因','链表',0,'2026-10-10'); PRAGMA user_version = 1;");
  legacy.close();
  db=openStudyDatabase(legacyFile);db.close();
  const backups=fs.readdirSync(dir).filter(name=>name.startsWith('v05-legacy.sqlite.pre-v4-'));
  assert.equal(backups.length,1,'migration leaves one pre-upgrade backup');
  const backup=new DatabaseSync(path.join(dir,backups[0]),{readOnly:true});
  assert.equal(backup.prepare('SELECT title FROM notes WHERE id=?').get('99').title,'旧错题','backup contains pre-migration records');
  backup.close();
  const checked=new DatabaseSync(legacyFile);
  assert.equal(checked.prepare('SELECT title FROM notes WHERE id=?').get('99').title,'旧错题','v0.5 note survives in-place schema migration');
  assert.equal(checked.prepare('SELECT review_count FROM notes WHERE id=?').get('99').review_count,0,'new review fields default safely');
  assert.equal(checked.prepare("SELECT COUNT(*) AS count FROM pragma_table_info('notes') WHERE name='learning_json'").get().count,1,'notes gain learning_json');
  assert.equal(checked.prepare("SELECT COUNT(*) AS count FROM pragma_table_info('tasks') WHERE name='learning_json'").get().count,1,'tasks gain learning_json');
  assert.equal(checked.prepare('PRAGMA user_version').get().user_version,4,'schema version upgraded once to v4');
  checked.close();

  // v4 扩展字段：任务/笔记的 learning_json 与专注记录的 task_progress_minutes 必须无损往返
  const richFile=path.join(dir,'v4-rich.sqlite');
  const richBase=openStudyDatabase(richFile);
  assert.equal(richBase.loadState(),null);
  const rich={
    ...sample,
    tasks:[{...sample.tasks[0],seriesId:'series-abc',seriesIndex:2,seriesRule:'daily',status:'pending',dependsOn:[7],category:'learning',description:'保留我'}],
    notes:[{...sample.notes[0],attachments:[{id:'img-1',name:'题图',width:10,height:10}],textbook:'高数'}],
    sessions:[{...sample.sessions[0],taskProgressMinutes:10}],
  };
  richBase.saveState(rich);
  assert.deepEqual(richBase.loadState(),rich,'v4 learning fields and session progress survive save and load');
  richBase.close();
  const inspect=new DatabaseSync(richFile,{readOnly:true});
  assert.match(inspect.prepare('SELECT learning_json FROM tasks WHERE id=?').get('1').learning_json,/series-abc/,'extras stored in learning_json');
  assert.equal(inspect.prepare('SELECT task_progress_minutes FROM sessions WHERE id=?').get('501').task_progress_minutes,10,'session progress stored in its column');
  assert.equal(inspect.prepare('PRAGMA user_version').get().user_version,4);
  inspect.close();
  db=openStudyDatabase(richFile);
  assert.deepEqual(db.loadState(),rich,'v4 data survives reopen without further migration');
  assert.equal(fs.readdirSync(dir).filter(name=>name.startsWith('v4-rich.sqlite.pre-v4-')).length,0,'v4 database is not migrated or backed up again');
  db.close();

  // 打开已有 v4 库后，界面回写语义相同的内容不得重写数据行，也不得误增共享同步版本号。
  const quietFile=path.join(dir,'v4-quiet.sqlite');
  let quiet=openStudyDatabase(quietFile);
  quiet.saveState(rich);
  quiet.close();
  let quietRaw=new DatabaseSync(quietFile);
  quietRaw.prepare('INSERT OR REPLACE INTO sync_state(id,json) VALUES (1,?)')
    .run(JSON.stringify({revision:1322,dirty:false,base:null}));
  const quietBefore=JSON.stringify(quietRaw.prepare('SELECT * FROM tasks ORDER BY position').all());
  quietRaw.close();
  quiet=openStudyDatabase(quietFile);
  const quietLoaded=quiet.loadState();
  quiet.saveState({...quietLoaded,page:'plan'});
  quiet.close();
  quietRaw=new DatabaseSync(quietFile,{readOnly:true});
  const quietMeta=JSON.parse(quietRaw.prepare('SELECT json FROM sync_state WHERE id=1').get().json);
  const quietAfter=JSON.stringify(quietRaw.prepare('SELECT * FROM tasks ORDER BY position').all());
  quietRaw.close();
  assert.equal(quietAfter,quietBefore,'rewriting identical content keeps task rows byte-for-byte untouched');
  assert.equal(quietMeta.revision,1322,'rewriting identical content does not bump the shared sync revision');
  assert.equal(quietMeta.dirty,false,'rewriting identical content does not mark the workspace dirty');

  // v3 旧库升级：补列、备份、读取 sync_state 基线并在本地修改后标记待同步
  const v3File=path.join(dir,'v3-cloud.sqlite');
  const baseSnapshot={...sample,theme:'light'};
  const v3=new DatabaseSync(v3File);
  v3.exec(`
    CREATE TABLE tasks (id TEXT PRIMARY KEY, position INTEGER NOT NULL, title TEXT NOT NULL, subject TEXT NOT NULL, minutes INTEGER NOT NULL, done INTEGER NOT NULL, actual INTEGER NOT NULL, priority TEXT, start TEXT, end TEXT, due TEXT NOT NULL, learning_json TEXT NOT NULL DEFAULT '{}');
    CREATE TABLE notes (id TEXT PRIMARY KEY, position INTEGER NOT NULL, type TEXT NOT NULL, subject TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, reason TEXT, tags TEXT, reviewed INTEGER NOT NULL, updated TEXT, next_review TEXT NOT NULL DEFAULT '', review_count INTEGER NOT NULL DEFAULT 0, learning_json TEXT NOT NULL DEFAULT '{}');
    CREATE TABLE sessions (id TEXT PRIMARY KEY, position INTEGER NOT NULL, task_id TEXT, subject TEXT NOT NULL, date TEXT NOT NULL, minutes INTEGER NOT NULL);
    CREATE TABLE checkins (date TEXT PRIMARY KEY);
    CREATE TABLE ui_state (id INTEGER PRIMARY KEY CHECK(id = 1), json TEXT NOT NULL, saved_at TEXT NOT NULL);
    CREATE TABLE sync_state (id INTEGER PRIMARY KEY CHECK(id = 1), json TEXT NOT NULL);
    INSERT INTO tasks VALUES ('1',0,'408 链表专题','408',60,0,15,'高','10:00','11:00','2026-10-12','{"seriesId":"series-abc"}');
    INSERT INTO sessions VALUES ('501',0,'1','408','2026-10-11',15);
    INSERT INTO ui_state VALUES (1,'{"theme":"light","page":"plan"}','2026-10-12T00:00:00.000Z');
    PRAGMA user_version = 3;
  `);
  v3.prepare('INSERT INTO sync_state(id,json) VALUES (1,?)').run(JSON.stringify({revision:1322,dirty:false,base:{updatedAt:'2026-12-29 10:53:27.934403+08',snapshot:baseSnapshot}}));
  v3.close();
  db=openStudyDatabase(v3File);
  const migrated=new DatabaseSync(v3File,{readOnly:true});
  assert.equal(migrated.prepare('PRAGMA user_version').get().user_version,4,'v3 database upgrades to v4');
  assert.equal(migrated.prepare("SELECT COUNT(*) AS count FROM pragma_table_info('sessions') WHERE name='task_progress_minutes'").get().count,1,'sessions gain task_progress_minutes');
  assert.equal(migrated.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='agent_checkpoints'").get()?.name,'agent_checkpoints','agent checkpoints table exists');
  migrated.close();
  assert.equal(fs.readdirSync(dir).filter(name=>name.startsWith('v3-cloud.sqlite.pre-v4-')).length,1,'v3 migration leaves backup');
  assert.deepEqual(db.readSyncBase(),{updatedAt:'2026-12-29 10:53:27.934403+08',snapshot:baseSnapshot},'sync base falls back to sync_state');
  db.saveState({...sample,tasks:[{...sample.tasks[0],title:'修改后的任务'}]});
  db.close();
  const synced=new DatabaseSync(v3File,{readOnly:true});
  const meta=JSON.parse(synced.prepare('SELECT json FROM sync_state WHERE id=1').get().json);
  assert.equal(meta.dirty,true,'local edits mark the shared sync state dirty');
  assert.equal(meta.revision,1323,'local edits bump shared sync revision');
  assert.equal(meta.base.updatedAt,'2026-12-29 10:53:27.934403+08','existing sync base is left intact');
  synced.close();
  db=openStudyDatabase(v3File);
  db.writeSyncBase({updatedAt:'2026-12-31 00:00:00+08',snapshot:{...baseSnapshot,tasks:[{...baseSnapshot.tasks[0],title:'修改后的任务'}]}});
  db.close();
  const acked=new DatabaseSync(v3File,{readOnly:true});
  const ackedMeta=JSON.parse(acked.prepare('SELECT json FROM sync_state WHERE id=1').get().json);
  assert.equal(ackedMeta.base.updatedAt,'2026-12-31 00:00:00+08','acknowledged baseline updates shared sync_state');
  assert.equal(ackedMeta.dirty,false,'acknowledged baseline clears shared dirty flag');
  assert.equal(typeof ackedMeta.lastSuccess,'number','acknowledged baseline records last success');
  acked.close();

  // 高于当前支持的数据库版本仍须拒绝启动，避免覆盖新版数据
  const newerFile=path.join(dir,'v5-future.sqlite');
  const newer=new DatabaseSync(newerFile);
  newer.exec('CREATE TABLE tasks (id TEXT); PRAGMA user_version = 5;');
  newer.close();
  assert.throws(()=>openStudyDatabase(newerFile),/较新版本/,'future schema versions remain protected');

  console.log('PASS SQLite: v2/v3/v4 migration with backups, extra field round-trip, shared sync state and disk persistence');
} finally {
  fs.rmSync(dir,{recursive:true,force:true});
}
