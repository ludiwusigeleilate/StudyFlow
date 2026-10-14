import assert from 'node:assert/strict';
import { noteIsDue, normalizeNoteInput, queryNotes, reviewNote, validateNote } from '../src/lib/notes.mjs';
const day='2026-10-12';
const original={id:1,type:'mistake',subject:'408',title:'  链表  ',content:'错把尾节点 next 保留',reason:'粗心',tags:'链表，数据结构,链表',reviewed:false,reviewCount:0,nextReview:'',updated:day};
assert.equal(noteIsDue(original,day),true);
assert.equal(validateNote({...original,title:''}),'标题不能为空且最多 80 字。');
assert.equal(normalizeNoteInput(original,day).fields.tags,'链表,数据结构');
const first=reviewNote(original,day);
assert.equal(first.nextReview,'2026-10-13');
assert.equal(noteIsDue(first,day),false);
const second=reviewNote(first,'2026-10-13');
assert.equal(second.nextReview,'2026-10-16');
assert.equal(queryNotes([original,first],{query:'链表',dueOnly:true,day}).length,1);
assert.equal(queryNotes([original],{type:'note'}).length,0);
console.log('PASS V1 notes: validation, tags, search, spaced review intervals');

assert.equal(queryNotes([{type:'mistake',subject:'数学',title:'练习',content:'解题过程',knowledgePoint:'单调性'}],{query:'单调性'}).length,1,'knowledge points participate in search');
