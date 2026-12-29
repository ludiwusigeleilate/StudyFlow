import assert from 'node:assert/strict';
import {createBackup,parseBackup} from '../src/lib/backup.mjs';
const source={tasks:[{id:1,title:'408',due:'2026-10-12'}],notes:[],sessions:[],checkins:['2026-10-12'],theme:'dark',mode:'flex',focusDraft:{status:'running'},page:'focus'};
const note={id:5,type:'note',title:'导数',subject:'数学',textbook:'高数',chapter:'第二章',knowledgePoint:'求导法则',content:'正文',updated:'2026-10-12'};
const imported=parseBackup(createBackup({...source,notes:[note]})).notes[0];
assert.equal(imported.textbook,note.textbook);
assert.equal(imported.chapter,note.chapter);
assert.equal(imported.knowledgePoint,note.knowledgePoint);
const encoded=createBackup(source);
const restored=parseBackup(encoded);
assert.equal(restored.tasks[0].title,'408');
assert.equal(restored.focusDraft,null,'running timer not resumed from backup');
assert.equal(restored.page,'home');
assert.throws(()=>parseBackup('abc'),/JSON/);
assert.throws(()=>parseBackup(JSON.stringify({format:'malicious',state:source})),/不受支持/);
assert.throws(()=>parseBackup(JSON.stringify({format:'studyflow-backup-v1',state:{...source,tasks:[{id:'<img>',title:'bad',due:'2026-10-12'}]}})),/格式有误/);
assert.throws(()=>parseBackup(JSON.stringify({format:'studyflow-backup-v1',state:{...source,tasks:[...source.tasks,...source.tasks]}})),/重复/);
const poisoned=parseBackup(JSON.stringify({format:'studyflow-backup-v1',state:{...source,profile:{nickname:{bad:true},examYear:'oops'},settings:{reminderTime:'99:99'},cloudConfig:{url:'https://fake.example'}}}));
assert.equal(poisoned.profile.nickname,'学习同学');
assert.equal(poisoned.settings.reminderTime,'10:00');
assert.equal(poisoned.cloudConfig,undefined,'remote backup never configures a cloud destination');
console.log('PASS BACKUP: round-trip, malformed data, duplicates and focus safety');

const enriched={...source,profile:{nickname:'测试',examYear:2028,avatar:'data:image/jpeg;base64,/9j/AA=='},tasks:[{...source.tasks[0],description:'章节说明',checklist:[{id:'read',title:'读书',done:true}]}]};
const enrichedRestore=parseBackup(createBackup(enriched));
assert.equal(enrichedRestore.profile.avatar,enriched.profile.avatar);
assert.deepEqual(enrichedRestore.tasks[0].checklist,enriched.tasks[0].checklist);
assert.equal(enrichedRestore.tasks[0].description,'章节说明');
const blockedAvatar=parseBackup(createBackup({...source,profile:{avatar:'data:image/svg+xml;base64,PHN2Zz4='}}));
assert.equal(blockedAvatar.profile.avatar,'','executable/unsupported avatar formats do not enter restored state');
const progressBackup=parseBackup(createBackup({...source,
  tasks:[{...source.tasks[0],minutes:150,actual:40,remainingMinutes:110,category:'work',autoCompletedByFocus:true}],
  sessions:[{id:701,taskId:1,subject:'408',date:'2026-10-12',minutes:40,taskProgressMinutes:40}],
}));
assert.equal(progressBackup.tasks[0].category,'work');
assert.equal(progressBackup.tasks[0].autoCompletedByFocus,true);
assert.equal(progressBackup.sessions[0].taskProgressMinutes,40);

for(const change of [
  {due:'2026-02-29'}, {deadline:'2026-04-31'}, {start:'12:15',end:'12:00'}, {start:'23:55'}
]){
  assert.throws(()=>parseBackup(createBackup({...source,tasks:[{...source.tasks[0],...change}]})),/格式|时段/);
}
assert.throws(()=>parseBackup(createBackup({...source,checkins:['2026-13-01']})),/打卡/);
assert.throws(()=>parseBackup(createBackup({...source,sessions:[{id:1,date:'2026-02-30'}]})),/专注/);

// Numeric IDs are normalized on import, so aliases must not collide.
assert.throws(()=>parseBackup(createBackup({...source,tasks:[source.tasks[0],{...source.tasks[0],id:'01'}]})),/重复/);
assert.throws(()=>createBackup({...source,advice:'a'.repeat(8_000_001)}),/大小限制/);
