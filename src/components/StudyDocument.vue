<script setup>
import {computed} from 'vue';
import {documentBlocks} from '../lib/study-document.mjs';
import StudyInline from './StudyInline.vue';
const props=defineProps({content:{type:String,default:''},cleanDecorations:{type:Boolean,default:false}});
const blocks=computed(()=>documentBlocks(props.content,{cleanDecorations:props.cleanDecorations}));
</script>
<template>
 <div class="study-document">
  <template v-for="(block,index) in blocks" :key="index">
   <h3 v-if="block.type==='heading'" class="document-heading"><StudyInline :text="block.text" /></h3>
   <pre v-else-if="block.type==='code'" class="document-code" tabindex="0" aria-label="代码内容"><code>{{block.text}}</code></pre>
   <div v-else-if="block.type==='table'" class="document-table-wrap" role="region" aria-label="内容表格" tabindex="0"><table><thead><tr><th v-for="(cell,i) in block.headers" :key="i" scope="col"><StudyInline :text="cell" /></th></tr></thead><tbody><tr v-for="(row,r) in block.rows" :key="r"><td v-for="(cell,i) in row" :key="i"><StudyInline :text="cell" /></td></tr></tbody></table></div>
   <ol v-else-if="block.type==='list'&&block.ordered" class="document-steps"><li v-for="(item,i) in block.items" :key="i"><span class="document-step-number" aria-hidden="true">{{block.start+i}}</span><span><StudyInline :text="item" /></span></li></ol>
   <ul v-else-if="block.type==='list'" class="document-points"><li v-for="(item,i) in block.items" :key="i"><StudyInline :text="item" /></li></ul>
   <blockquote v-else-if="block.type==='quote'" class="document-quote"><StudyInline :text="block.text" /></blockquote>
   <p v-else class="document-paragraph"><StudyInline :text="block.text" /></p>
  </template>
 </div>
</template>
<style>
.study-document.reader-content,.study-document.review-content{white-space:normal}
.study-document{font-size:14px;line-height:1.9;color:var(--ink);overflow-wrap:anywhere;min-width:0;white-space:normal}.study-document .document-heading{font-size:15px;font-weight:650;line-height:1.6;margin:24px 0 10px;padding-bottom:7px;border-bottom:1px solid var(--line);color:var(--ink)}.study-document .document-heading:first-child{margin-top:0}.study-document .document-paragraph{font:inherit;line-height:inherit;margin:0 0 14px;white-space:pre-wrap}.study-document>:last-child{margin-bottom:0}.study-document strong{font-weight:650;color:var(--ink)}.study-document .document-steps,.study-document .document-points{list-style:none;margin:10px 0 18px;padding:0}.document-steps li{display:flex;gap:12px;align-items:baseline;margin:10px 0;min-width:0}.document-steps li>span:last-child{min-width:0;white-space:pre-wrap}.document-step-number{flex:0 0 25px;font-size:12px;font-variant-numeric:tabular-nums;line-height:25px;text-align:center;background:var(--wash);color:var(--blue);border-radius:6px}.document-points li{border-left:2px solid var(--line);padding:4px 0 4px 13px;margin:8px 0}.study-document .document-code{margin:14px 0;padding:15px;border:1px solid var(--line);border-radius:8px;background:var(--surface-soft);color:var(--ink);font:12px/1.75 Consolas,monospace;white-space:pre;max-width:100%;overflow:auto;overflow-wrap:normal;tab-size:2}.document-inline-code{font:0.92em/1.7 Consolas,monospace;background:var(--wash);padding:2px 5px;border-radius:4px;white-space:pre-wrap}.study-document .document-quote{margin:14px 0;padding:12px 15px;background:var(--wash);border-left:3px solid var(--blue);border-radius:0 6px 6px 0;color:var(--ink);white-space:pre-wrap}.document-table-wrap{max-width:100%;overflow:auto;margin:16px 0;border:1px solid var(--line);border-radius:8px}.document-table-wrap table{border-collapse:collapse;width:100%;font-size:13px;line-height:1.7;text-align:left}.document-table-wrap th,.document-table-wrap td{padding:10px 12px;border-bottom:1px solid var(--line);min-width:95px;vertical-align:top}.document-table-wrap th{background:var(--surface-soft);font-weight:600}.document-table-wrap tr:last-child td{border-bottom:0}@media(max-width:640px){.study-document{font-size:15px;line-height:1.9}.study-document .document-heading{font-size:16px}}
</style>
