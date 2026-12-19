// These writes have a dedicated single-operation preview. Other writes retain
// the existing timetable/preference preview and cannot enter through this path.
export function validateWriteToolScope(action,learning){
 if(!['create_task','create_task_series','update_task','update_task_status','create_reminder','start_study_session','finish_study_session'].includes(action?.tool))throw Error('此工具需使用对应的计划或偏好预览流程');
 if(!learning)throw Error('本次未授权读取学习资料');
 const allowed=new Set((learning.tasks||[]).map(task=>task.id));
 const items=Array.isArray(action.args?.items)?action.args.items:[action.args?.values];
 const ids=[...(action.args?.taskId!==undefined?[action.args.taskId]:[]),...items.flatMap(item=>Array.isArray(item?.dependsOn)?item.dependsOn:[])];
 if(ids.some(id=>!allowed.has(id)))throw Error('引用的任务不在本次授权范围，请补充任务名称或日期');
}
