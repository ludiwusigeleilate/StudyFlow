import assert from 'node:assert/strict';
import {serializeLearningProfile,editableLearningProfile} from '../src/lib/learning-profile.mjs';
const old={target:'旧目标',materials:'旧教材',progress:'旧进度'};
assert.equal(editableLearningProfile(old).materials,'旧教材');
const draft={...old,school:'目标大学',courses:[{subject:'数学',book:'高数讲义',chapter:'第三章',level:'强化中',weakness:'极限'}]};
const saved=serializeLearningProfile(draft);assert(saved.materials.includes('高数讲义'));assert(saved.progress.includes('第三章'));
assert.deepEqual(serializeLearningProfile(editableLearningProfile(saved)),saved,'repeated editing must not duplicate generated summaries');
console.log('PASS structured profile: legacy preservation, AI summaries and repeat-save stability');

const {createBackup,parseBackup}=await import('../src/lib/backup.mjs');
const {initialState}=await import('../src/lib/initial-state.mjs');
const restored=parseBackup(createBackup(initialState({settings:{learningProfile:saved}})));
assert.deepEqual(restored.settings.learningProfile,saved);

const {createRequire}=await import('node:module');
const desktop=createRequire(import.meta.url)('../electron/sync-merge.cjs');
const mobile=await import('../src/mobile/sync-merge.mjs');
const base=initialState({settings:{learningProfile:saved}});
for(const adapter of [desktop,mobile]){
 assert.deepEqual(adapter.contentOf(base).settings.learningProfile,saved);
 const cleared=structuredClone(base);cleared.settings.learningProfile={};
 assert.deepEqual(adapter.mergeStudySnapshots(base,cleared,base).snapshot.settings.learningProfile,{});
}
console.log('PASS profile backup, desktop/mobile sync and clear propagation');

assert.equal(saved.courses[0].books[0].title,'高数讲义');
const multiple=serializeLearningProfile({courses:[{subject:'数学',targetScore:'120',books:[{title:'教材A',chapter:'第一章完成'},{title:'讲义B',chapter:'第二章进行中'}]}]});assert.equal(multiple.courses[0].books.length,2);assert(multiple.progress.includes('120'));assert.deepEqual(serializeLearningProfile(editableLearningProfile(multiple)),multiple);
