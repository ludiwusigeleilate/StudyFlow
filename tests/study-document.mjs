import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {ANSWER_TEMPLATES,NOTE_TEMPLATES,documentBlocks,documentText,documentExcerpt,inlineText} from '../src/lib/study-document.mjs';
import {createAIService as mobileService} from '../src/mobile/ai-service.mjs';
const require=createRequire(import.meta.url),{createAIService:desktopService}=require('../electron/ai-service.cjs');
const formatted='## 核心结论\n\n这是**重点**内容，保留 x*y 与 a_b。\n\n1. 检查条件\n2. 计算结果\n\n> 不要漏掉空链表\n\n| 条件 | 结果 |\n| --- | --- |\n| 空表 | 立即返回 |\n\n```cpp\n#include <stdio.h>\nx = a * b; // **不要修改**\n```';
const blocks=documentBlocks(formatted);
assert.deepEqual(blocks.map(b=>b.type),['heading','paragraph','list','quote','table','code']);
assert.equal(blocks[0].text,'核心结论');
assert.equal(blocks.at(-1).text,'#include <stdio.h>\nx = a * b; // **不要修改**');
assert.equal(inlineText('这是**重点**内容'),'这是重点内容');
for(const literal of ['C#','x**2 + y**3','a * b * c','a_b + c_d','foo__bar__baz','-5 + x','https://example.org/#topic','<img src=x onerror=alert(1)>'])assert.equal(inlineText(literal),literal);
assert.equal(inlineText('`**literal**`'),'**literal**');
assert.equal(inlineText('__重点__ 与 *概念*'),'重点 与 概念');
assert.equal(inlineText('***重点***'),'重点');
assert.equal(inlineText('[资料](https://example.org/#topic)'),'资料（https://example.org/#topic）');
assert.equal(inlineText('`[原样](https://example.org)`'),'[原样](https://example.org)');
const cleaned=documentText(formatted);
assert(cleaned.startsWith('核心结论：\n\n这是重点内容'));
assert(cleaned.includes('条件：空表\n结果：立即返回'));
assert(!documentExcerpt(formatted).includes('**重点**'));
assert(documentBlocks(cleaned).some(b=>b.type==='code'&&b.text===blocks.at(-1).text),'code survives saving and reading');
const noFences='✅ **核心结论**\n\n• **先判空**\n• 再遍历\n\n---';
assert.equal(documentText(noFences),'核心结论：\n\n先判空\n\n再遍历');
assert.equal(documentBlocks('✅ 我的标记')[0].text,'✅ 我的标记','user note text remains intact');
assert.equal(documentBlocks('#include <stdio.h>')[0].type,'paragraph');
assert.equal(documentBlocks('a | b')[0].type,'paragraph','pipes alone do not become a table');
assert.equal(documentBlocks('公式：')[0].type,'heading');
for(const template of NOTE_TEMPLATES){
 assert(template.content.length<50000);assert(documentBlocks(template.content).filter(b=>b.type==='heading').length>=4);
 assert(!/[#*_`]/.test(template.content),'note templates need no markup');
}
assert.equal(documentExcerpt('正文'.repeat(25000)).length,170);
assert.equal(inlineText('*'.repeat(50000)).length,50000,'large literal symbols remain bounded');
// No schema change: old notes and formatted text round-trip through real SQLite.
const {openStudyDatabase}=require('../electron/database.cjs'),database=openStudyDatabase(':memory:');
try{
 const content='## 旧笔记标题\n\n公式 x**2 + a_b\n\n'+formatted;
 database.saveState({tasks:[],notes:[{id:1,type:'note',subject:'408',title:'排版测试',content,reason:'',tags:'树,图',reviewed:false,updated:'2026-10-19',nextReview:'',reviewCount:0}],sessions:[],checkins:[]});
 assert.equal(database.loadState().notes[0].content,content,'rendering never rewrites existing stored text');
}finally{database.close();}
for(const createService of [desktopService,mobileService]){
 let request,calls=0;
 const service=createService({fetchImpl:async(_url,init)=>{calls++;request=JSON.parse(init.body);return {ok:true,json:async()=>({choices:[{message:{content:'核心结论：\n\n先检查边界。'}}]})};}});
 service.configure({apiKey:'fixture-presentation-key'});
 for(const template of ANSWER_TEMPLATES){
  assert.equal((await service.ask({question:'怎么理解链表',answerTemplate:template.id})).ok,true);
  const prompt=request.messages[0].content;
  assert(prompt.includes('不要使用 Markdown'));assert(prompt.includes('小节标题独占一行'));assert(prompt.includes('代码内的符号和缩进必须原样保留'));
  if(template.id==='solve')assert(prompt.includes('题意整理、解题思路、推导过程、答案与检验'));
  if(template.id==='review')assert(prompt.includes('目标与现状、行动安排、复习检查、调整建议'));
  assert.equal(request.max_tokens,800,'formatting does not silently increase token budget');
 }
 const before=calls;assert.equal((await service.ask({question:'hi',answerTemplate:'unknown'})).ok,false);assert.equal(calls,before);
}
console.log('PASS document formatting: headings/lists/code/tables, literal math, clean AI save, legacy SQLite preservation and both native template contracts');
