const stages=['基础与知识框架','专题强化','真题与综合训练','考前巩固'];
export function planSearchQuery(question){
 const data=JSON.parse(question),preparation=data.preparation||{};
 const year=/^\d{4}-\d{2}-\d{2}$/.test(preparation.examDate||'')?Number(preparation.examDate.slice(0,4))+1:'';
 const profile=data.learningProfile||{};
 const school=String(profile.school||'').match(/^[\p{L}]{2,32}(?:大学|学院|研究院|研究所)$/u)?.[0]||'';
 const major=String(profile.major||'').match(/^[\p{L}\p{N}·（）() ]{2,30}$/u)?.[0]||'';
 const subjects=[...new Set((data.subjects||[]).map(subject=>String(subject).match(/数学[一二三]?|英语[一二]?|政治|408|管综|专业课/)?.[0]||'专业课'))].slice(0,6);
 return [...[year,'考研',school,major,...subjects,stages.includes(preparation.stage)?preparation.stage:'','复习规划 官方 备考经验'].filter(Boolean).join(' ')].slice(0,128).join('');
}
export async function searchPlanSources({question,apiKey,fetchImpl=globalThis.fetch,signal}){
 const query=planSearchQuery(question);
 let response;
 try{response=await fetchImpl('https://api.deepseek.com/v1/tools/search',{method:'POST',headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json'},body:JSON.stringify({query,count:5,need_content:false}),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000),redirect:'error'});}
 catch{throw Error('联网搜索暂时不可用，请在本轮选择重试联网或使用内置资料');}
 if(!response.ok)throw Error(response.status===402?'联网搜索余额不足，请在本轮选择重试联网或使用内置资料':`联网搜索失败（HTTP ${response.status}），请在本轮选择重试联网或使用内置资料`);
 let data;try{data=await response.json();}catch{throw Error('联网搜索返回无效内容，未生成任务');}
 const sources=[];
 for(const item of (Array.isArray(data.results)?data.results:[]).slice(0,20)){
  try{
   const url=new URL(item.url);
   if(url.protocol!=='https:'||url.username||url.password||url.href.length>2000||!url.hostname.includes('.')||/^[\d.:\[\]]+$/.test(url.hostname)||url.hostname.endsWith('.local')||sources.some(source=>source.url===url.href))continue;
   const summary=String(item.summary||item.snippet||'').slice(0,800);if(!summary.trim())continue;
   const official=url.hostname==='yz.chsi.com.cn'||url.hostname.endsWith('.gov.cn')||url.hostname.endsWith('.edu.cn');
   sources.push({title:String(item.title||url.hostname).slice(0,140),url:url.href,summary,date:typeof item.date==='string'?item.date.slice(0,25):'',kind:official?'官方信息':'公开备考参考'});
   if(sources.length===5)break;
  }catch{/* Ignore malformed search hits. */}
 }
 if(!sources.length)throw Error('未搜索到可核验的参考资料，可以使用内置资料继续');
 return {query,sources};
}
