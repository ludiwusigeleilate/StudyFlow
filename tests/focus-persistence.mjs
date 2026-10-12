import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { checkpointFocus, emptyFocus, restoreFocus, startFocus, finishFocus } from '../src/lib/focus-core.mjs';

const require = createRequire(import.meta.url);
const {openStudyDatabase}=require('../electron/database.cjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'studyflow-focus-v5-'));
const file=path.join(dir,'studyflow.sqlite');
try {
  const task={id:44,title:'408：链表练习',subject:'408',minutes:60,done:false,actual:0,priority:'高',due:'2026-10-11',start:'',end:''};
  const base=new Date(2026,9,11,19,0,0).getTime();
  const draft=checkpointFocus(startFocus(emptyFocus(task.id,task.subject),base),base+61_000);
  const snapshot={tasks:[task],notes:[],sessions:[],checkins:[],page:'focus',theme:'dark',focusDraft:draft};
  let db=openStudyDatabase(file);
  db.saveState(snapshot);db.close();
  db=openStudyDatabase(file);
  const loaded=db.loadState();
  assert.deepEqual(loaded.focusDraft,draft,'SQLite retains all active focus checkpoint details');
  const recovered=restoreFocus(loaded.focusDraft,loaded.tasks);
  assert.equal(recovered.status,'paused','reopened timer pauses safely');
  const result=finishFocus(recovered,base+3600_000);
  assert.equal(result.minutes.reduce((sum,s)=>sum+s.minutes,0),1,'only the saved 61 seconds become study history');
  const sessions=result.minutes.map((s,i)=>({id:900+i,taskId:44,subject:'408',date:s.date,minutes:s.minutes}));
  db.saveState({...loaded,sessions,focusDraft:result.draft});
  assert.equal(db.loadState().sessions[0].minutes,1,'finalized focus session persists in SQLite');
  db.close();
  console.log('PASS V5 SQLite focus checkpoint, crash recovery and session finalization');
} finally { fs.rmSync(dir,{recursive:true,force:true}); }
