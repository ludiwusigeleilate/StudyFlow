import {localDay,shiftDay} from './planner.mjs';
import {agentDate,agentMinutes,agentNumber,dateWord,durationWord,numberWord} from './agent-language.mjs';
export const AGENT_SKILLS=Object.freeze([
 {id:'plan',command:'规划',title:'制定复习计划',icon:'plan',hint:'结合目标、课表与空闲时间',prefix:'请结合本次对话、我的学习档案、课表和可用时间生成复习计划。能沿用已有信息或采用合理假设时直接给可调整预览；只追问缺少且无法推断的关键条件。'},
 {id:'reschedule',command:'改期',title:'调整学习安排',icon:'calendar',hint:'改期、批量改时间或取消定时',prefix:'请结合当前对话已说明的日期和任务调整学习安排，复用已经确认的条件，直接生成预览；只追问无法安全判断的关键对象。'},
 {id:'timetable',command:'课表',title:'导入课表',icon:'calendar',hint:'粘贴文字或添加课表截图',prefix:'请核对我提供的课表并预览固定占用。优先复用当前对话已有的日期、时间和周次；只对确实看不清、会影响课表正确性的字段集中追问。'},
 {id:'organize-notes',command:'整理',title:'整理错题与笔记',icon:'notes',hint:'粘贴题目或上传图片，按格式归档',prefix:'请把我提供的错题或学习内容整理成可直接保存的笔记。先判断属于错题复盘还是知识笔记，按“题目与条件／我的错误／正确思路／关键结论／下次检查”或“核心概念／知识要点／例子与应用／复习检查”输出。严格保留原文中的数学符号、上下标、正负号、括号、分数、积分、求和、矩阵和 LaTeX 公式，不要猜测或改写公式；图片中无法辨认的符号必须标记“[公式待核对]”，同时保留可辨认的原始片段。公式用独立代码块原样呈现，确保保存时不会丢失上下标或转义符。只整理用户提供的内容，不补造题目、条件或答案。'},
 {id:'review',command:'复盘',title:'复盘学习进度',icon:'stats',hint:'分析偏差，找到下一步',prefix:'请结合我的学习记录进行复盘，区分已读取和缺失的资料。'},
 {id:'check',command:'检查',title:'检查安排与风险',icon:'search',hint:'检查冲突、容量与截止日期',prefix:'请检查我的学习任务安排的时间冲突、可用容量与计划风险，先给建议。'},
 {id:'task',command:'任务',title:'创建或修改任务',icon:'notes',hint:'新建、修改任务或清理逾期任务',prefix:'请处理我的学习任务需求，写入前生成具体字段预览。'},
 {id:'focus',command:'专注',title:'专注计时',icon:'focus',hint:'关联任务，主动确认计时',prefix:'请处理我的学习任务专注计时需求，开始或结束之前让我确认。'},
 {id:'preference',command:'偏好',title:'调整学习偏好',icon:'settings',hint:'计划缓冲与偏好备注',prefix:'请按我的要求设置学习偏好，先展示修改预览。'},
]);
export function dailyTaskRequest(value,today=localDay()){
 const text=String(value||'').normalize('NFKC').trim().replace(/^\/(?:任务|task)\s+/i,'');
 const shorthand=text.match(new RegExp(`^(?:(${dateWord})\\s*(?:起|开始)[,， ]*)?(?:每天|每日)\\s*([^,，。；;\\n]{1,60}?)\\s*(${durationWord})\\s*[,， ]+连续\\s*(${numberWord})\\s*天[。！!]?$`));
 if(shorthand){
  const [,start,title,duration,total]=shorthand;
  const due=start?agentDate(start,today):today;
  const minutes=agentMinutes(duration),count=agentNumber(total);
  if(!due||due<today||!Number.isInteger(minutes)||minutes<5||minutes>600||!Number.isInteger(count)||count<2||count>365)return null;
  if(!title.trim()||/不同|轮换|分别|各自|和|以及|同时|提醒|不超过|最多|至少|不要|别|如果|上午|下午|晚上|\d:\d/.test(title))return null;
  return {title:title.trim(),due,repeat:'daily',count,minutes};
 }
 if(text.startsWith('/')||/[?？]$/.test(text)||!/(?:新建|新增|创建|添加|生成|安排)/.test(text)||!/任务|待办/.test(text)||!/每天|每日|连续/.test(text))return null;
 if(/不同的?(?:任务|内容|科目|知识点|章节)|轮换|分别|各(?:自|做|学|复习)|[和与及]英语|英语[和与及]|[和与及]数学|数学[和与及]|工作日|隔天|每周|不要(?:建|创建|新增|生成|安排)|删除|改期|修改|调整|如果|假设|举例|提醒|同时|另外|再(?:创建|添加|新建)|不超过|最多|至少|上午|下午|晚上|\d{1,2}:\d{2}|[\d一二三四五六七八九十]点/.test(text))return null;
 const counts=[...text.matchAll(new RegExp(`(${numberWord})\\s*天(?!后|前)`,'g'))];
 const count=agentNumber(counts[0]?.[1]);
 const dates=[...text.matchAll(new RegExp(`(?<![上下本这\\d])(${dateWord})\\s*(?:起|开始)`,'g'))];
 const due=agentDate(dates[0]?.[1],today);
 if(dates.length!==1||counts.length!==1||!due||due<today||!Number.isInteger(count)||count<2||count>365)return null;
 const name=text.match(/(?:名称|叫作?|命名为)\s*[：:]?\s*[「“"]?([^」”"，,。；;\n]{1,60})/)?.[1]?.trim();
 const amounts=[...text.matchAll(new RegExp(`(${durationWord})`,'g'))];
 const daily=text.match(new RegExp(`(?:每天|每日)\\s*([^，,。；;\\n]{0,60}?)\\s*(${durationWord})(?=\\s*(?:[，,。；;！!]|$))`));
 const minutes=agentMinutes(daily?.[2]);
 if(amounts.length>1||(amounts.length&&(!Number.isInteger(minutes)||minutes<5||minutes>600)))return null;
 const title=name||daily?.[1].trim()||'每日学习';
 return {title,due,repeat:'daily',count,...(minutes>=5&&minutes<=600?{minutes}:{})};
}
const allowedTools={
 plan:['rolling_plan','create_plan'],reschedule:['rolling_plan','edit_times','move_tasks','replan'],timetable:['update_timetable','replan','move_tasks'],
 task:['edit_times','delete_overdue_tasks','task_batch','create_task','update_task','update_task_status','create_reminder'],focus:['start_study_session','finish_study_session'],
 preference:['save_user_preference'],review:['rolling_plan'],check:[],'organize-notes':[],
};
export function skillAcceptsAction(skill,action){
 return !skill||action.type==='query'||allowedTools[skill.id]?.includes(action.type==='tool'?action.tool:action.type);
}
export function resolveAgentSkill(value,{hasImages=false}={}){
 const text=String(value||'').trim(),command=text.match(/^\/([^\s]+)(?:\s+([\s\S]*))?$/);
 if(command){
  const skill=AGENT_SKILLS.find(item=>item.command===command[1]||item.id===command[1].toLowerCase());
  if(!skill)throw Error('未知指令，请点击左下角＋选择能力，或直接描述需求');
  const need=command[2]?.trim()||(skill.id==='review'?'复盘本周':'');
  if(!need)throw Error('请在指令后填写你的具体需求；也可以从＋菜单填入示例');
  return {skill,request:`${skill.prefix}\n用户具体需求：${need}`,explicit:true};
 }
 return {skill:null,request:text,explicit:false};
}
export function skillExample(id,today){const tomorrow=shiftDay(today,1);return ({plan:`/规划 请帮我生成 ${tomorrow} 的数学基础复习计划，按我的课表空档安排。优先结合我的档案、教材和章节进度；没有记录的部分先按基础阶段给出可调整预览，并注明假设。`,reschedule:'/改期 把明天未完成的数学任务移到后天，保留已锁定的安排，先预览。',timetable:'/课表 周一和周三 08:00–09:40 有高数课，请作为固定占用，先预览。', 'organize-notes':'/整理 请把图片或我粘贴的高数错题整理成题目条件、错误原因、正确推导、结论和下次检查。逐字保留公式；看不清的符号标注[公式待核对]，不要猜。',review:'/复盘 看看我最近一周的任务和学习记录，分析延期原因，再给建议。',check:'/检查 检查明天的学习任务是否和课表冲突，或超过可用时间。',task:`/任务 创建 ${tomorrow} 09:00–09:30 的数学复习任务，完成标准是整理3个错题。`,focus:'/专注 请先列出今天可以开始的学习任务，让我选择后再开始专注。',preference:'/偏好 把计划缓冲设置为10%，先展示预览。'})[id]||'';}
