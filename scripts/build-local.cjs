'use strict';
const fs=require('node:fs'),path=require('node:path');
const {spawnSync}=require('node:child_process');

function runLocalBuild(run,{installBrowser=false,log=console.log}={}){
  const steps=[
    ['Install dependencies',['ci','--no-audit','--no-fund']],
    ['Core tests and production build',['run','verify']],
    ['Mobile data compatibility',['run','test:mobile']],
    ...(installBrowser?[['Install test browser',['exec','--','playwright','install','chromium']]]:[]),
    ['Desktop and mobile interface tests',['run','test:local:ui']],
    ['Native desktop widget',['run','test:widget:desktop']],
    ['Build Windows installer',['run','build:win']],
    ['Check packaged application',['run','test:packaged']],
  ];
  for(const [label,args] of steps){
    log(`\n[StudyFlow] ${label}`);
    const status=run(args);
    if(status!==0)return status||1;
  }
  return 0;
}
module.exports={runLocalBuild};

if(require.main===module){
  if(process.platform!=='win32'){console.error('This entry builds Windows installers. See docs/LOCAL_BUILD.md for other platforms.');process.exit(1);}
  const [major,minor]=process.versions.node.split('.').map(Number);
  if(major<22||(major===22&&minor<13)){console.error('Install Node.js 24 LTS (minimum supported: 22.13).');process.exit(1);}
  const root=path.resolve(__dirname,'..');
  const npmCli=process.env.npm_execpath||path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
  if(!fs.existsSync(npmCli)){console.error('Run npm run build:local or double-click build-local.cmd.');process.exit(1);}
  const env={...process.env,CSC_IDENTITY_AUTO_DISCOVERY:'false',ELECTRON_BUILDER_CACHE:path.join(root,'.cache','electron-builder')};
  const browser=[env.PLAYWRIGHT_EXECUTABLE_PATH,...[env['ProgramFiles(x86)'],env.ProgramFiles,env.LOCALAPPDATA].filter(Boolean).map(base=>path.join(base,'Microsoft/Edge/Application/msedge.exe'))].find(file=>file&&fs.existsSync(file));
  if(browser)env.PLAYWRIGHT_EXECUTABLE_PATH=browser;
  const status=runLocalBuild(args=>{
    const result=spawnSync(process.execPath,[npmCli,...args],{cwd:root,env,stdio:'inherit'});
    if(result.error)console.error(result.error.message);
    return result.status??1;
  },{installBrowser:!browser});
  if(status===0)console.log(`\nBuild passed. Installer: ${path.join(root,'release')}`);
  process.exitCode=status;
}
