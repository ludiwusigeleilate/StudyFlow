export async function requestHomeWidget(native){
 const fallback='返回手机桌面，长按空白处 → 小组件／桌面工具 → 研序（旧版名 StudyFlow）→ 学习任务。';
 try{
  const result=await native?.pinWidget();
  if(result?.requested)return {...result,ok:true,message:'已向系统请求添加。如果出现确认框，请在系统中确认；也可按下面的方法手动添加。',fallback};
  const message=result?.available===false?'系统没有识别到研序小组件。':
   result?.supported===false?'当前桌面不支持从应用内添加，请手动添加。':
   result?'桌面没有接受这次添加请求，请手动添加。':'当前环境只能从系统桌面手动添加。';
  return {...result,ok:false,message,fallback};
 }catch{return {ok:false,message:'系统未能发起添加请求，请手动添加。',fallback};}
}
