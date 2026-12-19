import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createAIService} from '../electron/ai-service.cjs';
import {createStudyAgentGraph} from '../src/lib/agent-graph.mjs';
import {initialState} from '../src/lib/initial-state.mjs';
import {buildAssistantQuestion,parseAssistantAnswer,previewAgentSchedule} from '../src/lib/assistant-actions.mjs';
import assert from 'node:assert/strict';
import {previewWriteTool} from '../src/lib/agent-write-tools.mjs';
import {runAgentTool} from '../src/lib/agent-tools.mjs';
import {scheduleVersion} from '../src/lib/plan-history.mjs';
import {localDay} from '../src/lib/planner.mjs';
import {taskTimingState} from '../src/lib/task-schedule.mjs';

function localKey(){
  const file=resolve('.env.local');
  let content;try{content=readFileSync(file,'utf8');}catch{throw Error('未找到项目根目录的 .env.local，请先在其中填写 DEEPSEEK_API_KEY。');}
  const match=content.match(/^\s*DEEPSEEK_API_KEY\s*=\s*["']?([^\r\n"']+)["']?\s*$/m);
  if(!match?.[1]?.trim())throw Error('.env.local 中没有有效的 DEEPSEEK_API_KEY。');
  return match[1].trim();
}

const now=new Date('2026-11-14T22:00:00'),today=localDay(now);
const state=initialState({examDate:'2026-12-20',tasks:[
  {id:11,title:'数学极限练习',subject:'数学',due:'2026-11-11',minutes:60,priority:'高'},
  {id:12,title:'英语阅读一篇',subject:'英语',due:'2026-11-11',minutes:45,priority:'中'},
  {id:13,title:'408数据结构复习',subject:'408',due:'2026-11-12',minutes:60,priority:'高'},
  {id:14,title:'政治选择题复习',subject:'政治',due:'2026-11-13',minutes:30,priority:'中'},
  {id:15,title:'数学错题回顾',subject:'数学',due:'2026-11-14',minutes:45,priority:'中'},
  {id:16,title:'已完成的英语单词',subject:'英语',due:'2026-11-12',minutes:20,done:true,priority:'低'},
  {id:20,title:'既有周末安排',subject:'其他',due:'2026-11-15',minutes:60,priority:'中',start:'08:00',end:'09:00'},
  {id:21,title:'周一上午安排',subject:'其他',due:'2026-11-16',minutes:90,priority:'中',start:'08:00',end:'09:30'},
],settings:{studyTimetable:{windows:[
  {id:'study',label:'可学习时段',kind:'study',weekdays:[0,1,2,3,4,5,6],start:'08:00',end:'12:00'},
  {id:'study-pm',label:'下午可学习',kind:'study',weekdays:[0,1,2,3,4,5,6],start:'14:00',end:'18:00'},
  {id:'class',label:'周一课程',kind:'busy',weekdays:[1],start:'09:30',end:'11:00'},
]}},events:[{id:7,title:'预约',date:'2026-11-17',time:'14:00',done:false}]},today);

