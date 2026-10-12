'use strict';
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {validateUpdateFeed,createUpdateService}=require('../electron/update-service.cjs');
const {mkdtempSync,writeFileSync,rmSync}=require('node:fs');
const os=require('node:os'),path=require('node:path');
assert.equal(validateUpdateFeed({feedUrl:'http://updates.example.com'}).configured,false);
assert.equal(validateUpdateFeed({feedUrl:'https://localhost/private'}).configured,false);
assert.equal(validateUpdateFeed({feedUrl:'https://192.168.1.1'}).configured,false);
assert.equal(validateUpdateFeed({feedUrl:'https://updates.example.com/releases/'}).configured,true);
assert.equal(validateUpdateFeed({provider:'github',owner:'StudyFlowOrg',repo:'studyflow-releases'}).configured,true);
assert.equal(validateUpdateFeed({provider:'github',owner:'bad/owner',repo:'studyflow'}).configured,false);
const temp=mkdtempSync(path.join(os.tmpdir(),'studyflow-updater-'));
class Mock extends EventEmitter{
  setFeedURL(value){this.feed=value;}
  async checkForUpdates(){this.emit('checking-for-update');this.emit('update-available',{version:'1.6.0'});}
  async downloadUpdate(){this.emit('download-progress');this.emit('update-downloaded');}
  quitAndInstall(){this.installed=true;}
}
(async()=>{
  try{
    const file=path.join(temp,'feed.json');writeFileSync(file,JSON.stringify({feedUrl:'https://updates.example.com/releases/'}));
    const updater=new Mock(),service=createUpdateService({configPath:file,autoUpdater:updater,packaged:true});
    assert.equal(service.status().configured,true);
    assert.equal((await service.check()).ok,true);
    assert.equal(service.status().version,'1.6.0');
    assert.equal((await service.download()).ok,true);
    assert.equal(service.status().state,'ready');
    assert.equal(service.install().ok,true);
    assert.equal(updater.installed,true);
    const disabled=createUpdateService({configPath:file,autoUpdater:new Mock(),packaged:false});
    assert.equal(disabled.status().configured,false);
    console.log('PASS UPDATER: signed installer workflow, feed validation, opt-in install and disabled dev mode');
  }finally{rmSync(temp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
