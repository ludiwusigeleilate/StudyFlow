'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {openStudyDatabase}=require('../electron/database.cjs');
const {rollback}=require('../scripts/rollback-local-db.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studyflow-migrate-'));
(async()=>{
 try{
  const source=path.join(dir,'current.sqlite');let db=openStudyDatabase(source);
  const state={tasks:[{id:1,title:'复习边界',subject:'408',minutes:15,done:false,actual:0,priority:'高',start:'',end:'',due:'2026-10-13',reviewNoteId:2}],notes:[{id:2,type:'mistake',subject:'408',title:'空指针',content:'检查边界',reason:'未判空',tags:'链表',reviewed:true,updated:'2026-10-13',nextReview:'2026-10-14',reviewCount:1,knowledgePoint:'边界',reviewLevel:'again',reviewHistory:[{date:'2026-10-13',level:'again'}]}],sessions:[],checkins:[]};
  db.saveState(state);db.saveSyncResult(state,{updatedAt:'2026-10-13T00:00:00Z',snapshot:state},false,10);db.close();
  db=openStudyDatabase(source);assert.equal(db.readSyncState().dirty,false);assert.equal(db.readSyncState().lastSuccess,10);assert.deepEqual(db.loadState(),state);db.close();
  const output=path.join(dir,'compatible.sqlite');await rollback(source,output);
  const old=new DatabaseSync(output);assert.equal(old.prepare('PRAGMA user_version').get().user_version,2);assert.equal(old.prepare('SELECT title FROM tasks').get().title,'复习边界');assert.equal(old.prepare('SELECT content FROM notes').get().content,'检查边界');old.close();
  assert(fs.readFileSync(output+'.learning.json','utf8').includes('边界'),'new learning fields retained in sidecar');
  await assert.rejects(()=>rollback(source,source),/新文件/);
  db=openStudyDatabase(output);assert.equal(db.loadState().notes[0].title,'空指针');db.close();
  assert(fs.readdirSync(dir).some(n=>n.includes('.pre-v3-')),'automatic backup before old database migration');
  const future=path.join(dir,'future.sqlite');const newer=new DatabaseSync(future);newer.exec('PRAGMA user_version=999');newer.close();
  assert.throws(()=>openStudyDatabase(future),/较新版本/);const checked=new DatabaseSync(future);assert.equal(checked.prepare("SELECT count(*) AS count FROM sqlite_master WHERE type='table'").get().count,0,'newer format refused before any DDL');checked.close();
  console.log('PASS MIGRATION: learning fields and queue persistence, non-destructive rollback, automatic pre-migration backup and future-schema protection');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
