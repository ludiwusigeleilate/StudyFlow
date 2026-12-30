// 仅用于 Electron 真窗口冒烟：先把 userData 指向隔离目录，再加载真实主进程入口。
const { app } = require('electron');
const path = require('node:path');

if (!process.env.STUDYFLOW_SMOKE_USER_DATA) throw new Error('缺少 STUDYFLOW_SMOKE_USER_DATA');

app.setPath('userData', process.env.STUDYFLOW_SMOKE_USER_DATA);
app.setPath('sessionData', path.join(process.env.STUDYFLOW_SMOKE_USER_DATA, 'session-data'));
app.disableHardwareAcceleration();
require(path.join(__dirname, '..', 'electron', 'main.cjs'));
