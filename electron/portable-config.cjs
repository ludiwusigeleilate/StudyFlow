'use strict';
const path=require('node:path');

// electron-builder portable extracts StudyFlow.exe to a temporary directory.
// The public config is next to the *downloaded* portable EXE, not process.execPath.
function cloudConfigPath({development=false,sourceRoot,executablePath,portableExecutableDir}={}){
  const location=development?path.join(sourceRoot,'cloud'):
    portableExecutableDir?path.resolve(portableExecutableDir):path.dirname(executablePath);
  return path.join(location,'studyflow-cloud.json');
}
module.exports={cloudConfigPath};
