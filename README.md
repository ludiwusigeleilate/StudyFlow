# StudyFlow — Windows 考研学习管理 V1.5 发布候选源码

面向个人及小范围内测学生的考研学习工作台。浅色/深色主题、灵活清单与固定日程、错题本、专注计时、提醒、月/年执行进度，以及可选的腾讯云 CloudBase 账号与云备份。

技术栈：Electron 44、Vue 3、Vite 8、SQLite、CloudBase 官方认证 SDK 与 Electron Updater。保留的 `public/studyflow.html` 用于旧数据兼容与初始化桥接。**当前为尚未完成 Windows 双机及真实云端端到端验收的发布候选源码，不是可直接公开发行的正式成品。**

## 界面与交互

V1.5 界面采用「纸墨 · 朱批」视觉方向：暖纸底、墨色文字、朱红批注、宋体标题与等宽数字，并提供深色夜读主题与 `<900px` 的顶部标签导航。九个页面、任务/记录编辑器与弹窗均已按该方向重写，原有功能与状态模型保持不变。

部分交互组件（数字滚轮、勾选清单、堆叠柱状图、液体开关、展开式搜索、上浮标签输入框、滑动确认、六格验证码、时长刻度）的交互概念移植自 [Bencho](https://github.com/cabralorenzo/bencho)（MIT），详见 [`src/components/bencho/NOTICE.md`](src/components/bencho/NOTICE.md) 与同目录 `LICENSE`。界面重做的已完成项与后续待办见 [`docs/UI_REDESIGN_TASKS.md`](docs/UI_REDESIGN_TASKS.md)。

## 已实现

| 模块 | 功能 |
| --- | --- |
| 今日总览 | 任务进度、周学习时长、连续学习天数、考试目标倒计时、打卡 |
| 学习计划 | 灵活/固定两种模式、重复任务、时间冲突检测、当日智能排期预览、逾期任务未来七天重排预览 |
| 专注计时 | 正计时、25 分钟番茄钟、有效时间记录、异常退出恢复、5/15 分钟休息与 Windows 通知 |
| 错题本 | 笔记和错题、标签检索、渐进复习提醒 |
| 月度/年度日历 | 每日打卡、学习时长、任务完成情况；自然月/年的到期任务执行率和分月对照 |
| AI 学习助手 | 离线提示、OpenAI、DeepSeek、通义千问及自定义公开 HTTPS OpenAI 兼容接口；密钥可选择只驻留内存或由 Windows DPAPI 加密保存在本机 |
| 云账号 | 腾讯云 CloudBase PG 邮箱验证码注册、密码登录、安全保存刷新令牌、登录后修改密码、邮箱找回密码、自助注销 |
| 数据安全 | 不同账号独立本地 SQLite、断网使用、自动云同步、逐字段三方合并/人工处理同字段冲突、最近 30 个云端快照版本、恢复前本地检查点、自选删除本机账号记录 |
| 软件更新 | 安装版支持 HTTPS 更新检查、下载、用户确认安装；需要发布者配置正式更新托管地址与代码签名 |

初次安装默认空白任务表，备考年份默认 2028；考试日期不预设。默认 10:00 通知，但**仅软件运行期间**可以发送；完全退出/关机后不会由服务器代发。窗口关闭到托盘会保持程序运行。

## Windows 开发和打包

需要 Node.js LTS 和相应构建环境。

```powershell
npm ci
npm run verify
npm run dev
```

可选界面回归：`npm run test:ui` 读取 `dist` 在 Chromium 中检查九个页面的布局与交互，`npm run test:electron` 在真实 Electron 窗口中以隔离数据目录做启动、九页与 SQLite 读写冒烟（需先 `npm run build`）。两者都需要 Playwright，安装方法见 [`docs/UI_REDESIGN_TASKS.md`](docs/UI_REDESIGN_TASKS.md)；GitHub 的 Windows 校验工作流会自动运行 `test:ui`。

Windows 安装程序：`npm run build:win`。免安装便携 EXE：`npm run build:portable`。成品位于 `release/`。在其他操作系统交叉打包可能需要额外构建组件；正式发布前需要 Windows 10/11 真机验收和代码签名。

如果开发电脑不是 Windows，可把源码放入自己的 GitHub 仓库并运行 `.github/workflows/windows-validation.yml`。该工作流只生成**待验收的未签名安装候选**，不会自动公开发布。正式自动更新可选择发行方自己的 HTTPS 文件服务器，或 `cloud/studyflow-updates.json` 中的 GitHub Releases（`provider: "github"`、`owner`、`repo`）配置。更新服务必须先创建正式、可持续访问的版本仓库并签名 installer；不可把此处的测试候选当成正式版。

## 腾讯云配置（唯一云后端）

1. 在腾讯云 CloudBase 创建 **PostgreSQL PG** 环境，完成邮箱身份源配置。
2. 在 SQL 编辑器执行 [`cloud/studyflow_cloudbase_pg.sql`](cloud/studyflow_cloudbase_pg.sql)，再执行只读的 [`cloud/studyflow_cloudbase_pg_verify.sql`](cloud/studyflow_cloudbase_pg_verify.sql)，确保五项 `OK`。即使执行过 V1.4 旧 SQL，也要重新执行。
3. 内置的 [`cloud/studyflow-cloud.json`](cloud/studyflow-cloud.json) 只保存公开 `anon` 客户端配置；便携版还可在 EXE 同级用同名配置文件覆盖。**不要把管理员 API Key、SecretId/SecretKey 放到安装包。**
4. 运行软件，在「账号中心」注册/登录。创建账号后进入专属空白本地工作区；如果旧版本有记录，可点击「复制旧版／访客区记录」。
5. 在两台电脑使用同一云账号，完成不同任务后等待自动同步；如同一字段被两台设备修改，账号中心会暂停同步并展示冲突选择。

详见 [`docs/CLOUDBASE_SETUP.md`](docs/CLOUDBASE_SETUP.md)。云端存储完整快照，但客户端按任务、笔记、计时、打卡及偏好字段进行三方合并；同字段并发修改需要人工选择。每次云快照更新保留最近 30 个历史版本。同步以保存后延迟约 18 秒及每两分钟轮询为主，不是毫秒级实时协作。请定期导出 JSON，并保留离线副本。

## 本地数据与备份

- 老版访客资料仍在 `userData/studyflow.sqlite`，不会在登录新账号时删除。
- 登录后独立的 SQLite 数据位于 `userData/profiles/<账号哈希>/studyflow.sqlite`。学习数据只保存在本 Windows 用户目录及用户主动选择的 CloudBase 备份中。
- 每次从文件/云端恢复前，会为当前账号生成本地 JSON 检查点，可在「设置与数据」中选择历史检查点恢复；不保证无上限磁盘空间足够，请定期导出备份并管理磁盘空间。
- AI 密钥与登录令牌分别加密存储，均**不包含在学习数据 JSON 导出与 CloudBase 上传中**。可在软件中清除模型 API Key 和退出云账号。
- 密码找回、改密和注销都依赖 CloudBase 邮件身份源。注销时如果选择同时清理本机，则会删除该账号的 SQLite 及本地检查点（其他账号和访客记录不受影响）。

## 为什么 EXE 仍然较大？

Electron 便携软件会捆绑 Chromium 和 Node.js，不能仅靠压缩网页代码大幅缩小。轻量需求可使用 `npm run build` 生成的 `dist/` **Web Lite**，部署到 HTTPS 静态站点后通过 Edge 安装为网页应用；它没有桌面 SQLite、Windows 原生通知、CloudBase 桌面账号同步或可配置的在线 AI API。不要混用两个版本的数据存储，迁移时用 JSON 导入/导出。

更小的原生 EXE 可另行移植到 Tauri/WebView2，但涉及 SQLite、原生通知、身份认证和系统加密存储；当前源码没有声称已完成 Tauri。Web Lite 体积小，但不等价于桌面完整版。

## 发布现状

`npm run verify` 执行 21 个测试脚本及网页生产构建；云网络与更新测试使用模拟服务。仍需：真实 163/QQ 邮箱验证、两名不同账号的 RLS 越权测试、两台 Windows 设备自动同步测试、注销/忘记密码端到端验证、隐私协议审查、正式更新托管地址、代码签名及安装/卸载验收。参见 [`docs/RELEASE_CHECKLIST.md`](docs/RELEASE_CHECKLIST.md) 与 [`docs/PRIVACY.md`](docs/PRIVACY.md)。