const apiKey=localKey(),service=createAIService();
const configured=service.configure({provider:'deepseek',apiKey});
if(!configured.ok)throw Error(configured.error);
const failures=[];
async function runScenario(scenario){
  try{await testScenario(scenario);}catch(error){failures.push(scenario.name);console.error(error.message);process.exitCode=1;}
}
async function testScenario({name,request,history,expected,forbidden=[],expectedDates={},series=false}){
  if(process.env.LIVE_SCENARIO&&process.env.LIVE_SCENARIO!==name)return;
  const graph=createStudyAgentGraph({
    loadContext:async(text,turn)=>{return JSON.parse(buildAssistantQuestion(state,text,{includeContext:true,history:turn.history},now));},
    askModel:async({context,toolResults,feedback})=>service.ask({provider:'deepseek',purpose:'assistant',answerTemplate:'auto',actionRequest:true,
      question:JSON.stringify({...context,...(feedback?{validationError:feedback}:{}),...(toolResults.length?{toolResults}:{})})}),
    parseAnswer:parseAssistantAnswer,
    runReadTool:async(action,context)=>runAgentTool(action.tool,action.args||{},context.learning,{now}),
    buildProposal:async(parsed,turn)=>{
      console.log('待校验动作',JSON.stringify(parsed.actions));
      if(series){
        const [action]=parsed.actions;
        if(action.tool!=='create_task_series')throw Error('请用一个多科重复任务工具调用');
        const proposal=previewWriteTool(state,{name:action.tool,args:action.args,requestId:'series',idempotencyKey:'test',workspaceId:'demo'},{workspaceId:'demo',now});
        return {...parsed,changes:proposal.changes};
      }
      const {learning}=JSON.parse(buildAssistantQuestion(state,request,{history:turn.history},now));
      return previewAgentSchedule(state,parsed,learning,now);
    },
    readCurrentVersion:async()=>scheduleVersion(state),
    commit:async()=>{throw Error('实测模式禁止写入任务');},
  });
  const threadId=`live-natural-language-${name}`;
  const result=await graph.invoke({runId:threadId,request,history,skill:'',baselineVersion:scheduleVersion(state)},graph.configFor(threadId));
  if(result.error)throw Error(`${name}：${result.error}`);
  const proposal=result.proposal||result.result;
  if(!proposal?.actions?.length)throw Error(`${name}：模型没有生成改期预览：${proposal?.reply||'无答复'}`);
  if(result.phase!=='awaiting_confirmation')throw Error(`${name}：预期停在待确认预览，实际状态为 ${result.phase}`);
  if(series){
    const tasks=proposal.changes.map(item=>item.after);
    assert.equal(tasks.length,42);
    assert.equal(new Set(tasks.map(t=>t.due)).size,14);
    assert.equal(tasks[0].due,'2026-11-15');
    assert.equal(tasks.at(-1).due,'2026-11-28');
    for(const due of new Set(tasks.map(t=>t.due)))assert.deepEqual(tasks.filter(t=>t.due===due).map(t=>t.subject+'-'+t.minutes).sort(),['408-60','数学-60','英语-30']);
    console.log('PASS：重复任务，三科各14天共42项，仅预览。');
    return;
  }
  if(proposal.actions.some(action=>action.type!=='move_tasks'))throw Error(`${name}：模型生成了非改期操作`);
  const changes=proposal.changes||[],moved=changes.map(change=>change.id),missed=expected.filter(id=>!moved.includes(id)),wronglyMoved=moved.filter(id=>!expected.includes(id)||forbidden.includes(id));
  const wrongDates=changes.filter(change=>expectedDates[change.id]&&change.after.due!==expectedDates[change.id]).map(change=>`${change.id}:${change.after.due}`);
  const sourceDays=[...new Set(state.tasks.filter(task=>expected.includes(task.id)).map(task=>task.due))].sort();
  const destinationDays=sourceDays.map(day=>{
    const days=new Set(changes.filter(change=>change.before.due===day).map(change=>change.after.due));
    return days.size===1?[...days][0]:'';
  });
  const orderedDays=destinationDays.every((day,index)=>!!day&&(!index||day>destinationDays[index-1]));
  console.log(`\n${name} · 真实模型 ${service.status().model}`);
  console.log(`模拟用户：${history.at(-1)?.content||'（无历史消息）'} → “${request}”`);
  console.log(`助手答复：${proposal.reply}`);
  console.log('本机排程预览（未保存）：');
  for(const change of changes)console.log(`- ${change.before.title}：${change.before.due} → ${change.after.due} ${change.after.start}–${change.after.end}`);
  console.log(`应移动 ${expected.length} 项，实际覆盖 ${expected.length-missed.length} 项；误移动保留项 ${wronglyMoved.length} 项；原日期组递增：${orderedDays?'通过':'未通过'}`);
  if(wrongDates.length)console.log(`目标日期不符：${wrongDates.join(', ')}`);
  if(missed.length||wronglyMoved.length||!orderedDays||wrongDates.length)throw Error(`${name}未通过：漏排 ${missed.join(', ')||'无'}，误移动 ${wronglyMoved.join(', ')||'无'}，目标日期 ${wrongDates.join(', ')||'符合要求'}，原日期顺序 ${orderedDays?'正常':'不符合要求'}`);
  console.log(`PASS：${name}，仅生成预览，未写入任何数据。`);
}

await runScenario({name:'多轮接续',request:'就按这个处理，先给我看看。',expected:[11,12,13,14,15],forbidden:[16],history:[
  {role:'user',content:'11月11号到14号那几天的学习任务我都没做完。'},
  {role:'assistant',content:'我找到这几天的安排了。你想怎么处理？'},
  {role:'user',content:'按原来的日期顺序往后放，找最近有空的时间，别都挤在一天。'},
]});
await runScenario({name:'上下文选择科目',request:'就先这两个，最近的空档，给我看看。',expected:[11,13,15],forbidden:[12,14,16],history:[
  {role:'user',content:'11月11号到14号那几天的学习任务都没做完。'},
  {role:'assistant',content:'这段范围内有数学、英语、408和政治任务，其中数学有两项（含今天的一项）。你想先处理哪些科目？'},
  {role:'user',content:'数学和408先安排，英语和政治先留着不动。'},
]});
await runScenario({name:'明确范围科目选择',request:'把11月11日到14日的数学和408未完成任务按最近空档安排，英语和政治先不动。',expected:[11,13,15],forbidden:[12,14,16],history:[]});
const overdueIds=state.tasks.filter(task=>taskTimingState(task,today)==='overdue').map(task=>task.id);
const nonOverdueIds=state.tasks.filter(task=>taskTimingState(task,today)!=='overdue').map(task=>task.id);
await runScenario({name:'逾期边界判断',request:'把没完成的逾期任务顺延到最近空档，给我预览。',expected:overdueIds,forbidden:nonOverdueIds,history:[]});
await runScenario({name:'指定日期不擅自顺延',request:'把数学极限练习放到11月15号，其他任务别动。',expected:[11],forbidden:[12,13,14,15,16,20,21],expectedDates:{11:'2026-11-15'},history:[]});

await runScenario({name:'重复任务',request:'明天起连着两周吧，数学和408各一小时，英语半小时，每天都一样，不拆具体章节，给我建好先看看',history:[],series:true});
if(failures.length)console.error('未通过：'+failures.join('、'));
