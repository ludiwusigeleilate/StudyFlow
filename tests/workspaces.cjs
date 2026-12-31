'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createWorkspaceStore,identityKey}=require('../electron/workspaces.cjs');

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studyflow-workspaces-'));
const empty=()=>({tasks:[],notes:[],sessions:[],checkins:[],theme:'light',page:'home'});
try{
  assert.equal(identityKey(null),'guest');
  assert.throws(()=>identityKey({envId:'../x',userId:'123'}),/身份/);
  const workspaces=createWorkspaceStore({baseDir:dir});
  const guest={...empty(),profile:{nickname:'原访客'},tasks:[{id:123,title:'访客数学',subject:'数学',due:'2026-10-12',minutes:90,actual:0,done:false,priority:'高',start:'',end:''}]};
  workspaces.saveState(guest);
  assert.equal(workspaces.status().kind,'guest');
  const a={envId:'studyflow-123',userId:'111222333'};
  const b={envId:'studyflow-123',userId:'444555666'};
  assert.equal(workspaces.switchTo(a).changed,true);
  assert.equal(workspaces.readSyncBase(),null);
  assert.equal(workspaces.writeSyncBase({updatedAt:'2026-10-12T00:00:00Z',snapshot:empty()}).ok,true);
  assert.equal(workspaces.readSyncBase().updatedAt,'2026-10-12T00:00:00Z');
  assert.equal(workspaces.loadState(),null,'a new cloud account starts empty and does not inherit guest records');
  workspaces.saveState({...empty(),profile:{nickname:'A'},notes:[{id:234,type:'note',subject:'408',title:'只属于 A',content:'私有',reason:'',tags:'',reviewed:false,updated:'2026-10-12'}]});
  const before=workspaces.checkpoint('before-import');
  assert.equal(before.ok,true);
  assert.equal(workspaces.listCheckpoints().length,1);
  assert.match(workspaces.readCheckpoint(before.name),/只属于 A/);
  assert.throws(()=>workspaces.readCheckpoint('../studyflow.sqlite'),/名称/);
  assert.equal(workspaces.guestData().tasks[0].title,'访客数学','guest remains available for explicit migration');
  workspaces.switchTo(b);
  assert.equal(workspaces.readSyncBase(),null,'sync base is isolated per account');
  assert.equal(workspaces.loadState(),null,'account B cannot see account A data');
  assert.equal(workspaces.listCheckpoints().length,0,'backups scoped to each account');
  workspaces.saveState({...empty(),profile:{nickname:'B'}});
  workspaces.switchTo(a);
  assert.equal(workspaces.readSyncBase().updatedAt,'2026-10-12T00:00:00Z');
  workspaces.forgetSyncBase();
  assert.equal(workspaces.readSyncBase(),null);
  assert.equal(workspaces.loadState().notes[0].title,'只属于 A');
  workspaces.switchTo(null);
  assert.equal(workspaces.loadState().tasks[0].title,'访客数学','logout restores original guest database');
  workspaces.close();
  const reopened=createWorkspaceStore({baseDir:dir});
  reopened.switchTo(a);
  assert.equal(reopened.loadState().profile.nickname,'A','account data survives restart');
  assert.equal(reopened.purgeActiveAccount().ok,true);
  assert.equal(reopened.status().kind,'guest');
  reopened.switchTo(a);
  assert.equal(reopened.loadState(),null,'explicit account purge removes only that account data');
  reopened.switchTo(b);
  assert.equal(reopened.loadState().profile.nickname,'B','purge must not erase another account');
  reopened.close();

  // 新版工作区把同步基线存放在 SQLite 的 sync_state 表；没有基线文件时应回退读取，文件写入后优先用文件。
  const legacyBase={updatedAt:'2026-12-29T00:00:00Z',snapshot:empty()};
  const workspaceB=path.join(dir,'profiles',identityKey(b),'studyflow.sqlite');
  const raw=new DatabaseSync(workspaceB);
  raw.prepare('INSERT OR REPLACE INTO sync_state(id,json) VALUES (1,?)').run(JSON.stringify({revision:7,dirty:false,base:legacyBase}));
  raw.close();
  const bridged=createWorkspaceStore({baseDir:dir});
  try{
    bridged.switchTo(b);
    assert.deepEqual(bridged.readSyncBase(),legacyBase,'sync base falls back to SQLite sync_state when no baseline file exists');
    bridged.writeSyncBase({updatedAt:'2026-12-30T00:00:00Z',snapshot:{...empty(),theme:'dark'}});
    assert.equal(bridged.readSyncBase().updatedAt,'2026-12-30T00:00:00Z','baseline file takes precedence once written');
    const stored=new DatabaseSync(workspaceB,{readOnly:true});
    const syncMeta=JSON.parse(stored.prepare('SELECT json FROM sync_state WHERE id=1').get().json);
    stored.close();
    assert.equal(syncMeta.base.updatedAt,'2026-12-30T00:00:00Z','baseline file writes also update SQLite sync_state for newer versions');
    assert.equal(syncMeta.dirty,false,'acknowledged baseline clears shared pending flag');
    fs.unlinkSync(path.join(dir,'profiles',identityKey(b),'cloud-sync-base.json'));
    assert.equal(bridged.readSyncBase().updatedAt,'2026-12-30T00:00:00Z','written SQLite baseline survives removal of bridge file');
  }finally{bridged.close();}
  console.log('PASS WORKSPACES: private SQLite by user, non-destructive guest migration, isolated backups');
}finally{fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
