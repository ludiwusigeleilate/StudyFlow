import assert from 'node:assert/strict';
import {APPEARANCES,normalizeAppearance} from '../src/lib/appearance.mjs';
import {getDailyQuote} from '../src/lib/daily-quote.mjs';

assert.deepEqual(APPEARANCES.map(({id,name})=>({id,name})),[
  {id:'journal',name:'留白周刊'},
  {id:'ghibli',name:'吉卜力风格'},
]);
for(const {id} of APPEARANCES)assert.equal(normalizeAppearance(id),id);
for(const value of [undefined,null,'','dark','unknown',{},['ghibli']])assert.equal(normalizeAppearance(value),'journal');

const first=getDailyQuote('2026-10-26');
assert.deepEqual(getDailyQuote('2026-10-26'),first,'same date keeps the same quote across reads');
const days=Array.from({length:365},(_,index)=>new Date(Date.UTC(2026,9,26+index)).toISOString().slice(0,10));
const quotes=days.map(getDailyQuote);
assert.deepEqual([...new Set(quotes.map(quote=>quote.kind))].sort(),['classic','movie','novel']);
assert.equal(new Set(quotes.map(quote=>quote.id)).size,365,'a year of quotes does not repeat');
for(const quote of quotes){
  assert(quote.id&&quote.text&&quote.author);
  assert.match(quote.source,/《.+》/,'sourced quotations identify the work');
  assert.match(quote.sourceUrl,/^https:\/\//,'sourced quotes link to their reference');
}
for(const [before,after] of [['2026-12-31','2027-01-01'],['2028-02-28','2028-02-29'],['2028-02-29','2028-03-01'],['2027-03-13','2027-03-14']]){
  assert.notEqual(getDailyQuote(before).id,getDailyQuote(after).id,'rotation crosses year, leap-day and DST boundaries');
}
for(const invalid of [undefined,null,'','today','2026-2-01','2026-02-29','2026-02-30','2026-13-01','2026-10-26T00:00:00Z',{}]){
  assert.deepEqual(getDailyQuote(invalid),getDailyQuote('1970-01-01'),'invalid dates use a stable safe fallback');
}
console.log('PASS appearance and daily quotes: theme normalization, 365 distinct cited quotes and calendar boundaries');
