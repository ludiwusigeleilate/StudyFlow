'use strict';
const fs=require('node:fs'),path=require('node:path');
const {spawnSync}=require('node:child_process');

function androidBuildEnvironment(root,env=process.env){
  const configFile=path.join(root,'.cache','android-local.json');
  const config=fs.existsSync(configFile)?JSON.parse(fs.readFileSync(configFile,'utf8')):{};
  const javaPath=env.JAVA_HOME||config.javaHome,java=javaPath?path.resolve(root,javaPath):null;
  if(!java||!fs.existsSync(path.join(java,'bin','java.exe'))||!fs.existsSync(path.join(java,'release'))||!/JAVA_VERSION="21[."]/.test(fs.readFileSync(path.join(java,'release'),'utf8')))throw Error('JDK 21 is required. Set JAVA_HOME or .cache/android-local.json javaHome.');
  const sdk=path.resolve(root,env.ANDROID_HOME||env.ANDROID_SDK_ROOT||config.sdkRoot||'.cache/android-sdk');
  if(!fs.existsSync(path.join(sdk,'platforms','android-36','android.jar')))throw Error('Android SDK 36 is required. Set ANDROID_HOME or .cache/android-local.json sdkRoot. See docs/LOCAL_BUILD.md.');
  const socketTemp=path.join(root,'.cache','java-tmp');
  return {...env,JAVA_HOME:java,ANDROID_HOME:sdk,ANDROID_SDK_ROOT:sdk,GRADLE_USER_HOME:path.join(root,'.cache','gradle'),JAVA_TOOL_OPTIONS:`${env.JAVA_TOOL_OPTIONS||''} -Djdk.net.unixdomain.tmpdir="${socketTemp}"`.trim()};
}
function runAndroidBuild({npm,gradle,copy},{log=console.log}={}){
  for(const args of [['ci','--no-audit','--no-fund'],['run','verify'],['run','test:mobile'],['exec','--','cap','sync','android']]){
    log(`\n[StudyFlow Android] npm ${args.join(' ')}`);
    const code=npm(args);if(code!==0)return code||1;
  }
  log('\n[StudyFlow Android] Build APK, Lint and unit tests');
  const code=gradle();if(code!==0)return code||1;
  copy();return 0;
}
module.exports={androidBuildEnvironment,runAndroidBuild};

if(require.main===module){
  try{
    if(process.platform!=='win32')throw Error('This entry is for Windows. See docs/MOBILE.md for other platforms.');
    const root=path.resolve(__dirname,'..'),env=androidBuildEnvironment(root);
    fs.mkdirSync(path.join(root,'.cache','java-tmp'),{recursive:true});
    const npmCli=process.env.npm_execpath||path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
    if(!fs.existsSync(npmCli))throw Error('Run npm run build:android:local or double-click build-android.cmd.');
    const run=(executable,args,cwd=root)=>{
      const result=spawnSync(executable,args,{cwd,env,stdio:'inherit'});
      if(result.error)console.error(result.error.message);
      return result.status??1;
    };
    process.exitCode=runAndroidBuild({
      npm:args=>run(process.execPath,[npmCli,...args]),
      gradle:()=>run(env.ComSpec||'cmd.exe',['/d','/s','/c','gradlew.bat assembleRelease lintRelease testReleaseUnitTest -PstudyflowLocalApk --no-daemon'],path.join(root,'android')),
      copy:()=>{
        const output=path.join(root,'release','StudyFlow-Android.apk');
        fs.mkdirSync(path.dirname(output),{recursive:true});
        fs.copyFileSync(path.join(root,'android','app','build','outputs','apk','release','app-release.apk'),output);
        console.log(`\nAndroid build passed. APK: ${output}`);
      },
    });
  }catch(error){console.error(error.message);process.exitCode=1;}
}
