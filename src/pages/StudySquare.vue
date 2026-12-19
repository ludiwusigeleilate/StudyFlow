<script setup>
import '../square.css';
import {ref,computed,watch,onBeforeUnmount,onMounted,nextTick} from 'vue';
import UserAvatar from '../components/UserAvatar.vue';
import AppIcon from '../components/AppIcon.vue';
import {publicShare,squareMetrics,squareDay} from '../lib/square.mjs';
const props=defineProps({state:{type:Object,required:true},cloudStatus:{type:Object,default:()=>({user:null})}});
const emit=defineEmits(['navigate']);
const userId=computed(()=>props.cloudStatus.user?.id||'');
const filter=ref('all'),items=ref([]),next=ref(null),hasMore=ref(false),loading=ref(false),busy=ref(false),error=ref(''),notice=ref('');
const requiresLogin=ref(false);
const serverDay=ref(squareDay()),checked=ref(false),totalDays=ref(0),streak=ref(0);
const composer=ref(null),body=ref(''),nickname=ref(''),shareAvatar=ref(false),shareMinutes=ref(false),shareCompleted=ref(false),requestId=ref('');
const blockTarget=ref(null),blockList=ref(null);
const report=ref(null),reason=ref('广告骚扰'),removeTarget=ref(null);
const openPost=ref(null),comments=ref([]),commentNext=ref(null),moreComments=ref(false),commentText=ref(''),commentKey=ref(''),commentsLoading=ref(false);
const editor=ref(null),panel=ref(null),returnFocus=ref(null);
let generation=0,disposed=false,foreground=true,refreshTimer=null,removeLifecycle=null;
const todaySummary=computed(()=>squareMetrics(props.state,serverDay.value));
const sharePreview=computed(()=>publicShare(props.state,{kind:composer.value||'progress',body:body.value,nickname:nickname.value,shareAvatar:shareAvatar.value,shareMinutes:shareMinutes.value,shareCompleted:shareCompleted.value,requestId:requestId.value},serverDay.value));
const tabs=[{id:'all',name:'发现动态'},{id:'checkin',name:'打卡动态'},{id:'mine',name:'我的发布'}];
const formatTime=value=>new Date(value).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Shanghai'});
function live(epoch,identity){return !disposed&&epoch===generation&&identity===userId.value;}
async function api(action,input={}){
 if(!userId.value)throw Error('登录后即可加入学习广场');
 if(!window.studyflowDesktop?.square)throw Error('当前版本未接入学习广场，请更新软件');
 const result=await window.studyflowDesktop.square({action,input,expectedUserId:userId.value});
 if(!result?.ok){requiresLogin.value=result?.requiresLogin===true;throw Error(result?.error||'广场请求未完成，请稍后重试');}
 requiresLogin.value=false;
 return result;
}
async function load(append=false){
 if(!userId.value||loading.value||busy.value)return;
 const epoch=generation,identity=userId.value;loading.value=true;error.value='';
 try{const result=await api('feed',{filter:filter.value,...(append&&next.value?{before:next.value}:{})});if(!live(epoch,identity))return;
  const found=Array.isArray(result.items)?result.items:[];
  items.value=append?[...items.value,...found.filter(p=>!items.value.some(old=>old.id===p.id))]:found;
  next.value=result.next;hasMore.value=!!result.hasMore;serverDay.value=result.today;checked.value=result.checked;totalDays.value=result.totalDays;streak.value=result.streak;
 }catch(e){if(live(epoch,identity))error.value=e.message;}finally{if(live(epoch,identity))loading.value=false;}
}
async function act(action,input,success){
 if(busy.value)return null;
 const epoch=generation,identity=userId.value;busy.value=true;error.value='';notice.value='';
 try{const result=await api(action,input);if(!live(epoch,identity))return null;await success?.(result);return result;}
 catch(e){if(live(epoch,identity))error.value=e.message;return null;}finally{if(live(epoch,identity))busy.value=false;}
}
function captureFocus(){returnFocus.value=document.activeElement;}
function closeDialog(){
 if(busy.value)return;composer.value=null;report.value=null;removeTarget.value=null;blockTarget.value=null;blockList.value=null;
 nextTick(()=>returnFocus.value?.focus?.());
}
function showComposer(kind){
 if(!userId.value){emit('navigate','account');return;}
 captureFocus();composer.value=kind;body.value=kind==='checkin'?'今天也在认真学习，继续向目标前进。':'';
 nickname.value=props.state.profile?.nickname||'学习同学';shareAvatar.value=false;shareMinutes.value=false;shareCompleted.value=false;requestId.value=crypto.randomUUID();
 error.value='';notice.value='';nextTick(()=>editor.value?.focus());
}
async function publish(){
 const result=await act('publish',sharePreview.value,result=>{
  composer.value=null;notice.value=result.alreadyChecked?'今天已经公开打卡，无需重复发布。':'已发布到学习广场。';
 });
 if(result)await load();
}
async function encourage(post){await act('like',{postId:post.id,liked:!post.liked},r=>{post.liked=r.liked;post.likes=r.likes;});}
async function loadComments(post,append=false){
 if(commentsLoading.value)return;const epoch=generation,identity=userId.value;commentsLoading.value=true;
 try{const result=await api('comments',{postId:post.id,...(append&&commentNext.value?{before:commentNext.value}:{})});if(!live(epoch,identity)||openPost.value!==post.id)return;
  comments.value=append?[...comments.value,...result.items.filter(c=>!comments.value.some(old=>old.id===c.id))]:result.items;
  commentNext.value=result.next;moreComments.value=result.hasMore;
 }catch(e){if(live(epoch,identity))error.value=e.message;}finally{if(live(epoch,identity))commentsLoading.value=false;}
}
function toggleComments(post){
 if(openPost.value===post.id){openPost.value=null;return;}
 if(commentsLoading.value)return;
 openPost.value=post.id;comments.value=[];commentText.value='';commentKey.value=crypto.randomUUID();commentNext.value=null;moreComments.value=false;loadComments(post);
}
async function sendComment(post){
 const result=await act('comment',{postId:post.id,requestId:commentKey.value,body:commentText.value,nickname:props.state.profile?.nickname||'学习同学',avatar:''},()=>{
  commentText.value='';commentKey.value=crypto.randomUUID();notice.value='评论已发布。';post.comments++;
 });if(result)await loadComments(post);
}
function askBlock(post){
 captureFocus();
 blockTarget.value={userId:post.userId,nickname:post.nickname};
}
async function manageBlocks(){
 captureFocus();
 await act('blocked',{},response=>{blockList.value=response.items||[];});
}
async function changeBlock(id,blocked){
 const result=await act('block',{userId:id,blocked,confirmed:true},()=>{
  blockTarget.value=null;
  if(blocked){
   items.value=items.value.filter(item=>item.userId!==id);
   openPost.value=null;
   comments.value=[];
  }else{
   blockList.value=blockList.value.filter(item=>item.userId!==id);
  }
  notice.value=blocked?'已屏蔽该用户。':'已解除屏蔽。';
 });
 if(result)await load();
}
function askReport(target,record){captureFocus();reason.value='广告骚扰';report.value={target,id:record.id};}
async function sendReport(){
 const target={...report.value};const result=await act('report',{...target,reason:reason.value},()=>{
  report.value=null;notice.value='已提交举报，这条内容已从你的视图隐藏。';
  if(target.target==='post')items.value=items.value.filter(p=>p.id!==target.id);
  else{comments.value=comments.value.filter(c=>c.id!==target.id);const p=items.value.find(p=>p.id===openPost.value);if(p)p.comments=Math.max(0,p.comments-1);}
 });if(result)returnFocus.value?.focus?.();
}
function askDelete(target,record){captureFocus();removeTarget.value={target,id:record.id};}
async function deleteContent(){
 const target={...removeTarget.value};await act('delete',target,()=>{removeTarget.value=null;notice.value='已删除。';
  if(target.target==='post')items.value=items.value.filter(p=>p.id!==target.id);
  else{comments.value=comments.value.filter(c=>c.id!==target.id);const p=items.value.find(p=>p.id===openPost.value);if(p)p.comments=Math.max(0,p.comments-1);}
 });
}
function keys(event){
 if(event.isComposing||event.keyCode===229)return;
 if(!composer.value&&!report.value&&!removeTarget.value&&!blockTarget.value&&!blockList.value)return;
 if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){event.preventDefault();event.stopImmediatePropagation();return;}
 if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();closeDialog();return;}
 if(event.key==='Tab'&&panel.value){const list=[...panel.value.querySelectorAll('button,input,textarea,select,[tabindex="0"]')].filter(el=>!el.disabled&&el.offsetParent!==null);if(!list.length)return;const first=list[0],last=list.at(-1);if(event.shiftKey&&(document.activeElement===first||!panel.value.contains(document.activeElement))){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}
}
watch([composer,report,removeTarget,blockTarget,blockList],()=>nextTick(()=>{if(!composer.value)panel.value?.querySelector('button,input,select')?.focus();}));
watch([userId,filter],()=>{generation++;items.value=[];next.value=null;hasMore.value=false;error.value='';notice.value='';loading.value=false;busy.value=false;commentsLoading.value=false;composer.value=null;report.value=null;removeTarget.value=null;blockTarget.value=null;blockList.value=null;openPost.value=null;comments.value=[];checked.value=false;totalDays.value=0;streak.value=0;load();},{immediate:true});
function visibleRefresh(){if(foreground&&!document.hidden&&!composer.value&&!report.value&&!removeTarget.value&&!blockTarget.value&&!blockList.value&&!openPost.value&&!busy.value&&!loading.value&&(document.querySelector('.content-container')?.scrollTop||0)<80)load();}
onMounted(()=>{window.addEventListener('keydown',keys,true);document.addEventListener('visibilitychange',visibleRefresh);refreshTimer=setInterval(visibleRefresh,60000);removeLifecycle=window.studyflowDesktop?.onLifecycle?.(active=>{foreground=active;if(active)visibleRefresh();});});
onBeforeUnmount(()=>{disposed=true;generation++;clearInterval(refreshTimer);removeLifecycle?.();window.removeEventListener('keydown',keys,true);document.removeEventListener('visibilitychange',visibleRefresh);});
</script>

