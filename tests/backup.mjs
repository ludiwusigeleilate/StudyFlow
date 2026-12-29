import assert from 'node:assert/strict';
import {createBackup,parseBackup} from '../src/lib/backup.mjs';
const source={tasks:[{id:1,title:'408',due:'2026-10-12'}],notes:[],sessions:[],checkins:['2026-10-12'],theme:'dark',mode:'flex',focusDraft:{status:'running'},page:'focus'};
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
assert.equal(poisoned.profile.nickname,'考研同学');
assert.equal(poisoned.settings.reminderTime,'10:00');
assert.equal(poisoned.cloudConfig,undefined,'remote backup never configures a cloud destination');
for (const due of ['2026-02-29', '2026-04-31', '2026-13-10', ['2026-03-10']]) {
  assert.throws(() => parseBackup(createBackup({ ...source, tasks: [{ ...source.tasks[0], due }] })), /格式/);
}
const aliases = [...source.tasks, { ...source.tasks[0], id: '01' }];
assert.throws(() => parseBackup(createBackup({ ...source, tasks: aliases })), /重复/);
console.log('PASS BACKUP: round-trip, malformed data, duplicates and focus safety');
