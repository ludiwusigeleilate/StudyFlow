<script setup>
import {computed,ref,watch} from 'vue';
import {bookTaskProgress,editableLearningProfile,serializeLearningProfile} from '../lib/learning-profile.mjs';
import {useToday} from '../lib/day-clock.mjs';
const props=defineProps({value:Object,tasks:{type:Array,default:()=>[]},subjects:{type:Array,default:()=>['数学','英语','政治','408']}});const emit=defineEmits(['save']);
const editing=ref(false),saving=ref(false),error=ref(''),notice=ref(''),clearConfirm=ref(false),draft=ref({}),baseline=ref('');
const quick=ref(null),today=useToday();
const profile=computed(()=>editableLearningProfile(props.value));
const populated=computed(()=>profile.value.courses.length>0||Object.values(profile.value).some(value=>typeof value==='string'&&value.trim()));
const taskLookup=computed(()=>new Map(props.tasks.map(task=>[task.id,task])));
const courseCards=computed(()=>profile.value.courses.map(course=>({...course,books:course.books.map(book=>({...book,...bookTaskProgress(book,taskLookup.value)}))})));
const availableTasks=computed(()=>{
 const course=profile.value.courses[quick.value?.courseIndex];
 if(!course||quick.value?.mode!=='task')return [];
 const linked=new Set(profile.value.courses.flatMap(item=>item.books.flatMap(book=>(book.chapterTasks||[]).map(link=>link.taskId))));
 const now=Date.parse(today.value);
 const distance=task=>Math.abs(Date.parse(task.due)-now);
 return props.tasks.filter(task=>task.subject===course.subject&&!linked.has(task.id))
   .sort((a,b)=>distance(a)-distance(b)||a.due.localeCompare(b.due));
});
const scoreDifference=computed(()=>{
 const {score,courses}=profile.value;
 if(!/^\d{1,3}$/.test(score)||!courses.length||!courses.every(course=>/^\d{1,3}$/.test(course.targetScore)))return 0;
 return Number(score)-courses.reduce((total,course)=>total+Number(course.targetScore),0);
});
watch(()=>props.value,value=>{if(!editing.value)draft.value=editableLearningProfile(value||{});},{immediate:true,deep:true});
function edit(){draft.value=editableLearningProfile(props.value||{});baseline.value=JSON.stringify(props.value||{});editing.value=true;quick.value=null;notice.value='';error.value='';}
function cancel(){editing.value=false;draft.value=editableLearningProfile(props.value||{});error.value='';clearConfirm.value=false;}
function addCourse(){if(draft.value.courses.length<12)draft.value.courses.push({subject:props.subjects.find(s=>!draft.value.courses.some(c=>c.subject===s))||props.subjects[0]||'专业课',level:'待评估',targetScore:'',books:[{title:'',chapter:'',practice:'',weakness:''}],weakness:''});}
function openBook(courseIndex,bookIndex,mode){
 const book=profile.value.courses[courseIndex]?.books[bookIndex];
 if(!book||saving.value)return;
 notice.value='';error.value='';
 quick.value={courseIndex,bookIndex,mode,chapter:mode==='progress'?book.chapter:'',date:today.value,minutes:30,useExisting:false,taskId:'',baseline:JSON.stringify(props.value||{})};
}
function saveBook(){
 const entry=quick.value;
 if(!entry||saving.value)return;
 const updated=editableLearningProfile(props.value);
 const book=updated.courses[entry.courseIndex]?.books[entry.bookIndex];
 if(!book||JSON.stringify(props.value||{})!==entry.baseline){error.value='档案已更新，请重新打开教材后编辑。';return;}
 let payload;
 if(entry.mode==='progress'){
  book.chapter=entry.chapter;payload={value:serializeLearningProfile(updated)};
 }else{
  if(!entry.chapter.trim()){error.value='请填写要学习的章节。';return;}
  payload={chapterTask:entry};
 }
 saving.value=true;error.value='';
 emit('save',{...payload,baseline:entry.baseline,done:result=>{
  saving.value=false;
  if(result?.error){error.value=result.error;return;}
  quick.value=null;notice.value=entry.mode==='progress'?'教材进度已保存':entry.useExisting?'章节已关联已有任务':'章节任务已加入计划';
 }});
}
function save(clear=false){
 if(saving.value)return;
 if(editing.value&&JSON.stringify(props.value||{})!==baseline.value){error.value='档案已在其他位置更新，请取消后重新编辑，避免覆盖新资料。';return;}
 if(!clear&&draft.value.score&&!/^\d{1,3}$/.test(draft.value.score)){error.value='目标分数请填写1–3位数字，或留空。';return;}
 if(!clear&&draft.value.courses.some(course=>course.targetScore&&!/^\d{1,3}$/.test(course.targetScore))){error.value='各科目标分数请填写1–3位数字，或留空。';return;}
 saving.value=true;error.value='';emit('save',{value:clear?{}:serializeLearningProfile(draft.value),done:result=>{saving.value=false;if(result?.error){error.value=result.error;return;}editing.value=false;clearConfirm.value=false;notice.value=clear?'学习档案已清空':'学习档案已保存';}});
}
</script>
<template><section class="learning-profile">
 <div class="profile-introduction"><div><h3>报考目标与各科进度</h3><p class="setting-hint">可以先填正在学的科目，再慢慢补充其他资料。</p></div><button v-if="!editing" class="sf-button secondary" :disabled="saving" @click="edit">{{populated?'编辑学习档案':'建立学习档案'}}</button></div>
 <div v-if="!editing" class="profile-course-list">
   <div class="profile-goal-summary"><strong>{{[profile.school,profile.major,profile.score&&'目标 '+profile.score+' 分'].filter(Boolean).join(' · ')||'报考目标待填写'}}</strong><p v-if="scoreDifference" class="setting-hint">各科目标合计比总目标{{scoreDifference>0?'少':'多'}} {{Math.abs(scoreDifference)}} 分。</p></div>
   <p v-if="!courseCards.length" class="setting-hint">添加科目和教材后，可以从教材创建章节任务。</p>
   <details v-for="(course,courseIndex) in courseCards" :key="courseIndex" class="profile-course">
     <summary><strong>{{course.subject}}</strong><span>{{course.targetScore?'目标 '+course.targetScore+' 分 · ':''}}{{course.books.filter(book=>book.title).length}} 本教材</span></summary>
     <p v-if="course.level||course.weakness" class="setting-hint">{{[course.level,course.weakness].filter(Boolean).join(' · ')}}</p>
     <p v-if="!course.books.length" class="setting-hint">这科还没添加教材。</p>
     <section v-for="(book,bookIndex) in course.books" :key="bookIndex" class="profile-book">
       <strong>{{book.title||'未命名教材'}}</strong>
       <p v-if="book.completed.length" class="profile-book-progress">已完成 {{book.completed.length}} 个关联章节 · {{book.completed.slice(-3).join('、')}}</p>
       <p v-if="book.chapter" class="setting-hint profile-book-progress">手动进度备注：{{book.chapter}}</p>
       <p v-if="book.pending.length" class="setting-hint">待学习：{{book.pending.slice(0,3).join('、')}}</p>
       <details v-if="book.practice||book.weakness" class="profile-extra"><summary>练习与薄弱点</summary><p v-if="book.practice">{{book.practice}}</p><p v-if="book.weakness">{{book.weakness}}</p></details>
       <div class="settings-actions"><button type="button" class="link-button" :disabled="saving" @click="openBook(courseIndex,bookIndex,'progress')">更新进度</button><button v-if="book.title" type="button" class="link-button" :disabled="saving" @click="openBook(courseIndex,bookIndex,'task')">关联章节任务</button></div>
       <form v-if="quick?.courseIndex===courseIndex&&quick?.bookIndex===bookIndex" class="profile-quick-edit" @submit.prevent="saveBook">
         <label v-if="quick.mode==='progress'" class="native-field">当前章节与进度<textarea v-model="quick.chapter" rows="2" maxlength="250" :disabled="saving"/></label>
         <template v-else>
           <label class="native-field">章节名称<input v-model="quick.chapter" maxlength="100" required :disabled="saving" placeholder="例如：第 3 章第 2 节"></label>
           <label v-if="availableTasks.length" class="native-check"><input v-model="quick.useExisting" type="checkbox" :disabled="saving">关联已有任务</label>
           <label v-if="quick.useExisting" class="native-field">同科目近期任务<select v-model="quick.taskId" required :disabled="saving"><option value="" disabled>选择一项任务</option><option v-for="task in availableTasks" :key="task.id" :value="task.id">{{task.due}} · {{task.title}}{{task.done?'（已完成）':''}}</option></select></label>
           <div v-else class="profile-field-grid"><label class="native-field">计划日期<input v-model="quick.date" type="date" :min="today" required :disabled="saving"></label><label class="native-field">预计分钟<input v-model.number="quick.minutes" type="number" min="5" max="600" required :disabled="saving"></label></div>
           <p class="setting-hint">在计划里标记完成后，这里会自动显示该章节已完成。</p>
         </template>
         <div class="settings-actions"><button class="sf-button primary" :disabled="saving">{{quick.mode==='progress'?'保存进度':quick.useExisting?'确认关联':'加入计划'}}</button><button type="button" class="link-button" :disabled="saving" @click="quick=null;error=''">取消</button></div>
       </form>
     </section>
   </details>
 </div>
 <form v-else class="profile-editor-form" @submit.prevent="save()"><fieldset :disabled="saving"><section class="profile-form-section"><header><span>01</span><div><h4>想去哪里</h4><p>明确目标，也可以先留空，之后逐步补充。</p></div></header><div class="profile-field-grid"><label class="native-field">目标院校<input v-model="draft.school" maxlength="80" placeholder="例如：华南理工大学"></label><label class="native-field">报考专业<input v-model="draft.major" maxlength="80" placeholder="例如：计算机技术 · 专硕"></label><label class="native-field">目标总分<input v-model="draft.score" inputmode="numeric" maxlength="3" placeholder="例如：380"></label><label class="native-field">目标补充<input v-model="draft.target" maxlength="800" placeholder="研究方向、院校待定或其他目标"></label></div></section>
 <section class="profile-form-section"><header><span>02</span><div><h4>每一科，走到了哪里</h4><p>按科目填写教材与章节，不必一次把所有内容填完。</p></div></header><details v-for="(course,index) in draft.courses" :key="index" class="profile-course" :open="index===draft.courses.length-1"><summary><strong>{{course.subject||'科目 '+(index+1)}}</strong><span>{{course.targetScore?'目标 '+course.targetScore+' 分':''}}</span></summary><div class="profile-course-heading"><button type="button" class="link-button" :aria-label="'移除档案科目 '+(index+1)" @click="draft.courses.splice(index,1)">移除</button></div><div class="profile-field-grid"><label class="native-field">科目<select v-model="course.subject"><option v-for="subject in [...new Set([...subjects,course.subject])]" :key="subject">{{subject}}</option></select></label><label class="native-field">目前基础<select v-model="course.level"><option>待评估</option><option>刚开始</option><option>基础学习中</option><option>强化中</option><option>真题训练中</option><option>考前巩固</option></select></label><label class="native-field">该科目标分数<input v-model="course.targetScore" inputmode="numeric" maxlength="3" placeholder="例如：数学120，英语75"></label></div><section v-for="(book,bookIndex) in course.books" :key="bookIndex" class="profile-book"><div class="profile-course-heading"><strong>教材 / 课程 {{bookIndex+1}}</strong><button type="button" class="link-button" @click="course.books.splice(bookIndex,1)">移除这本教材</button></div><label class="native-field">教材或课程<input v-model="book.title" maxlength="100" placeholder="教材名称、版本或课程名称"></label><label class="native-field">当前章节与进度<textarea v-model="book.chapter" rows="2" maxlength="250" placeholder="可逐行填写：第一章已完成；第二章学到2.3节；第三章未开始"></textarea></label><details class="profile-extra"><summary>练习与薄弱点</summary><label class="native-field">练习与复习进度<input v-model="book.practice" maxlength="250" placeholder="例如：第二章习题完成一半，错题尚未复盘"></label><label class="native-field">这本教材的薄弱点<input v-model="book.weakness" maxlength="150" placeholder="例如：证明题缺少思路"></label></details></section><button type="button" class="link-button" :disabled="course.books.length>=20" @click="course.books.push({title:'',chapter:'',practice:'',weakness:''})">＋ 添加教材或课程</button><label class="native-field">这科最需要帮助的地方<input v-model="course.weakness" maxlength="150" placeholder="例如：极限计算容易漏条件，阅读速度偏慢"></label></details><button class="sf-button secondary" type="button" :disabled="draft.courses.length>=12" @click="addCourse">＋ 添加科目档案</button></section>
 <details class="profile-extra"><summary>其他资料与历史备注</summary><label class="native-field">正在使用的教材<textarea v-model="draft.materials" rows="2" maxlength="800" placeholder="补充尚未归到某一科的资料"></textarea></label><label class="native-field">原有进度备注<textarea v-model="draft.progress" rows="2" maxlength="800"></textarea></label><label class="native-field">其他薄弱点<textarea v-model="draft.weaknesses" rows="2" maxlength="800"></textarea></label></details>
 <section class="profile-form-section"><header><span>03</span><div><h4>找到适合你的节奏</h4><p>固定课程会参与安排；这里填写偏好，不会直接改动课表。</p></div></header><label class="native-field">学习时间与偏好<textarea v-model="draft.preferences" rows="3" maxlength="800" placeholder="例如：工作日晚上学习，周末下午有课；数学适合放在上午，每次专注约45分钟。"></textarea></label><button v-if="draft.preferences" type="button" class="link-button" @click="draft.preferences=''">清空偏好</button><p>保存后，小砚会以新的偏好为准。清空不影响已安排的任务。</p></section>
 <div class="profile-save-bar"><button class="sf-button primary" type="submit">{{saving?'正在保存…':'保存学习档案'}}</button><button class="sf-button secondary" type="button" @click="cancel">取消编辑</button></div></fieldset></form>
 <p v-if="notice" class="good-status" role="status">{{notice}}</p><p v-if="error" class="form-error" role="alert">{{error}}</p><div v-if="populated&&!editing" class="profile-clear"><button class="link-button" @click="clearConfirm=!clearConfirm">清空档案</button><span v-if="clearConfirm">只清空档案，任务与课表保留。<button class="link-button" :disabled="saving" @click="save(true)">确认清空</button></span></div>
 <p class="setting-hint">小砚每轮都会读取这份档案，用于个性化建议；保存后可随时修正。</p>
</section></template>
<style scoped>
.learning-profile{margin-top:16px;}
.profile-course-list{display:grid;gap:10px;}
.profile-goal-summary{border:1px solid var(--line);border-radius:12px;padding:12px;background:var(--surface-soft);}
.profile-goal-summary p{margin:6px 0 0;}
.profile-course>summary{display:flex;justify-content:space-between;align-items:center;gap:10px;cursor:pointer;}
.profile-course>summary strong::before{content:'▸';margin-right:8px;color:var(--muted);}
.profile-course[open]>summary strong::before{content:'▾';}
.profile-course>summary span{font-size:12px;color:var(--muted);}
.profile-book-progress{white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0;}
.profile-quick-edit{display:grid;gap:8px;padding-top:10px;margin-top:10px;border-top:1px solid var(--line);}
</style>
