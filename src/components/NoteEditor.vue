<script setup>
import {inject} from 'vue';
import {SUBJECTS_KEY,DEFAULT_SUBJECTS} from '../lib/subjects.mjs';
const subjects=inject(SUBJECTS_KEY,{value:DEFAULT_SUBJECTS});
import { nextTick,onBeforeUnmount,reactive,ref,watch } from 'vue';
import StudyDocument from './StudyDocument.vue';
import NoteImages from './NoteImages.vue';
import NoteAIOrganizer from './NoteAIOrganizer.vue';
import {prepareNoteImage} from '../lib/note-images.mjs';
import {NOTE_TEMPLATES} from '../lib/study-document.mjs';
const windowMobile=window.studyflowDesktop?.platform==='mobile';
const props=defineProps({startAi:Boolean,note:{type:Object,default:null},error:{type:String,default:''}});
const emit=defineEmits(['close','save','save-ai','review']);
const entryMode=ref(props.startAi?'ai':'manual'),aiOpened=ref(props.startAi);
function selectMode(mode){entryMode.value=mode;if(mode==='ai')aiOpened.value=true;}
const form=reactive({type:'mistake',subject:'408',title:'',content:'',reason:'',tags:'',knowledgePoint:'',attachments:[]});
const imageBusy=ref(false),imageInput=ref(null),cameraInput=ref(null);let alive=true;
const preview=ref(false),template=ref('knowledge'),bodyInput=ref(null),localError=ref('');
watch(()=>props.note,n=>{Object.assign(form,{type:n?.type||'mistake',subject:n?.subject||subjects.value[0],title:n?.title||'',content:n?.content||'',reason:n?.reason||'',tags:n?.tags||'',textbook:n?.textbook||'',chapter:n?.chapter||'',knowledgePoint:n?.knowledgePoint||'',attachments:JSON.parse(JSON.stringify(n?.attachments||[]))});preview.value=false;localError.value='';template.value=form.type==='mistake'?'mistake':'knowledge';},{immediate:true});
onBeforeUnmount(()=>{alive=false;});
async function addImages(files){
 if(imageBusy.value)return;imageBusy.value=true;localError.value='';
 try{const selected=[...files];if(form.attachments.length+selected.length>6)throw new Error('每条笔记最多 6 张图片');const images=[];for(const file of selected)images.push(await prepareNoteImage(file));if(alive)form.attachments.push(...images);}
 catch(e){if(alive)localError.value=e.message;}finally{if(alive){imageBusy.value=false;if(imageInput.value)imageInput.value.value='';if(cameraInput.value)cameraInput.value.value='';}}
}
function pasteImages(event){const files=[...(event.clipboardData?.files||[])].filter(f=>f.type.startsWith('image/'));if(files.length){event.preventDefault();addImages(files);}}
async function insert(text){
 const area=bodyInput.value,start=area?.selectionStart??form.content.length;
 const addition=`${start>0?'\n\n':''}${text}${start<form.content.length?'\n\n':''}`;
 if(form.content.length+addition.length>50000){localError.value='正文最多 50000 字，请缩短内容后再插入。';return;}
 // Insert at the cursor, preserving any selected text and all existing notes.
 form.content=form.content.slice(0,start)+addition+form.content.slice(start);
 localError.value='';preview.value=false;await nextTick();bodyInput.value?.focus();bodyInput.value?.setSelectionRange(start+addition.length,start+addition.length);
}
function insertTemplate(){const selected=NOTE_TEMPLATES.find(t=>t.id===template.value);if(selected)insert(selected.content);}
</script>
<template>
 <div class="modal-overlay" @click.self="emit('close')"><section class="edit-dialog note-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="note-editor-title">
   <div class="dialog-title"><div><div class="eyebrow">学习资料</div><h2 id="note-editor-title">{{ note?.id!=null ? '编辑学习记录' : '新建学习记录' }}</h2></div><button class="icon-button" @click="emit('close')" aria-label="关闭">×</button></div>
   <div v-if="!note" v-glide class="note-view-tabs glide" role="group" aria-label="新建方式">
     <button type="button" :class="{active:entryMode==='manual'}" :aria-pressed="entryMode==='manual'" @click="selectMode('manual')">手动记录</button>
     <button type="button" :class="{active:entryMode==='ai'}" :aria-pressed="entryMode==='ai'" @click="selectMode('ai')">AI 整理</button>
   </div>
   <NoteAIOrganizer v-if="aiOpened" v-show="entryMode==='ai'" embedded :subjects="subjects"
     @save="(input,done)=>emit('save-ai',input,done)" @review="emit('review',$event)"/>
   <p v-show="entryMode==='manual'" class="muted-note">按小节整理思路，或插入模板开始记录。</p>
   <form v-show="entryMode==='manual'" class="task-form" @paste="pasteImages" @submit.prevent="!imageBusy&&emit('save',{...form,id:note?.id??null})">
     <div class="form-grid"><label class="field">记录类型<select v-model="form.type"><option value="mistake">错题</option><option value="note">知识笔记</option></select></label><label class="field">学习科目<select v-model="form.subject"><option v-for="subject in subjects" :key="subject">{{subject}}</option></select></label></div>
     <label class="field note-form-row">标题<input v-model="form.title" maxlength="80" required placeholder="例如：二叉树遍历顺序容易弄错" /></label>
     <div class="note-writing-area">
       <div class="note-writing-toolbar"><div class="note-template-tools"><select v-model="template" aria-label="笔记模板"><option v-for="item in NOTE_TEMPLATES" :key="item.id" :value="item.id">{{item.label}}</option></select><button type="button" class="link-button" @click="insertTemplate">插入模板</button></div><div v-glide class="note-view-tabs glide" role="group" aria-label="正文视图"><button type="button" :aria-pressed="!preview" :class="{active:!preview}" @click="preview=false">编辑</button><button type="button" :aria-pressed="preview" :class="{active:preview}" @click="preview=true">预览</button></div></div>
       <div v-if="!preview" class="note-section-tools"><button type="button" @click="insert('知识要点：\n')">插入小节</button><button type="button" @click="insert('1. 第一步\n2. 第二步\n3. 检查结果')">插入步骤</button><span>用“标题：”单独一行创建小节</span></div>
       <label v-if="!preview" class="field note-body-field">正文<textarea ref="bodyInput" v-model="form.content" rows="10" maxlength="50000" :required="!form.attachments.length" placeholder="写下学习内容。小节标题独占一行，正文之间留空行。"></textarea></label>
       <section v-else class="note-document-preview" aria-label="笔记排版预览"><h3>{{form.title||'未命名笔记'}}</h3><StudyDocument v-if="form.content.trim()" :content="form.content"/><p v-else class="subtle">填写正文后，可以在这里查看排版效果。</p></section>
       <div class="note-writing-footer"><span>正文 {{form.content.length.toLocaleString()}} / 50,000 字</span><span>插入内容会保留已有正文</span></div>
     </div>
     <div class="note-image-actions"><input ref="imageInput" type="file" accept="image/jpeg,image/png,image/webp" multiple aria-label="选择笔记图片" hidden @change="addImages($event.target.files)"><input ref="cameraInput" type="file" accept="image/*" capture="environment" aria-label="拍摄学习题目" hidden @change="addImages($event.target.files)"><button type="button" class="sf-button secondary" :disabled="imageBusy||form.attachments.length>=6" @click="imageInput.click()">{{imageBusy?'处理图片…':'添加图片'}}</button><button v-if="windowMobile" type="button" class="sf-button secondary" :disabled="imageBusy||form.attachments.length>=6" @click="cameraInput.click()">拍照录题</button><span class="setting-hint">支持粘贴截图，每条最多 6 张，全部笔记图片总量上限 4 MB；压缩后随私人笔记同步，不发送给 AI。</span></div><NoteImages :attachments="form.attachments" editable @remove="id=>form.attachments=form.attachments.filter(a=>a.id!==id)" />
     <label class="field note-form-row">错误原因 / 复习提示<input v-model="form.reason" maxlength="1000" placeholder="例如：没有先检查链表为空的情况" /></label>
     <label class="field note-form-row">教材<input list="known-books" v-model="form.textbook" maxlength="100" placeholder="选择已有教材或输入书名"></label><label class="field note-form-row">章节<input v-model="form.chapter" maxlength="100" placeholder="例如：第三章 树与二叉树"></label>
     <label class="field note-form-row">知识点<input v-model="form.knowledgePoint" maxlength="120" placeholder="例如：链表边界条件"></label>
     <label class="field note-form-row">标签（逗号分隔）<input v-model="form.tags" maxlength="500" placeholder="章节,知识点" /></label>
     <p v-if="localError||error" role="alert" class="form-error">{{localError||error}}</p>
     <div class="dialog-actions"><button type="button" class="sf-button secondary" @click="emit('close')">取消</button><button class="sf-button primary" type="submit" :disabled="imageBusy">保存记录</button></div>
   </form>
 </section></div>
