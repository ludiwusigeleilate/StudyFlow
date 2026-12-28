import assistantRouting from './assistant-routing.json' with {type:'json'};
export const ASSISTANT_REQUEST_LIMIT=250000;
const ASSISTANT_QUERY_LIMIT=assistantRouting.queryLimit;
const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const validDraft=value=>record(value)&&JSON.stringify(value).length<=100000;
function validReferences(refs){
  if(!record(refs)||!Object.keys(refs).every(key=>['lastQuery','lastExecuted','pendingDraft'].includes(key)))return false;
  const {lastQuery,lastExecuted,pendingDraft}=refs;
  return (pendingDraft===undefined||validDraft(pendingDraft))
    &&(lastExecuted===undefined||record(lastExecuted)&&['schedule','tool','plan'].includes(lastExecuted.kind))
    &&(lastQuery===undefined||record(lastQuery)&&Array.isArray(lastQuery.tools)&&lastQuery.tools.length<=ASSISTANT_QUERY_LIMIT
      &&lastQuery.tools.every(item=>record(item)&&typeof item.tool==='string'&&typeof item.ok==='boolean'));
}
function validDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(`${value}T00:00:00Z`);return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
export function validAssistantQuestion(question){
  try{
    const data=JSON.parse(question);
    return !!data&&typeof data==='object'&&!Array.isArray(data)
      &&Object.keys(data).every(key=>['request','today','learning','history','toolResults','pendingDraft','references','validationError'].includes(key))&&['request','today','learning','history'].every(key=>Object.hasOwn(data,key))
      &&(data.validationError===undefined||typeof data.validationError==='string'&&data.validationError.length<=400)
      &&(data.toolResults===undefined||Array.isArray(data.toolResults)&&data.toolResults.length<=ASSISTANT_QUERY_LIMIT&&data.toolResults.every(result=>result&&typeof result.tool==='string'&&typeof result.ok==='boolean'))
      &&(data.pendingDraft===undefined||validDraft(data.pendingDraft))
      &&(data.references===undefined||validReferences(data.references))
      &&typeof data.request==='string'&&!!data.request.trim()&&data.request.length<=8000&&validDate(data.today)
      &&(data.learning===null||(typeof data.learning==='object'&&!Array.isArray(data.learning)))
      &&Array.isArray(data.history)&&data.history.length<=60&&data.history.every(item=>item&&Object.keys(item).length===2
        &&['user','assistant'].includes(item.role)&&typeof item.content==='string'&&item.content.length<=1500);
  }catch{return false;}
}
