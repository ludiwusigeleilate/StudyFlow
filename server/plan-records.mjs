// Server-owned records accompany a successful snapshot CAS in the same transaction.
const taskFields=['id','title','subject','due','start','end','minutes','priority','done','locked','dependsOn','deadline','remainingMinutes','completionCriteria','status','scheduleBlocks'];
const tools=new Set(['get_user_profile','get_exam_goal','list_tasks','get_schedule','get_availability','get_fixed_events','get_study_history','get_learning_metrics','estimate_task_duration','calculate_free_slots','generate_schedule','detect_schedule_conflicts','preview_reschedule','analyze_plan_risk','generate_review','decompose_goal','delete_overdue_tasks','create_task','update_task','update_task_status','apply_schedule_changes','start_study_session','finish_study_session','create_reminder','save_user_preference']);
const key=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(value);
const reasons=new Set(['SCOPE_UNAVAILABLE','INVALID_ARGUMENT','EXECUTION_FAILED','SAVE_FAILED']);
const pick=(value,fields)=>Object.fromEntries(fields.filter(k=>value?.[k]!==undefined).map(k=>[k,value[k]]));
export function planContent(payload){
 const settings=payload.settings||{};
 return {tasks:(payload.tasks||[]).map(t=>pick(t,taskFields)).sort((a,b)=>String(a.id).localeCompare(String(b.id))),goals:(payload.goals||[]).map(g=>pick(g,['id','deadline'])).sort((a,b)=>String(a.id).localeCompare(String(b.id))),examDate:payload.examDate??null,timetable:settings.studyTimetable??null,budget:settings.dailyBudget??null,buffer:settings.planningBufferPercent??null,preferences:settings.learningProfile?.preferences??null};
}
export async function recordPlanWrite(client,userId,payload){
 const content=planContent(payload);
 // Snapshot row locking serializes writers, including separate authenticated sessions.
 await client.query(`INSERT INTO public.studyflow_plan_revisions(user_id,version,content)
 SELECT $1,coalesce((SELECT max(version) FROM public.studyflow_plan_revisions WHERE user_id=$1),0)+1,$2::jsonb
 WHERE NOT EXISTS (SELECT 1 FROM public.studyflow_plan_revisions WHERE user_id=$1 AND version=(SELECT max(version) FROM public.studyflow_plan_revisions WHERE user_id=$1) AND content=$2::jsonb)`,[userId,content]);
 const runs=payload.settings?.agentToolRuns;
 const records=[];
 for(const run of (Array.isArray(runs)?runs:[]).slice(-2000)){
  if(!run||!key(run.requestId)||!tools.has(run.name)||!key(run.idempotencyKey??run.requestId)||!['success','failed',undefined].includes(run.status)||typeof run.at!=='string'||!Number.isFinite(Date.parse(run.at)))continue;
  // Legacy entries lacked a separate idempotency key. Preserve them without trusting workspace/owner.
  records.push({idempotency_key:run.idempotencyKey??run.requestId,request_id:run.requestId,name:run.name,status:run.status||'success',source:run.source==='user_confirmed'?'user_confirmed':'assistant',reason_code:run.status==='failed'&&reasons.has(run.reasonCode)?run.reasonCode:null,occurred_at:new Date(run.at).toISOString()});
 }
 if(records.length)await client.query(`INSERT INTO public.studyflow_agent_tool_runs(user_id,idempotency_key,request_id,name,status,source,reason_code,occurred_at)
  SELECT $1,r.idempotency_key,r.request_id,r.name,r.status,r.source,r.reason_code,r.occurred_at FROM jsonb_to_recordset($2::jsonb)
  AS r(idempotency_key text,request_id text,name text,status text,source text,reason_code text,occurred_at timestamptz)
  ON CONFLICT(user_id,idempotency_key) DO NOTHING`,[userId,JSON.stringify(records)]);
}
