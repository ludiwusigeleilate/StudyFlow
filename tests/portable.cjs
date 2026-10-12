'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { cloudConfigPath } = require('../electron/portable-config.cjs');

const fixtureRoot = path.resolve('fixtures', 'studyflow');
const sourceRoot = path.join(fixtureRoot, 'source');
const downloadedDir = path.join(fixtureRoot, 'downloads');
const unpackedExe = path.join(fixtureRoot, 'temp', 'extracted', 'StudyFlow.exe');
const installedExe = path.join(fixtureRoot, 'installed', 'StudyFlow.exe');

assert.equal(
  cloudConfigPath({ development: true, sourceRoot }),
  path.join(sourceRoot, 'cloud', 'studyflow-cloud.json')
);
assert.equal(
  cloudConfigPath({ executablePath: unpackedExe, portableExecutableDir: downloadedDir }),
  path.join(downloadedDir, 'studyflow-cloud.json')
);
assert.equal(
  cloudConfigPath({ executablePath: installedExe }),
  path.join(fixtureRoot, 'installed', 'studyflow-cloud.json')
);

console.log('PASS PORTABLE: CloudBase public config resolves beside actual portable executable');
