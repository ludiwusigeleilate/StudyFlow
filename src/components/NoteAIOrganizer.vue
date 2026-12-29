<script setup>
import {computed,onMounted,ref} from 'vue';
import AIConnectionSettings from './AIConnectionSettings.vue';
import AppIcon from './AppIcon.vue';
import NoteImages from './NoteImages.vue';
import StudyDocument from './StudyDocument.vue';
import {prepareNoteImage} from '../lib/note-images.mjs';
import {noteOrganizationPrompt,parseOrganizedNote} from '../lib/notes.mjs';
const props=defineProps({subjects:{type:Array,default:()=>[]},initialDraft:Object,embedded:Boolean});
const emit=defineEmits(['save','connected','review']);
const canConnect=!!window.studyflowDesktop?.configureAI;
const connecting=ref(false);
const initial=props.initialDraft;
const noteId=ref(initial?.noteId??null);
const open=ref(!!initial||props.embedded),kind=ref(initial?.type||'mistake'),subject=ref(initial?.subject||(props.subjects.length===1?props.subjects[0]:'')),source=ref(initial?.source||''),title=ref(initial?.title||''),answer=ref(initial?.content||''),attachments=ref(initial?.attachments?.slice()||[]),busy=ref(false),imageBusy=ref(false),error=ref(''),providerName=ref(''),providerId=ref('');
const textbook=ref(initial?.textbook||''),chapter=ref(initial?.chapter||''),point=ref(initial?.knowledgePoint||''),camera=ref(null);
const savedMistake=ref(null);
const uncertainCount=computed(()=>answer.value.match(/\[公式待核对\]/g)?.length||0);
const imageInput=ref(null),saving=ref(false),hasInput=computed(()=>!!source.value.trim()||attachments.value.length>0);
async function refresh(){
 try{const status=await window.studyflowDesktop?.aiStatus?.();const providers=status?.providers||{};const selected=['deepseek','qwen','openai','custom'].find(id=>providers[id]?.configured);providerId.value=selected||'';providerName.value=selected?providers[selected].label||selected:'';}
 catch{providerId.value='';providerName.value='';}
}
onMounted(refresh);
async function addImages(files){
 if(imageBusy.value||saving.value||busy.value)return;imageBusy.value=true;error.value='';
 try{const selected=[...files];if(attachments.value.length+selected.length>2)throw Error('每次最多添加 2 张图片');for(const file of selected)attachments.value.push(await prepareNoteImage(file));}
 catch(e){error.value=e.message;}finally{imageBusy.value=false;if(imageInput.value)imageInput.value.value='';if(camera.value)camera.value.value='';}
}
function pasteImages(event){const files=[...(event.clipboardData?.files||[])].filter(file=>file.type.startsWith('image/'));if(files.length){event.preventDefault();addImages(files);}}
async function organize(){
 if(!hasInput.value||busy.value||saving.value)return;if(!providerId.value){error.value='请先在设置中连接 AI 模型。';return;}
 busy.value=true;error.value='';
 try{
  const prompt=noteOrganizationPrompt(source.value,kind.value,props.subjects);
  const result=await window.studyflowDesktop?.askAI?.({provider:providerId.value,purpose:'note_organize',answerTemplate:'auto',question:prompt,images:attachments.value.map(image=>image.data)});
  if(!result?.ok)throw Error(result?.error||'AI 暂时无法整理，请稍后重试');
  const fields=parseOrganizedNote(result.answer,props.subjects),{content}=fields;
  if(!content)throw Error('模型未返回整理内容，原始资料仍可重试。');
  answer.value=content;
  if(!subject.value)subject.value=fields.subject||'';
  if(!title.value.trim())title.value=fields.title||'';
  if(!chapter.value.trim())chapter.value=fields.chapter||'';
  if(!point.value.trim())point.value=fields.knowledgePoint||'';
  if(!title.value.trim())title.value=(source.value.trim().split(/\r?\n/).find(Boolean)||`${kind.value==='mistake'?'错题':'笔记'}整理`).slice(0,80);
 }catch(e){error.value=e.message;}finally{busy.value=false;}
}
function save(){
 if(saving.value||busy.value||imageBusy.value)return;
 if(!props.subjects.includes(subject.value)){error.value='请选择这条记录所属的科目。';return;}
 if(!title.value.trim()||!answer.value.trim()){error.value='请填写标题并确认整理内容。';return;}
 const original=source.value.trim();
 const fence='`'.repeat(Math.max(3,...(original.match(/`+/g)||[]).map(run=>run.length+1)));
 const content=answer.value.trim()+(original?'\n\n### 原始文字\n'+fence+'\n'+original+'\n'+fence:'');
 saving.value=true;
 emit('save',{id:noteId.value,type:kind.value,subject:subject.value,title:title.value.trim(),content,reason:'',tags:'AI整理',textbook:textbook.value,chapter:chapter.value,knowledgePoint:point.value,attachments:attachments.value.slice()},result=>{
   saving.value=false;
   if(result?.noteId)noteId.value=result.noteId;
   if(!result?.ok){error.value=result?.error||'保存失败，整理草稿已保留。';return;}
   savedMistake.value=kind.value==='mistake'?result.noteId:null;
   noteId.value=null;open.value=false;textbook.value='';chapter.value='';point.value='';subject.value='';source.value='';title.value='';answer.value='';attachments.value=[];error.value='';
 });
}
</script>
<template>
 <section class="notes-ai-organizer" :class="{open,'sf-panel':!embedded,'notes-ai-embedded':embedded}">
  <header v-if="!embedded" class="notes-ai-heading"><div><h2><AppIcon name="ai"/> AI 整理错题与笔记</h2><p>对照原文和原图校对公式，再保存到选定分类。</p></div><button class="sf-button secondary" @click="open=!open;error='';if(open)refresh()">{{open?'收起':'开始整理'}}</button></header>
  <p v-if="!open&&savedMistake" class="setting-hint" role="status">已加入待复习队列。 <button class="link-button" @click="emit('review',savedMistake)">复习这道错题</button></p>
  <p v-else-if="embedded&&!open" class="setting-hint" role="status">学习笔记已保存。</p>
  <button v-if="embedded&&!open" type="button" class="link-button" @click="open=true">再整理一条</button>
  <div v-if="open" class="notes-ai-body">
   <div class="notes-ai-options"><label class="native-field">整理类型<select v-model="kind" :disabled="busy||saving"><option value="mistake">错题</option><option value="note">学习笔记</option></select></label><label class="native-field">科目<select v-model="subject" aria-label="科目" :disabled="saving"><option disabled value="">请选择科目</option><option v-for="item in subjects" :key="item">{{item}}</option></select></label><span v-if="providerName" class="soft-pill">使用 {{providerName}}</span><button v-else-if="canConnect" type="button" class="link-button" :aria-expanded="connecting" @click="connecting=!connecting">{{connecting?'收起连接设置':'连接模型'}}</button><span v-else class="setting-hint">请在电脑或手机应用中使用 AI 整理。</span></div>
   <AIConnectionSettings v-if="connecting" open desktop @connected="connecting=false;refresh();emit('connected')"/>
   <label class="native-field">粘贴题目或学习内容<textarea v-model="source" :disabled="busy||saving" rows="5" maxlength="5000" placeholder="可直接粘贴题目、自己的解题过程或课堂笔记；也可以只上传图片。" @paste="pasteImages"/></label>
   <div class="notes-ai-upload">
     <input ref="camera" type="file" accept="image/*" capture="environment" hidden aria-label="拍摄学习资料" @change="addImages($event.target.files)">
     <button class="sf-button secondary note-camera" :disabled="busy||saving||imageBusy||attachments.length>=2" @click="camera.click()">拍照</button><input ref="imageInput" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden aria-label="上传错题或笔记图片" @change="addImages($event.target.files)"><button class="sf-button secondary" :disabled="busy||saving||imageBusy||attachments.length>=2" @click="imageInput.click()"><AppIcon name="plus"/>{{imageBusy?'正在处理图片…':'添加题目截图'}}</button><span>{{attachments.length}} / 2 张图片</span><NoteImages v-if="attachments.length&&!answer" :attachments="attachments" :editable="!busy&&!saving" @remove="id=>attachments=attachments.filter(item=>item.id!==id)"/></div>
   <p class="notes-ai-privacy">发送后，文字和图片会交给当前连接的模型服务处理。AI 可能认错公式；保存前请对照原图检查，无法确认的符号会标为「[公式待核对]」。</p>
   <button v-if="!answer" class="sf-button primary" :disabled="busy||imageBusy||!hasInput||!providerId" @click="organize">{{busy?'正在整理…':'整理内容'}}</button>
   <section v-if="answer" class="notes-ai-result"><div class="notes-ai-result-title"><h3>整理结果 · 请检查公式</h3><button class="link-button" :disabled="busy||saving||imageBusy||!hasInput||!providerId" @click="organize">重新整理</button></div><label class="native-field">保存标题<input v-model="title" :disabled="saving" maxlength="80" placeholder="给这条记录命名"></label><div class="form-grid"><label class="native-field">教材<input list="known-books" v-model="textbook" maxlength="100" :disabled="busy||saving" placeholder="选择或输入书名"></label><label class="native-field">章节<input v-model="chapter" :disabled="saving||busy" maxlength="100" placeholder="例如：第二章 导数与微分"></label><label class="native-field">知识点<input v-model="point" :disabled="saving||busy" maxlength="120" placeholder="例如：复合函数求导"></label></div><p v-if="uncertainCount" class="form-error" role="status">有 {{uncertainCount}} 处公式待核对。请对照原图修改，暂时看不清的可以保留标记。</p><div class="notes-ai-compare"><div v-if="source.trim()||attachments.length" class="notes-ai-preview"><strong>对照原始资料</strong><pre v-if="source.trim()">{{source}}</pre><NoteImages :attachments="attachments" :editable="!busy&&!saving" @remove="id=>attachments=attachments.filter(item=>item.id!==id)"/></div><label class="native-field">正文<textarea v-model="answer" :disabled="busy||saving" spellcheck="false" rows="12" maxlength="50000"/></label></div><details><summary>查看排版预览</summary><div class="notes-ai-preview"><StudyDocument :content="answer"/></div></details><button class="sf-button primary" :disabled="saving||busy||imageBusy" @click="save">保存到{{kind==='mistake'?'错题本':'学习笔记'}}</button></section>
   <p v-if="error" class="form-error" role="alert">{{error}}</p>
  </div>
 </section>
</template>
<style>
@media(hover:hover) and (min-width:800px){.notes-ai-upload .note-camera{display:none}}
.notes-ai-result .form-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:12px}
.note-edit-dialog .notes-ai-embedded{padding:0!important;margin:0;background:transparent;box-shadow:none}
.notes-ai-organizer{margin:0 0 18px;padding:16px 19px!important;border-radius:12px!important}.notes-ai-heading{display:flex;align-items:center;justify-content:space-between;gap:16px}.notes-ai-heading h2{display:flex;align-items:center;gap:8px;font-size:15px;margin:0 0 4px}.notes-ai-heading h2 .app-icon{width:17px;height:17px;color:var(--blue)}.notes-ai-heading p{font-size:11px;color:var(--muted);margin:0;line-height:1.7}.notes-ai-body{display:grid;gap:12px;margin-top:16px}.notes-ai-options{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.notes-ai-options .native-field{display:flex;align-items:center;gap:8px;margin:0;font-size:12px}.notes-ai-options select{min-width:110px}.notes-ai-body>.native-field textarea,.notes-ai-result textarea{box-sizing:border-box;width:100%;resize:vertical;line-height:1.8}.notes-ai-upload{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:11px;color:var(--muted)}.notes-ai-upload .note-images{flex-basis:100%}.notes-ai-privacy{font-size:11px;line-height:1.7;color:var(--muted);margin:0}.notes-ai-result{display:grid;gap:12px;border-top:1px solid var(--line);padding-top:14px}.notes-ai-result-title{display:flex;align-items:center;justify-content:space-between;gap:10px}.notes-ai-result-title h3{font-size:14px;margin:0}.notes-ai-result>.native-field{margin:0}.notes-ai-preview{border:1px solid var(--line);border-radius:9px;padding:12px 15px;background:var(--surface-soft);max-height:300px;overflow:auto}.notes-ai-preview>strong{display:block;font-size:11px;color:var(--muted);margin-bottom:8px}.notes-ai-preview :is(h1,h2,h3){font-size:14px}.notes-ai-preview p{font-size:12px;line-height:1.8}.notes-ai-result>.sf-button,.notes-ai-body>.sf-button{justify-self:start}.app-shell[data-appearance=ghibli] .notes-ai-organizer{border-radius:20px 23px 19px 24px!important;background:var(--surface);box-shadow:0 8px 26px #31442c0a}.app-shell[data-appearance=journal] .notes-ai-organizer{background:var(--surface-soft);border-color:var(--line)}
.notes-ai-compare{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:12px}.notes-ai-preview pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px}
@media(max-width:640px){.notes-ai-organizer{padding:14px!important}.notes-ai-heading{align-items:flex-start}.notes-ai-heading h2{font-size:14px}.notes-ai-heading p{max-width:34ch}.notes-ai-heading>.sf-button{white-space:nowrap;padding:8px 10px;font-size:11px}.notes-ai-options{gap:8px}.notes-ai-options .native-field{flex:1;min-width:120px}.notes-ai-result>.sf-button,.notes-ai-body>.sf-button{justify-self:stretch}.notes-ai-result textarea,.notes-ai-body>.native-field textarea{font-size:16px}}
</style>
