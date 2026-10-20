export const DEFAULT_SUBJECTS=['数学','英语','408','政治'];
export const SUBJECTS_KEY=Symbol('studyflow-subjects');
export function validSubject(value){return typeof value==='string'&&value===value.trim()&&value.length>0&&value.length<=32&&!/[\x00-\x1f\x7f]/.test(value)&&value!=='全部';}
export function normalizeSubjects(input){const list=Array.isArray(input)?input.filter(validSubject):[];return [...new Set(list)].slice(0,30);}
export function getSubjects(state={}){const configured=normalizeSubjects(state.subjects);return configured.length?configured:DEFAULT_SUBJECTS.slice();}
export function allSubjects(state={}){return [...new Set([...getSubjects(state),...[...(state.tasks||[]),...(state.notes||[]),...(state.sessions||[]),...(state.goals||[]),...(state.exams||[])].map(t=>t.subject).filter(validSubject)])];}
export function subjectColor(name){const colors=['#718af0','#e4a15e','#4a8dc4','#ae89e6','#cf7899','#77869d'];const known=DEFAULT_SUBJECTS.indexOf(name);let hash=0;for(const char of String(name))hash=(hash*31+char.charCodeAt(0))>>>0;return colors[known>=0?known:hash%colors.length];}
export function changeSubjects(state,next){
 if(!Array.isArray(next)||!next.length||next.length>30||next.some(item=>!validSubject(item.name)))return {error:'保留 1–30 个科目，每个名称不超过 32 字，不能使用“全部”。'};
 if(new Set(next.map(item=>item.name)).size!==next.length)return {error:'科目名称不能重复。'};
 const old=getSubjects(state);const originals=next.filter(item=>item.original).map(item=>item.original);
 if(originals.some(name=>!old.includes(name))||new Set(originals).size!==originals.length)return {error:'科目已变更，请重新打开设置。'};
 const records=[...(state.tasks||[]),...(state.notes||[]),...(state.sessions||[]),...(state.goals||[]),...(state.exams||[])];
 for(const name of old.filter(name=>!originals.includes(name)))if(records.some(t=>t.subject===name)||state.focusDraft?.subject===name)return {error:`“${name}”仍有关联记录，请重命名或先调整记录科目。`};
 if(state.focusDraft?.status==='running'||(state.focusDraft?.segments||[]).reduce((sum,segment)=>sum+Math.max(0,segment[1]-segment[0]),0)>=1000)return {error:'请先结束当前专注，再修改科目。'};
 const renames=new Map(next.filter(item=>item.original).map(item=>[item.original,item.name]));
 const rename=t=>({...t,subject:renames.get(t.subject)||t.subject});
 const subjects=next.map(item=>item.name);
 return {error:'',updates:{subjects,...(state.goals?{goals:state.goals.map(rename)}:{}),...(state.exams?{exams:state.exams.map(rename)}:{}),tasks:(state.tasks||[]).map(rename),notes:(state.notes||[]).map(rename),sessions:(state.sessions||[]).map(rename),focusDraft:state.focusDraft?rename(state.focusDraft):null,filter:renames.get(state.filter)||(subjects.includes(state.filter)?state.filter:'全部')}};
}
