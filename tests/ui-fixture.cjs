'use strict';
module.exports=()=>{
    if(window!==window.top)return;
    const NativeDate=Date;window.__clockOffset=0;
    window.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:[NativeDate.now()+window.__clockOffset]));}static now(){return NativeDate.now()+window.__clockOffset;}};
    const day=new Date().toLocaleDateString('sv-SE');
    const shifted=n=>{const date=new Date(day+'T12:00:00');date.setDate(date.getDate()+n);return date.toLocaleDateString('sv-SE');};
    const task=(id,title,due,minutes=60,extra={})=>({id,title,subject:'408',minutes,actual:0,done:false,priority:'高',due,start:'',end:'',...extra});
    const fixture={tasks:[task(1,'链表边界条件',day),task(2,'英语阅读训练',shifted(-1),45,{subject:'英语'}),task(3,'固定数学课',day,60,{subject:'数学',start:'09:00',end:'10:00'})],
      notes:[{id:100,type:'mistake',subject:'408',title:'空链表判定',content:'先检查 head 是否为空，再访问 next。',reason:'边界条件遗漏',tags:'链表',knowledgePoint:'边界条件',reviewed:false,reviewCount:0,updated:day,nextReview:day},{id:101,type:'mistake',subject:'数学',title:'导数符号判断',content:'先分区间判断导数正负。',reason:'符号错误',tags:'导数',knowledgePoint:'单调性',reviewed:false,reviewCount:0,updated:day,nextReview:day}],
      sessions:[],checkins:[],profile:{nickname:'测试同学',examYear:2028},settings:{onboardingVersion:1,reminderEnabled:true,reminderTime:'10:00',dailyBudget:120},examDate:shifted(10),compactSidebar:true,theme:'light',mode:'flex',page:'today',selectedDate:day,filter:'全部',focusDraft:null};
    const agentCheckpointKey='studyflow-agent-checkpoints';
    const agentCheckpointRecords=()=>JSON.parse(localStorage.getItem(agentCheckpointKey)||'{}');
    const key='studyflow-ui-fixture';let stored=JSON.parse(localStorage.getItem(key)||'null')||fixture;
    const copy=x=>JSON.parse(JSON.stringify(x));
    let listener=null,quitListener=null,suspendListener=null;
    const ok=async()=>({ok:true});
    const sync={state:'synced',error:'',conflicts:[],lastSuccess:Date.now()};
    window.__ui={get:()=>copy(stored),emit:event=>listener?.(event),quit:()=>quitListener?.(),suspend:()=>suspendListener?.(),quitReady:false};
    window.studyflowDesktop={
      loadData:async()=>({ok:true,data:copy(stored),workspaceId:'ui-account'}),
      saveData:async snapshot=>{stored=copy(snapshot);localStorage.setItem(key,JSON.stringify(stored));return {ok:true,data:copy(stored),workspaceId:'ui-account'};},
      cloudStatus:async()=>({configured:true,managed:true,user:{id:'user123',email:'fixture@example.org'},workspace:{kind:'account',workspaceId:'ui-account'}}),
      cloudSyncStatus:async()=>copy(sync),cloudSync:async input=>{window.__ui.resolutions=input?.resolutions;return {ok:true,...sync};},
      agentCheckpointGet:async(threadId,workspaceId)=>({ok:true,record:agentCheckpointRecords()[workspaceId]?.[threadId]||null}),
      agentCheckpointPut:async(threadId,workspaceId,record)=>{const all=agentCheckpointRecords();all[workspaceId]??={};all[workspaceId][threadId]=copy(record);localStorage.setItem(agentCheckpointKey,JSON.stringify(all));return {ok:true};},
      agentCheckpointList:async workspaceId=>({ok:true,items:Object.entries(agentCheckpointRecords()[workspaceId]||{}).map(([threadId,record])=>({threadId,...copy(record)}))}),
      agentCheckpointDelete:async(threadId,workspaceId)=>{const all=agentCheckpointRecords();if(all[workspaceId])delete all[workspaceId][threadId];localStorage.setItem(agentCheckpointKey,JSON.stringify(all));return {ok:true};},
      onSyncEvent:fn=>{listener=fn;return ()=>{listener=null;}},
      onBeforeQuit:fn=>{quitListener=fn;return ()=>{quitListener=null;}},
      onSuspend:fn=>{suspendListener=fn;return ()=>{suspendListener=null;}},
      quitReady:async()=>{window.__ui.quitReady=true;return {ok:true};},
      workspaceListBackups:async()=>({ok:true,items:[]}),workspaceCheckpoint:ok,
      updateStatus:async()=>({configured:false,state:'unavailable',reason:'尚未配置更新源'}),
      updateReminder:async payload=>{window.__ui.reminder=copy(payload);return {ok:true};},previewReminder:ok,focusNotify:ok,
      widgetOpen:async()=>{window.__ui.widgetOpened=true;return {ok:true};},
      examCalendar:async()=>({ok:true,record:{year:2027,date:'2026-12-19',endDate:'2026-12-20',source:'https://yz.chsi.com.cn/yzwb/',checkedAt:'2026-10-28'}}),
      onWidgetAction:fn=>{window.__ui.widgetAction=fn;return ()=>{};},
      aiStatus:async()=>({providers:{deepseek:{configured:!!window.__ui.freeConfigured,model:'deepseek-flash'},openai:{configured:!!window.__ui.aiConfigured,model:'fixture-model'}},canRemember:false}),
      configureAI:async input=>{window.__ui.freeConfiguration=copy(input);window.__ui.freeConfigured=!input.clear;return {ok:true};},
      askAI:async input=>{window.__ui.aiInput=copy(input);if(input.purpose==='assistant'){const data=JSON.parse(input.question);if(data.request.includes('查看今天的待办')&&!data.toolResults?.length)return {ok:true,answer:JSON.stringify({reply:'我先核对今日安排。',actions:[{type:'query',tool:'list_tasks',args:{date:data.today}}]})};if(data.toolResults?.length)return {ok:true,answer:JSON.stringify({reply:'本机任务：线性表复习、链表边界条件。',actions:[]})};return {ok:true,answer:JSON.stringify({reply:'先判空，再遍历；用空链表和单节点验证边界。',actions:[]})};}return {ok:true,answer:'先判空，再遍历；用空链表和单节点验证边界。'};},
      cloudHistory:async()=>({ok:true,items:[]}),
      exportBackup:async content=>{window.__ui.exported=content;return {ok:true};},
    };
  };
