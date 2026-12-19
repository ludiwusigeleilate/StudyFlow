'use strict';
// Create a separate v2-compatible copy. Never modify the active database.
const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync,backup}=require('node:sqlite');
async function rollback(source,output){
  source=path.resolve(source);output=path.resolve(output);
  if(source===output||fs.existsSync(output)||fs.existsSync(`${output}.learning.json`))throw Error('输出必须为尚不存在的新文件');
  const original=new DatabaseSync(source,{readOnly:true});
  try{
    const version=original.prepare('PRAGMA user_version').get().user_version;
    if(version!==3&&version!==4)throw Error('只接受 StudyFlow v3 或 v4 本地数据库');
    const learning={notes:original.prepare('SELECT id,learning_json FROM notes').all(),tasks:original.prepare('SELECT id,learning_json FROM tasks').all(),...(version>=4?{sessions:original.prepare('SELECT id,task_progress_minutes FROM sessions WHERE task_progress_minutes IS NOT NULL').all()}: {})};
    await backup(original,output);
    fs.writeFileSync(`${output}.learning.json`,JSON.stringify(learning,null,2),{flag:'wx',mode:0o600});
    const target=new DatabaseSync(output);
    try{target.exec(`BEGIN IMMEDIATE; ALTER TABLE notes DROP COLUMN learning_json; ALTER TABLE tasks DROP COLUMN learning_json; ${version>=4?'ALTER TABLE sessions DROP COLUMN task_progress_minutes;':''} DROP TABLE sync_state; PRAGMA user_version=2; COMMIT;`);}
    finally{target.close();}
    return output;
  }finally{original.close();}
}
if(require.main===module){
  if(process.argv.length!==4){console.error('用法：node scripts/rollback-local-db.cjs 原数据库.sqlite 新副本.sqlite');process.exitCode=2;}
  else rollback(process.argv[2],process.argv[3]).then(result=>console.log(`已生成兼容副本：${result}`)).catch(error=>{console.error(error.message);process.exitCode=1;});
}
module.exports={rollback};