<template>
 <div class="native-page square-page">
  <header class="native-heading square-heading"><div><div class="eyebrow">一起学习 / 记录成长</div><h1>学习广场</h1><p class="subtle">分享一点进步，也为认真学习的人鼓励。</p></div><button v-if="userId" class="sf-button primary" @click="showComposer('progress')" :disabled="busy"><AppIcon name="plus"/>分享进度</button></header>
  <section v-if="!userId" class="sf-panel square-welcome"><AppIcon name="square"/><h2>加入一起前进的学习伙伴</h2><p>登录后，可以发布进度、公开打卡和交流学习方法。个人任务、笔记与专注记录默认只对自己可见。</p><button class="sf-button primary" @click="emit('navigate','account')">登录后进入广场</button><small>原有个人打卡继续保留，公开打卡需要你主动发布。</small></section>
  <template v-else>
   <div v-if="error" class="square-message error" role="alert">{{error}}<button v-if="requiresLogin" class="link-button" @click="emit('navigate','account')">重新登录</button><button v-else class="link-button" :disabled="busy||loading" @click="load()">重新加载</button></div>
   <p v-if="notice" class="square-message" role="status">{{notice}}</p>
   <div class="square-layout">
    <section class="square-feed" aria-label="学习动态">
     <nav class="square-tabs" aria-label="广场筛选"><button v-for="tab in tabs" :key="tab.id" :aria-current="filter===tab.id?'page':undefined" :class="{active:filter===tab.id}" :disabled="busy||loading" @click="filter=tab.id">{{tab.name}}</button><button class="square-refresh" :disabled="busy||loading" @click="load()">{{loading?'加载中…':'刷新'}}</button></nav>
     <p class="square-empty" v-if="loading&&!items.length" role="status">正在加载学习动态…</p>
     <section v-if="!loading&&!items.length&&!error" class="sf-panel square-empty"><h2>{{filter==='mine'?'还没有发布动态':'这里还没有动态'}}</h2><p>{{filter==='mine'?'记录今天的一点进步吧。':'从你的第一条学习分享开始。'}}</p><button class="sf-button secondary" @click="showComposer('progress')">分享我的进度</button></section>
     <article v-for="post in items" :key="post.id" class="sf-panel square-post" :aria-label="`${post.nickname}的学习动态`">
      <header class="square-post-header"><UserAvatar :src="post.avatar" :name="post.nickname" :size="40"/><div class="square-author"><strong>{{post.nickname}}</strong><time>{{formatTime(post.createdAt)}} · {{post.kind==='checkin'?'公开打卡':'学习分享'}}</time></div><span v-if="post.userId===userId" class="soft-pill">公开</span><span v-if="post.status==='hidden'" class="soft-pill">已被隐藏</span><details class="square-options"><summary aria-label="动态操作">•••</summary><div><button v-if="post.userId===userId" @click="askDelete('post',post)">删除动态</button><template v-else><button @click="askReport('post',post)">举报内容</button><button :disabled="busy||loading" @click="askBlock(post)">屏蔽这位同学</button></template></div></details></header>
      <p class="square-body">{{post.body}}</p>
      <div class="square-metrics" v-if="post.metrics?.minutes!==undefined||post.metrics?.completed!==undefined"><span v-if="post.metrics.minutes!==undefined"><strong>{{post.metrics.minutes}}</strong> 分钟专注</span><span v-if="post.metrics.completed!==undefined"><strong>{{post.metrics.completed}}</strong> 项今日任务完成</span><small>用户分享的学习摘要</small></div>
      <footer class="square-post-actions"><button :class="{active:post.liked}" :aria-pressed="post.liked" :disabled="busy||post.status!=='published'" @click="encourage(post)"><AppIcon name="heart"/>{{post.liked?'已鼓励':'鼓励'}}<span>{{post.likes||0}}</span></button><button :aria-expanded="openPost===post.id" :disabled="post.status!=='published'" @click="toggleComments(post)"><AppIcon name="ai"/>评论<span>{{post.comments||0}}</span></button></footer>
      <section v-if="openPost===post.id" class="square-comments" aria-label="动态评论"><h3>最新评论</h3><p v-if="commentsLoading" class="subtle" role="status">正在加载评论…</p><p v-else-if="!comments.length" class="subtle">留下第一句鼓励吧。</p><article v-for="comment in comments" :key="comment.id" class="square-comment"><UserAvatar :src="comment.avatar" :name="comment.nickname" :size="28"/><div><strong>{{comment.nickname}}</strong><p>{{comment.body}}</p><time>{{formatTime(comment.createdAt)}}</time><button v-if="comment.userId===userId" class="link-button" :disabled="busy" @click="askDelete('comment',comment)">删除</button><button v-else class="link-button" :disabled="busy" @click="askReport('comment',comment)">举报</button></div></article><button v-if="moreComments" class="link-button" :disabled="commentsLoading" @click="loadComments(post,true)">加载更早的评论</button><form class="square-comment-form" @submit.prevent="sendComment(post)"><label class="native-field">写评论<textarea v-model="commentText" maxlength="200" rows="2" placeholder="交流方法，彼此鼓励。" required/></label><p class="setting-hint">以「{{state.profile?.nickname||'学习同学'}}」公开评论，头像不附带。</p><button class="sf-button secondary" :disabled="busy||!commentText.trim()">发布评论</button></form></section>
     </article>
     <button v-if="hasMore" class="sf-button secondary square-load-more" :disabled="loading||busy" @click="load(true)">{{loading?'加载中…':'加载更多动态'}}</button>
    </section>
     <aside class="square-aside"><section class="sf-panel square-checkin"><span class="eyebrow">我的公开打卡</span><h2>{{checked?'今天也向前了一步':'今天，继续向前'}}</h2><p class="subtle">{{serverDay}} · 北京时间</p><div class="square-checkin-numbers"><div><strong>{{streak}}</strong><span>连续打卡</span></div><div><strong>{{totalDays}}</strong><span>累计天数</span></div></div><button class="sf-button primary" :disabled="busy||checked||loading" @click="showComposer('checkin')">{{checked?'今日已公开打卡':'记录今日打卡'}}</button><p class="setting-hint">每天一次，发布前选择分享内容。删除动态保留当天的打卡记录。</p></section><section class="sf-panel square-about"><h3>按自己的节奏前进</h3><button class="link-button" :disabled="busy||loading" @click="manageBlocks">管理屏蔽名单</button><p>分享方法、复盘与小进步，不用比较学习时长。</p><p>公开范围仅包含发布预览中的内容。任务名称、笔记、账号邮箱和完整学习数据不会自动公开。</p><p>不发布广告、他人隐私或不当内容。举报后该内容对你隐藏，由运营者进一步处理。</p></section></aside>
   </div>
  </template>
  <Teleport to="body"><div v-if="composer||report||removeTarget||blockTarget||blockList" class="modal-overlay square-modal" :class="{'square-dark':state.theme==='dark'}" @click.self="closeDialog"><section ref="panel" class="square-dialog" role="dialog" aria-modal="true" aria-labelledby="square-dialog-title" :aria-busy="busy">
   <header class="dialog-title"><h2 id="square-dialog-title">{{composer?(composer==='checkin'?'公开今日打卡':'分享学习进度'):blockTarget?'屏蔽这位同学？':blockList?'屏蔽名单':report?'举报内容':'删除这条内容？'}}</h2><button class="icon-button" :disabled="busy" aria-label="关闭广场弹窗" @click="closeDialog">×</button></header>
   <p v-if="error" class="square-message error" role="alert">{{error}}</p>
   <form v-if="composer" @submit.prevent="publish"><label class="native-field">公开昵称<input v-model="nickname" maxlength="24" required autocomplete="off"></label><label class="native-field">分享内容<textarea ref="editor" v-model="body" maxlength="600" rows="4" required placeholder="今天完成了什么，有什么新收获？"/></label><small class="square-count">{{body.length}} / 600</small><fieldset class="square-share-fields"><legend>选择附带的信息（可不选）</legend><label><input v-model="shareMinutes" type="checkbox">今日专注 {{todaySummary.minutes}} 分钟</label><label><input v-model="shareCompleted" type="checkbox">今日任务完成 {{todaySummary.completed}} 项</label><label v-if="state.profile?.avatar"><input v-model="shareAvatar" type="checkbox">公开我的头像</label></fieldset><section class="square-preview" aria-label="发布预览"><small>公开 · 发布预览</small><div class="square-preview-author"><UserAvatar :src="sharePreview.avatar" :name="nickname" :size="32"/><strong>{{nickname||'公开昵称'}}</strong><span v-if="composer==='checkin'" class="soft-pill">今日打卡</span></div><p class="square-body">{{body||'填写后在这里预览'}}</p><div class="square-metrics"><span v-if="shareMinutes">{{todaySummary.minutes}} 分钟专注</span><span v-if="shareCompleted">{{todaySummary.completed}} 项今日任务完成</span></div></section><p class="setting-hint">发布后可自行删除。不会附带任务详情、笔记、邮箱或完整学习记录。</p><div class="dialog-actions"><button type="button" class="sf-button secondary" :disabled="busy" @click="closeDialog">取消</button><button class="sf-button primary" :disabled="busy||!body.trim()||!nickname.trim()">{{busy?'正在发布…':composer==='checkin'?'确认公开打卡':'确认发布'}}</button></div></form>
   <template v-else-if="blockTarget">
    <p>屏蔽「{{blockTarget.nickname}}」后，双方将看不到彼此的动态和评论。已有好友关系会解除，解除屏蔽后需重新添加。</p>
    <div class="dialog-actions"><button class="sf-button secondary" :disabled="busy" @click="closeDialog">取消</button>
    <button class="sf-button danger" :disabled="busy" @click="changeBlock(blockTarget.userId,true)">确认屏蔽</button></div>
   </template>
   <template v-else-if="blockList">
    <p v-if="!blockList.length">暂时没有屏蔽的用户。</p>
    <div class="settings-row" v-for="person in blockList" :key="person.userId">
     <span>{{person.nickname}}</span><button class="sf-button secondary" :disabled="busy||loading" @click="changeBlock(person.userId,false)">解除屏蔽</button>
    </div>
   </template>
   <template v-else-if="report"><p>举报后，这条内容会从你的视图隐藏，并进入运营者的待处理列表。</p><label class="native-field">举报原因<select v-model="reason"><option v-for="option in ['广告骚扰','不当内容','泄露隐私','其他']" :key="option">{{option}}</option></select></label><div class="dialog-actions"><button class="sf-button secondary" :disabled="busy" @click="closeDialog">取消</button><button class="sf-button primary" :disabled="busy" @click="sendReport">提交举报</button></div></template>
   <template v-else-if="removeTarget"><p>删除后不可恢复。{{removeTarget.target==='post'?'这条动态下的评论会一并删除；公开打卡天数仍然保留。':''}}</p><div class="dialog-actions"><button class="sf-button secondary" :disabled="busy" @click="closeDialog">取消</button><button class="sf-button danger" :disabled="busy" @click="deleteContent">确认删除</button></div></template>
  </section></div></Teleport>
 </div>
</template>
