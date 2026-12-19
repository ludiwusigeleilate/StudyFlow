import {Capacitor,CapacitorHttp,registerPlugin} from '@capacitor/core';
import {App} from '@capacitor/app';
import {LocalNotifications} from '@capacitor/local-notifications';
import {Filesystem,Directory,Encoding} from '@capacitor/filesystem';
import {Share} from '@capacitor/share';
import {Keyboard} from '@capacitor/keyboard';
import {StatusBar,Style} from '@capacitor/status-bar';
import {createMobileBridge} from './bridge.mjs';
import {nativeStorage,previewStorage} from './storage.mjs';
import {localDay} from '../lib/planner.mjs';
import {scheduledTaskReminders} from '../lib/task-reminders.mjs';
import {focusElapsedSeconds,focusTargetSeconds} from '../lib/focus-core.mjs';
import {requestHomeWidget} from './widget.mjs';
import configuration from '../../cloud/studyflow-cloud.json';
const Native=registerPlugin('StudyFlowNative');
export async function installMobileRuntime(){
 const native=Capacitor.isNativePlatform();
 const storage=native?nativeStorage(Native):await previewStorage();
 async function fetchImpl(url,options={}){
  if(!native)return fetch(url,options);
  if(options.signal?.aborted)throw options.signal.reason;
  const response=await CapacitorHttp.request({url,method:options.method||'GET',headers:options.headers||{},data:options.body?JSON.parse(options.body):undefined,responseType:'text',connectTimeout:25000,readTimeout:30000,disableRedirects:true});
  if(options.signal?.aborted)throw options.signal.reason;
  const raw=typeof response.data==='string'?response.data:JSON.stringify(response.data??null);
  return {ok:response.status>=200&&response.status<300,status:response.status,text:async()=>raw,json:async()=>JSON.parse(raw)};
 }
 let bridge;
 async function granted(request=false){
  if(!native)return false;
  const permission=await (request?LocalNotifications.requestPermissions():LocalNotifications.checkPermissions());return permission.display==='granted';
 }
 async function reminder(input){
  if(!native)return {ok:true};
  const pending=await LocalNotifications.getPending();const existing=pending.notifications.filter(n=>(n.id>=1000&&n.id<1014)||(n.id>=3000&&n.id<3100)||(n.id>=4000&&n.id<9000));
  if(existing.length)await LocalNotifications.cancel({notifications:existing.map(n=>({id:n.id}))});
  if(!await granted())return {ok:true,permission:'not-granted'};
  const [hour,minute]=String(input.time||'10:00').split(':').map(Number);if(!Number.isInteger(hour)||hour<0||hour>23||!Number.isInteger(minute)||minute<0||minute>59)return {ok:false,error:'提醒时间无效'};
  const notifications=[];
  if(input?.enabled)for(let i=0;i<14;i++){
   const date=new Date();date.setDate(date.getDate()+i);date.setHours(hour,minute,0,0);if(date.getTime()<=Date.now())continue;
   const day=localDay(date),count=(input.taskSchedule||[]).filter(t=>t.due<=day).length;
   if(count)notifications.push({id:1000+i,title:'StudyFlow · 今日学习',body:`有 ${count} 项待办，打开查看学习计划。`,schedule:{at:date,allowWhileIdle:false},extra:{page:'home'}});
  }
  if(input?.enabled)for(const item of scheduledTaskReminders(input))notifications.push({id:item.id,title:'StudyFlow · 任务提醒',body:item.title,schedule:{at:item.at,allowWhileIdle:false},extra:{page:'task',taskId:item.taskId,workspaceId:input.workspaceId}});
  for(const [index,event] of (input?.events||[]).filter(event=>!event.done).slice(0,500).entries()){
   const at=new Date(`${event.date}T${event.time}:00`).getTime()-Number(event.minutesBefore||0)*60000;if(!Number.isFinite(at)||at<=Date.now())continue;
   const notification={id:4000+index,title:'StudyFlow · 日历事件',body:event.title,schedule:{at:new Date(at),allowWhileIdle:false},extra:{page:'calendar',eventId:event.id}};
   if(event.sound===false)notification.sound=null;
   notifications.push(notification);
  }
  if(notifications.length)await LocalNotifications.schedule({notifications});return {ok:true};
 }
 let focusSignature='';
 async function focus(state){
  if(!native)return;
  const draft=state.focusDraft||{},signature=JSON.stringify([draft.status,draft.mode,draft.taskId,draft.segments,draft.activeStart]);
  if(signature===focusSignature)return;focusSignature=signature;
  await LocalNotifications.cancel({notifications:[{id:2001}]});
  const target=focusTargetSeconds(draft,state.tasks?.find(task=>task.id===draft.taskId));
  if(draft.status==='running'&&target&&await granted()){
   const seconds=Math.max(1,target-focusElapsedSeconds(draft));
   await LocalNotifications.schedule({notifications:[{id:2001,title:'StudyFlow · 专注完成',body:'计时已结束，打开应用查看学习记录。',schedule:{at:new Date(Date.now()+seconds*1000)},sound:null,extra:{page:'focus'}}]});
  }
 }
 // Cancel and reschedule as a single ordered operation across rapid edits.
 let notificationsReady=Promise.resolve();
 const effects={reminder:input=>{
   const run=notificationsReady.then(()=>reminder(input));
   notificationsReady=run.catch(()=>{});
   return run;
 },
  focusNotify:async type=>{
   // Pomodoro already has a scheduled native notification (id 2001).
   if(type==='pomodoro-done')return {ok:true};
   if(type!=='break-done')return {ok:false,error:'不支持的专注提醒'};
   if(!await granted())return {ok:false,error:'请在系统设置中允许通知'};
   await LocalNotifications.schedule({notifications:[{id:2002,title:'StudyFlow · 休息结束',body:'休息结束，可以开始下一段学习。',schedule:{at:new Date(Date.now()+1000)},sound:null,extra:{page:'focus'}}]});
   return {ok:true};
  },
  previewReminder:async()=>{if(!await granted(true))return {ok:false,error:'请在系统设置中允许通知'};await LocalNotifications.schedule({notifications:[{id:900,title:'StudyFlow',body:'学习提醒已开启',schedule:{at:new Date(Date.now()+1500)}}]});return {ok:true};},
  widget:async(state,workspaceId)=>{
   if(!native)return;
   const examEnabled=state.settings?.examToolsEnabled===true;
   const summary={workspaceId,examDate:examEnabled?state.examDate||'':'',examDateEstimated:examEnabled&&state.examDateEstimated===true,savedAt:Date.now(),pendingTasks:state.tasks.filter(t=>!t.done).map(t=>({id:t.id,title:t.title,subject:t.subject,due:t.due})).sort((a,b)=>a.due.localeCompare(b.due)).slice(0,60)};
   try{await Native.widget({summary:JSON.stringify(summary)});}catch{/* A widget capability must never prevent local study persistence. */}
   try{await focus(state);}catch{/* Notification failures must not fail a saved study record. */}
  },
  widgetHelp:()=>requestHomeWidget(native?Native:null),
  widgetStatus:()=>Capacitor.getPlatform()==='android'?Native.widgetStatus():Promise.resolve(null),
  widgetHome:async()=>{
   if(Capacitor.getPlatform()!=='android')return {ok:false};
   await Native.openHomeScreen();return {ok:true};
  },
  exportBackup:async content=>{
   if(!native){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type:'application/json'}));a.download=`StudyFlow_Backup_${localDay()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);return {ok:true};}
   const name=`StudyFlow_Backup_${localDay()}.json`;
   await Filesystem.writeFile({path:name,data:content,directory:Directory.Cache,encoding:Encoding.UTF8});
   const file=await Filesystem.getUri({path:name,directory:Directory.Cache});await Share.share({title:'StudyFlow 学习备份',url:file.uri,dialogTitle:'保存学习备份'});return {ok:true};
  }
 };
 bridge=await createMobileBridge({storage,fetchImpl,configuration,fixedConfiguration:true,effects,recoveryAuthFactory:cfg=>({resetPasswordForEmail:async email=>{const {default:cloudbase}=await import('@cloudbase/js-sdk');return cloudbase.init({env:cfg.envId,accessKey:cfg.anonKey}).auth().resetPasswordForEmail(email);}})});
 bridge.requestNotificationPermission=async()=>({ok:await granted(true)});
 bridge.minimizeApp=()=>native?App.minimizeApp():Promise.resolve();
 window.studyflowDesktop=bridge;document.documentElement.classList.add('mobile-runtime');
 if(native){
  await App.addListener('appStateChange',({isActive})=>bridge.lifecycle(isActive).catch(()=>{}));
  const openURL=url=>{try{const parsed=new URL(url);if(parsed.protocol!=='studyflow:')return;if(parsed.hostname==='auth'&&parsed.pathname==='/recovery'){const result=bridge.cloudOpenRecovery({url});if(!result.ok)bridge.widgetAction({type:'recovery',error:result.error});return;}const type=parsed.hostname==='task'?'task':parsed.hostname==='settings'?'settings':'open';bridge.widgetAction({type,id:Number(parsed.searchParams.get('id')),workspaceId:parsed.searchParams.get('workspaceId')||undefined});}catch{}};
  await App.addListener('appUrlOpen',event=>openURL(event.url));const launch=await App.getLaunchUrl();if(launch?.url)setTimeout(()=>openURL(launch.url),1000);
  await LocalNotifications.addListener('localNotificationActionPerformed',event=>{
   const extra=event.notification.extra||{};
   if(extra.page==='task'&&Number.isSafeInteger(extra.taskId)&&extra.workspaceId){
    bridge.widgetAction({type:'task',id:extra.taskId,workspaceId:extra.workspaceId});
   }else bridge.widgetAction({type:['focus','calendar'].includes(extra.page)?extra.page:'open'});
  });
  await Keyboard.addListener('keyboardWillShow',()=>document.documentElement.classList.add('keyboard-visible'));await Keyboard.addListener('keyboardWillHide',()=>document.documentElement.classList.remove('keyboard-visible'));
  await StatusBar.setStyle({style:Style.Light}).catch(()=>{});
  await App.addListener('backButton',()=>{if(document.querySelector('.modal-overlay'))window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));else bridge.widgetAction({type:'back'});});
 }
 return bridge;
}
