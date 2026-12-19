'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {runAndroidBuild,androidBuildEnvironment}=require('../scripts/build-android.cjs');
let packed=false;
assert.equal(runAndroidBuild({npm:args=>args.includes('test:mobile')?19:0,gradle:()=>{packed=true;return 0;},copy:()=>{throw Error('must not copy');}},{log:()=>{}}),19);
assert(!packed,'failed compatibility tests must stop APK packaging');
let copied=false;
assert.equal(runAndroidBuild({npm:()=>0,gradle:()=>23,copy:()=>{copied=true;}},{log:()=>{}}),23);
assert(!copied,'failed Gradle builds must never deliver an old APK');
const calls=[];
assert.equal(runAndroidBuild({npm:args=>{calls.push(args.join(' '));return 0;},gradle:()=>{calls.push('gradle');return 0;},copy:()=>calls.push('copy')},{log:()=>{}}),0);
assert(calls.indexOf('run test:mobile')<calls.indexOf('gradle'));assert.equal(calls.at(-1),'copy');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'studyflow-android-test-'));
try{
  const java=path.join(root,'java'),sdk=path.join(root,'sdk');
  fs.mkdirSync(path.join(java,'bin'),{recursive:true});fs.writeFileSync(path.join(java,'bin/java.exe'),'');fs.writeFileSync(path.join(java,'release'),'JAVA_VERSION="21.0.7"');
  fs.mkdirSync(path.join(sdk,'platforms/android-36'),{recursive:true});fs.writeFileSync(path.join(sdk,'platforms/android-36/android.jar'),'');
  const env=androidBuildEnvironment(root,{JAVA_HOME:java,ANDROID_HOME:sdk});
  assert.equal(env.JAVA_HOME,java);assert.equal(env.ANDROID_HOME,sdk);assert.equal(env.GRADLE_USER_HOME,path.join(root,'.cache','gradle'));
  assert.match(env.JAVA_TOOL_OPTIONS||'',/-Djdk.net.unixdomain.tmpdir="[^"]+"/,'Java sockets must use the project-local temporary directory');
  fs.mkdirSync(path.join(root,'.cache'));fs.writeFileSync(path.join(root,'.cache','android-local.json'),JSON.stringify({javaHome:'java',sdkRoot:'sdk'}));
  assert.equal(androidBuildEnvironment(root,{}).JAVA_HOME,java,'project-local configuration resolves relative paths consistently');
  assert.throws(()=>androidBuildEnvironment(root,{JAVA_HOME:java,ANDROID_HOME:path.join(root,'missing')}),/SDK/);
  fs.writeFileSync(path.join(java,'release'),'JAVA_VERSION="11.0.2"');
  assert.throws(()=>androidBuildEnvironment(root,{JAVA_HOME:java,ANDROID_HOME:sdk}),/JDK 21/);
}finally{
  assert.equal(path.dirname(root),path.resolve(os.tmpdir()));assert(path.basename(root).startsWith('studyflow-android-test-'));
  fs.rmSync(root,{recursive:true,force:true});
}
console.log('PASS local Android build: JDK/SDK validation, project cache, tests before packaging and no stale APK on failure');
