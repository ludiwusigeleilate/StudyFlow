'use strict';
const { spawnSync }=require('node:child_process');
const path=require('node:path');
// A portable target has no installer/uninstaller, and can be built on Linux.
// Use a moderate archive level: the default 7z -mx=9 is disproportionately
// slow for the full Electron runtime in constrained cross-build environments.
const builderCli=path.join(path.dirname(require.resolve('electron-builder/package.json')),'cli.js');
const result=spawnSync(process.execPath,[builderCli,'--win','portable','--x64'],{
  stdio:'inherit',env:{...process.env,ELECTRON_BUILDER_COMPRESSION_LEVEL:'4'},
});
if(result.error){console.error('Windows 便携版构建失败：',result.error.message);process.exit(1);}
process.exit(result.status ?? 1);
