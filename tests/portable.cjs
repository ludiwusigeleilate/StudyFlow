'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {cloudConfigPath}=require('../electron/portable-config.cjs');
assert.equal(cloudConfigPath({development:true,sourceRoot:'/work/studyflow'}),path.join('/work/studyflow','cloud','studyflow-cloud.json'));
assert.equal(cloudConfigPath({executablePath:'/temp/extracted/StudyFlow.exe',portableExecutableDir:'/downloads'}),path.join('/downloads','studyflow-cloud.json'));
assert.equal(cloudConfigPath({executablePath:'/apps/StudyFlow/StudyFlow.exe'}),path.join('/apps/StudyFlow','studyflow-cloud.json'));
console.log('PASS PORTABLE: CloudBase public config resolves beside actual portable executable');
