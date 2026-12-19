export const PREFERENCE_LABELS={planningBufferPercent:'计划缓冲（%）',studyPreference:'学习偏好备注'};
export function preferenceValue(settings,key){return key==='studyPreference'?settings?.learningProfile?.preferences??null:settings?.[key]??null;}
export function previewPreferences(state,values){
 if(!values||typeof values!=='object'||Array.isArray(values)||!Object.keys(values).length||Object.keys(values).some(key=>!Object.hasOwn(PREFERENCE_LABELS,key)))throw Error('不支持的学习偏好字段');
 const before={},after={};
 for(const [key,value] of Object.entries(values)){
  if(key==='studyPreference'){if(typeof value!=='string'||value.length>800)throw Error('学习偏好备注最多800字');after[key]=value.trim();}
  else{if(!Number.isInteger(value)||value<0||value>40)throw Error(`${PREFERENCE_LABELS[key]}需在0–40之间`);after[key]=value;}
  before[key]=preferenceValue(state.settings,key);
 }
 return JSON.stringify(before)===JSON.stringify(after)?null:{before,after};
}
export function patchPreferences(settings,values){
 const next={...settings};
 for(const [key,value] of Object.entries(values))if(key==='studyPreference'){
  next.learningProfile={...next.learningProfile};if(value===null)delete next.learningProfile.preferences;else next.learningProfile.preferences=value;
 }else if(value===null)delete next[key];else next[key]=value;
 return next;
}
