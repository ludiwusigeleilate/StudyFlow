import {taskGrowthDetails} from './growth-contract.mjs';
export function taskDetails(fields){
 const description=typeof fields.description==='string'?fields.description.trim().slice(0,4000):'';
 const checklist=Array.isArray(fields.checklist)?fields.checklist.slice(0,20).filter(s=>s&&typeof s.title==='string'&&s.title.trim()).map((s,i)=>({id:typeof s.id==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(s.id)?s.id:`step-${i}`,title:s.title.trim().slice(0,120),done:s.done===true})):[];
 return {...taskGrowthDetails(fields),...(description?{description}:{}),...(checklist.length?{checklist}:{})};
}
