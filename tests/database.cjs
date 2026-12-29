'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {openStudyDatabase}=require('../electron/database.cjs');

const sample={
  tasks:[{id:1,title:'408 链表专题',subject:'408',minutes:150,done:false,status:'pending',actual:40,remainingMinutes:110,category:'work',priority:'高',start:'10:00',end:'11:00',due:'2026-10-12'}],
  notes:[{id:101,type:'mistake',subject:'数学',textbook:'高等数学',chapter:'第五章 定积分',knowledgePoint:'定积分换元',title:'换元遗漏边界',content:'纠正上下限',reason:'粗心',tags:'定积分',reviewed:false,updated:'2026-10-11',nextReview:'2026-10-15',reviewCount:2}],
  sessions:[{id:501,taskId:1,subject:'408',date:'2026-10-11',minutes:15,taskProgressMinutes:15}],
  checkins:['2026-10-10','2026-10-11'],
  theme:'dark',page:'plan',mode:'flex',settings:{reminderTime:'10:00',reminderEnabled:true,examToolsEnabled:false},
};

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studyflow-db-test-'));
const file=path.join(dir,'test.sqlite');
let db;
try {
  db=openStudyDatabase(file);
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
  db.putAgentCheckpoint('thread-a',{updatedAt:'2026-11-12T00:00:00.000Z',tuples:[{checkpoint:{id:'cp-1'}}]});
  assert.equal(db.getAgentCheckpoint('thread-a').tuples[0].checkpoint.id,'cp-1');
  assert.equal(db.listAgentCheckpoints().length,1);
  db.deleteAgentCheckpoint('thread-a');
  assert.equal(db.listAgentCheckpoints().length,0);
  db.saveState({...sample,tasks:[],checkins:[]});
  data=db.loadState();
  assert.equal(data.tasks.length,0,'removal persists');
  assert.equal(data.checkins.length,0,'check-ins can be cleared');
  db.close();
  const details={...sample,profile:{nickname:'头像同学',examYear:2028,avatar:'data:image/jpeg;base64,/9j/AA=='},tasks:[{...sample.tasks[0],status:'paused',scheduleBlocks:[{id:'a',date:'2026-10-12',start:'10:00',end:'10:30'},{id:'b',date:'2026-10-13',start:'10:00',end:'10:30'}],description:'教材 3.2 节',checklist:[{id:'read',title:'阅读例题',done:true},{id:'practice',title:'完成练习',done:false}]}]};
  db=openStudyDatabase(file);db.saveState(details);db.close();
  db=openStudyDatabase(file);
  assert.deepEqual(db.loadState(),details,'avatar, task description and steps survive real SQLite restart');
  db.close();
  const legacyFile=path.join(dir,'v05-legacy.sqlite');
  const legacy=new DatabaseSync(legacyFile);
  legacy.exec("CREATE TABLE notes (id TEXT PRIMARY KEY, position INTEGER NOT NULL, type TEXT NOT NULL, subject TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, reason TEXT, tags TEXT, reviewed INTEGER NOT NULL, updated TEXT); INSERT INTO notes VALUES ('99',0,'mistake','408','旧错题','完整保留','原因','链表',0,'2026-10-10'); PRAGMA user_version = 1;");
  legacy.close();
  db=openStudyDatabase(legacyFile);db.close();
  const checked=new DatabaseSync(legacyFile);
  assert.equal(checked.prepare('SELECT title FROM notes WHERE id=?').get('99').title,'旧错题','v0.5 note survives in-place schema migration');
  assert.equal(checked.prepare('SELECT review_count FROM notes WHERE id=?').get('99').review_count,0,'new review fields default safely');
  assert.equal(checked.prepare('PRAGMA user_version').get().user_version,4,'schema version upgraded once');
  checked.close();
  console.log('PASS SQLite: schema v4 migration, note reviews, snapshot transactions and disk persistence');
} finally {
  try { db?.close(); } catch {}
  fs.rmSync(dir,{recursive:true,force:true});
}
