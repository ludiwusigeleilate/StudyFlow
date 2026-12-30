# StudyFlow Windows V1.5 RC 发布检查表

## 已实现且自动验证

- [x] 九个 Vue 页面、浅色/深色主题、克制的工作台样式、全局导航与空白新用户工作台
- [x] 固定/弹性计划、重复任务、冲突检测、离线排期预览
- [x] 番茄钟/计时、中断安全暂停、跨日分配、5/15 分钟休息和原生通知
- [x] 错题标签与间隔复习、日历打卡、7/28 天统计
- [x] 旧版 SQLite 原位升级到 v2，保留记录
- [x] 默认 10:00 提醒、托盘、可选开机启动
- [x] 本地 JSON 导出/导入、数据校验与覆盖确认
- [x] AI：OpenAI/DeepSeek/通义千问及自定义兼容 HTTPS、可选 Windows 加密密钥、离线建议
- [x] CloudBase PG 唯一云端：注册/登录、登录后改密码、加密令牌、RLS SQL 与模拟网络测试
- [x] 云账号私有本地 SQLite、旧访客区保留、恢复前检查点、历史 JSON 恢复
- [x] 逾期任务未来七天重排预览与人工采纳
- [x] 自助密码找回、账号二次认证注销、可选本地账号记录清除（模拟服务验证）
- [x] 多设备逐字段三方合并、原子版本检查、相同字段冲突选择与本地检查点
- [x] 云端最近 30 版本触发器及恢复界面、账号注销级联外键 SQL
- [x] HTTPS 更新源配置及 NSIS 更新检查、下载、确认安装代码
- [x] `npm run verify`：21 个脚本与 Vite 构建通过
- [x] `npm run test:ui`：Chromium 界面回归通过（已纳入 `windows-validation.yml`，Playwright 临时安装，不进入安装包依赖）
- [x] `npm run test:electron`：Electron 真窗口冒烟通过（隔离 `userData`，九页、夜读、preload IPC 与 SQLite 持久化；Windows 缩放下的人工走查仍待做）

## 面向其他学生正式公开发布前

- [ ] 在 Windows 10/11 真实设备运行 `npm ci && npm run build:win`，检查 `.exe` 安装/升级/卸载、高 DPI、输入法、主题和键盘
- [ ] 实测托盘、自启动、每日 10:00 通知、系统睡眠与唤醒、计时中断
- [ ] 升级旧 v0.5 SQLite，核对任务、笔记、历史专注和打卡；进行异常关闭恢复测试
- [ ] 在现有 CloudBase PG 环境实测 163/QQ 邮箱收码、登录与改密码；验证 2 个账号之间的 RLS 拒绝越权
- [ ] **重新执行 V1.5 CloudBase SQL**，执行只读的 `cloud/studyflow_cloudbase_pg_verify.sql` 并确认 5 项全为 `OK`
- [ ] 用真实邮箱验证找回密码、注销后两张学习数据表原子级联清理（先用专门测试账号）
- [ ] 用 2 台真实 Windows 设备，反复测试自动同步、离线重试、同字段冲突、版本恢复及升级保留数据
- [ ] 用有效 OpenAI Key 验证真实网络请求、额度限制和失败提示
- [ ] 制定统一云运营、数据删除、隐私/服务协议、备份方案和费用控制
- [ ] 对找回密码与注销做真实网络/邮件验证及安全审查
- [ ] 配置正式更新 HTTPS 发行源（`cloud/studyflow-updates.json`），上传签名后的 `.exe` 与 `latest.yml`，实际演练旧版升级
- [ ] Windows 代码签名证书与受信任分发地址，验证 SmartScreen 与更新来源
- [ ] 如发行 Tauri 轻量版，完成独立原生移植与 WebView2/Win10/Win11 真机兼容测试（当前仅 Electron 完整版）
- [ ] 屏幕阅读器（NVDA 等）人工走查与真实设备键盘验收（UI 自动化与键盘焦点回归已由 `tests/ui-smoke.cjs` 覆盖）

## 当前发行限制

Windows NSIS 跨平台打包需 Wine 或 Windows CI；此容器没有 Wine，也无法验证签名安装过程。官方 CloudBase SQL 迁移尚未在你的腾讯云项目执行；客户端更新源 URL 和代码签名证书也尚未提供。Tauri/WebView2 轻量版尚未移植；系统休眠期间追踪有效学习时长也未纳入专注计时范围。**模拟测试通过不等于可无条件公开发行。**
