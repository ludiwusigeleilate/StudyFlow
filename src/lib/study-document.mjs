// Deliberately small text renderer: never interpret HTML, URLs or executable markup.
export const NOTE_TEMPLATES=Object.freeze([
 {id:'knowledge',label:'知识整理',content:'核心概念：\n用自己的话解释这个知识点。\n\n知识要点：\n写下关键结论、适用条件和容易混淆的地方。\n\n例子与应用：\n记录一道例题或一个应用场景。\n\n复习检查：\n合上资料后，检查自己能否独立讲清楚。'},
 {id:'mistake',label:'错题复盘',content:'题目与条件：\n记录题目、已知条件和要求。\n\n我的错误：\n写下原来的思路，以及出错的具体位置。\n\n正确思路：\n按顺序整理推导过程，并保留必要公式。\n\n关键结论：\n记录正确答案及适用条件。\n\n下次检查：\n写下一条可以执行的检查方法。'},
 {id:'reflection',label:'每日复盘',content:'今日完成：\n记录今天完成的内容和学习成果。\n\n收获与问题：\n写下新理解、卡住的地方和需要巩固的知识。\n\n调整方法：\n确定一个具体的改进办法。\n\n明日重点：\n写下明天最重要的一项学习任务。'},
]);
export const ANSWER_TEMPLATES=Object.freeze([
 {id:'auto',label:'自动选择'}, {id:'explain',label:'知识讲解'},
 {id:'solve',label:'解题分析'}, {id:'review',label:'学习建议'},
]);
const headings=new Set(['核心结论','知识拆解','举例说明','自我检查','题意整理','解题思路','推导过程','答案与检验','目标与现状','行动安排','复习检查','调整建议','核心概念','知识要点','例子与应用','题目与条件','我的错误','正确思路','关键结论','下次检查','今日完成','收获与问题','调整方法','明日重点']);
// Paired emphasis only; do not change exponentiation, identifiers or arithmetic.
export function inlineParts(source){
 const value=String(source??'');const parts=[];
 const pattern=/`([^`\n]+)`|\[([^\]\n]{1,300})\]\((https?:\/\/[^\s)]{1,1000})\)|(\*\*\*|___|\*\*|__|\*|_)(\S(?:[^\n]{0,2000}?\S)?)\4/g;
 let offset=0,match;
 while((match=pattern.exec(value))){
   if(!match[1]&&!match[2]&&(/[\w]/.test(value[match.index-1]||'')||/[\w]/.test(value[pattern.lastIndex]||'')||match[5].includes(match[4])||/^[*_]+$/.test(match[5])))continue;
   if(match.index>offset)parts.push({text:value.slice(offset,match.index)});
   parts.push({text:match[1]??(match[2]?`${match[2]}（${match[3]}）`:match[5]),code:!!match[1],strong:!!match[4]&&match[4].length>=2,em:!!match[4]&&match[4].length===1});
   offset=pattern.lastIndex;
 }
 if(offset<value.length)parts.push({text:value.slice(offset)});
 return parts.length?parts:[{text:value}];
}
export const inlineText=value=>inlineParts(value).map(p=>p.text).join('');
const listItem=line=>line.match(/^\s*(?:([-+*•●▪◦])\s+|(\d{1,3})[.)、．]\s+)(.+)$/);
const tableSeparator=line=>/^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
const cells=line=>line.trim().replace(/^\|/,'').replace(/\|$/,'').split(/(?<!\\)\|/).map(c=>c.trim().replace(/\\\|/g,'|'));
function heading(line){
 const markdown=line.match(/^#{1,6}\s+(.+?)(?:\s+#+)?$/);
 if(markdown)return markdown[1];
 const bold=line.match(/^(\*\*\*|___|\*\*|__)([^*\n]{1,60}?)\1[:：]?$/);
 if(bold)return bold[2];
 const chinese=line.match(/^[一二三四五六七八九十]{1,3}[、．]\s*(.{1,60})$/);
 if(chinese)return chinese[1];
 const label=line.match(/^(.{1,40})[:：]$/);
 if(label&&!/[{};<>]/.test(label[1]))return label[1];
 return headings.has(line)?line:null;
}
const undecorated=line=>line.replace(/^\s*(?:[\p{Extended_Pictographic}\uFE0F\u200D✅☑✔✗✘]+\s*)+/u,'');
export function documentBlocks(source,{cleanDecorations=false}={}){
 const lines=String(source??'').replace(/\r\n?/g,'\n').split('\n'),blocks=[];
 let paragraph=[];
 const flush=()=>{if(paragraph.length){blocks.push({type:'paragraph',text:paragraph.join('\n')});paragraph=[];}};
 for(let i=0;i<lines.length;i++){
  const raw=cleanDecorations?undecorated(lines[i]):lines[i],line=raw.trim();
  if(!line){flush();continue;}
  if(/^(`{3,}|~{3,})/.test(line)){
   flush();const fence=line.match(/^(`{3,}|~{3,})/)[1],code=[];
   while(i+1<lines.length&&!lines[i+1].trim().startsWith(fence))code.push(lines[++i]);
   if(i+1<lines.length)i++;
   blocks.push({type:'code',text:code.join('\n')});continue;
  }
  if(i+1<lines.length&&line.includes('|')&&tableSeparator(lines[i+1])){
   flush();const headers=cells(line),rows=[];i++;
   while(i+1<lines.length&&lines[i+1].trim()&&lines[i+1].includes('|'))rows.push(cells(lines[++i]));
   blocks.push({type:'table',headers,rows});continue;
  }
  if(/^(?:-{3,}|\*{3,}|_{3,})$/.test(line)){flush();continue;}
  const title=heading(line);
  if(title){flush();blocks.push({type:'heading',text:title});continue;}
  const item=listItem(raw);
  if(item){
   flush();const ordered=!!item[2],items=[cleanDecorations?undecorated(item[3]):item[3]];
   while(i+1<lines.length){const next=listItem(lines[i+1]);if(!next||!!next[2]!==ordered)break;items.push(cleanDecorations?undecorated(next[3]):next[3]);i++;}
   blocks.push({type:'list',ordered,start:Number(item[2])||1,items});continue;
  }
  if(/^>\s?/.test(line)){flush();blocks.push({type:'quote',text:line.replace(/^>\s?/,'')});continue;}
  paragraph.push(raw);
 }
 flush();return blocks;
}
// A clean, editable text version for saving AI answers. Code keeps its fence so
// operators and Markdown-like strings inside code remain literal after restart.
export function documentText(source){
 return documentBlocks(source,{cleanDecorations:true}).map(block=>{
  if(block.type==='heading')return inlineText(block.text)+'：';
  if(block.type==='code'){
   const fence='`'.repeat(Math.max(3,...[...block.text.matchAll(/`+/g)].map(m=>m[0].length+1)));
   return `${fence}\n${block.text}\n${fence}`;
  }
  if(block.type==='list')return block.items.map((text,i)=>block.ordered?`${block.start+i}. ${inlineText(text)}`:inlineText(text)).join(block.ordered?'\n':'\n\n');
  if(block.type==='table')return block.rows.length?block.rows.map(row=>row.map((cell,i)=>`${inlineText(block.headers[i]||'内容')}：${inlineText(cell)}`).join('\n')).join('\n\n'):block.headers.map(inlineText).join('，');
  return inlineText(block.text);
 }).join('\n\n').trim();
}
export function documentExcerpt(source,max=170){
 return documentBlocks(source).map(b=>b.type==='list'?b.items.map(inlineText).join(' '):b.type==='table'?[b.headers,...b.rows].flat().map(inlineText).join(' '):b.type==='code'?b.text:inlineText(b.text)).join(' ').replace(/\s+/g,' ').slice(0,max);
}
