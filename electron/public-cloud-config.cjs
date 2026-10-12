'use strict';
const fs = require('node:fs');
const { validateCloudBaseConfiguration } = require('./cloudbase-service.cjs');

// StudyFlow's publisher places studyflow-cloud.json beside StudyFlow.exe.
// The file may contain only the project's public URL and publishable/anon key.
function readPublicCloudConfig(file, fsImpl=fs) {
  let content;
  try { content=fsImpl.readFileSync(file,'utf8'); }
  catch(error){ if(error?.code==='ENOENT')return {configured:false};return {configured:false,error:'无法读取云端公共配置文件'}; }
  let parsed;
  try { parsed=JSON.parse(content); }
  catch { return {configured:false,error:'云端公共配置不是有效 JSON'}; }
  if(parsed?.provider!=='cloudbase')return {configured:false,error:'StudyFlow 现仅支持腾讯云 CloudBase PG 项目'};
  const validated=validateCloudBaseConfiguration(parsed);
  if(validated.error)return {configured:false,error:validated.error};
  return {configured:true,configuration:validated};
}

module.exports={readPublicCloudConfig};