</template>
<style>
.note-edit-dialog{width:min(840px,100%)}.note-writing-area{margin-top:20px;border:1px solid var(--line);border-radius:10px;overflow:hidden;min-width:0}.note-writing-toolbar{display:flex;justify-content:space-between;align-items:center;gap:12px;background:var(--surface-soft);border-bottom:1px solid var(--line);padding:10px 14px;flex-wrap:wrap}.note-template-tools{display:flex;align-items:center;gap:12px;min-width:0}.note-template-tools select{padding:8px 10px;border:1px solid var(--line);border-radius:6px;background:var(--surface);color:var(--ink);font-size:12px}.note-view-tabs{display:flex;gap:4px}.note-view-tabs button{padding:7px 11px;border:0;border-radius:5px;background:transparent;color:var(--muted);font-size:12px}.note-view-tabs button.active{background:var(--surface);color:var(--blue)}.note-section-tools{display:flex;align-items:center;flex-wrap:wrap;gap:12px;padding:8px 15px}.note-section-tools button{border:0;background:transparent;color:var(--blue);font-size:12px;padding:6px 0}.note-section-tools span{font-size:11px;color:var(--muted)}.note-body-field{margin:0;padding:0 15px 10px;font-size:12px;color:var(--muted)}.note-body-field textarea{margin-top:8px;background:var(--surface);font-size:14px;line-height:1.9;min-height:240px;box-sizing:border-box;width:100%}.note-writing-footer{display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;padding:10px 15px;border-top:1px solid var(--line);font-size:11px;color:var(--muted)}.note-document-preview{padding:24px;min-height:280px;background:var(--surface)}.note-document-preview>h3{font-size:22px;margin:0 0 24px;line-height:1.5;overflow-wrap:anywhere}@media(max-width:640px){.note-writing-toolbar{padding:10px;gap:6px}.note-template-tools{gap:8px;flex:1}.note-template-tools select{font-size:14px;min-height:40px;max-width:130px}.note-view-tabs button{min-height:36px}.note-section-tools{gap:12px;padding:8px 12px}.note-body-field{padding:0 12px 10px}.note-body-field textarea{font-size:16px}.note-document-preview{padding:18px}.note-document-preview>h3{font-size:20px}.note-writing-footer>span:last-child{display:none}}
</style>
<style>.note-image-actions{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:14px}.note-image-actions .setting-hint{flex:1 1 200px;margin:0}</style>
