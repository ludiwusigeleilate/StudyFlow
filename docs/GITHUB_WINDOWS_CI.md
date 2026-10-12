# StudyFlow Windows 构建与验收

本说明针对独立的 `StudyFlow` GitHub 仓库。建议开发阶段将**源码仓库设为 Private**。当前 `1.5.0-rc.1` 仍是待 Windows 真机验收的候选版，不代表已经正式发布。

## 首次接入

1. 在 GitHub 创建**空的私有** `StudyFlow` 仓库，不选 README、.gitignore 或 License（本项目自带这些开发配置中的必要文件）。
2. 将本项目根目录的文件和隐藏的 `.github` 文件夹完整提交到仓库 `main` 分支。请勿提交 `node_modules`、`dist`、`release`、本地 SQLite 文件、任何 AI API Key、GitHub token、腾讯云管理员密钥或 Windows 代码签名证书。
3. GitHub 仓库的 **Actions** 页运行 `StudyFlow Windows validation` 工作流。向 `main` 推送时也会触发。
4. 工作流在 GitHub 托管的 Windows 机器执行 `npm ci`、`npm run verify`、`npm run build:win`，成功后产生保留 7 天的测试工件 `StudyFlow-Windows-install-QA`。
5. 下载并解压该测试工件，在自己的 Windows 10/11 电脑上进行安装与功能验收。**它是未签名的 QA 安装包，Windows 可能显示 SmartScreen 提示，不应直接当作已验证正式版公开传播。**

## 真机验收清单

- 安装、启动、关闭、再次启动、卸载；多次启动无卡顿或白屏。
- 浅色/深色切换；今日总览、学习计划、番茄钟、月/年日历、统计、笔记与错题、每日打卡、提醒与托盘。
- SQLite 本地保存、JSON 导出/导入、关闭软件后数据仍在；双账号本地数据相互隔离。
- 使用腾讯云 CloudBase 的两个**测试账号**验证注册、邮箱验证码、登录、找回密码、修改密码、注销账号（谨慎使用测试数据）。
- 在 CloudBase PG SQL 控制台应用 `cloud/studyflow_cloudbase_pg.sql` 的最新结构/策略，然后执行 `cloud/studyflow_cloudbase_pg_verify.sql`，确认检查项通过。
- 两台机器或两个独立测试环境登录同一个测试账号，验证首次上传、下载、并发冲突选择、断网后补同步、历史版本恢复和多用户行级隔离。
- 自行填入 OpenAI、DeepSeek、通义千问或 OpenAI 兼容模型的测试密钥，分别验证接口失败与成功场景，并检查密钥不会进入 JSON 备份或云同步。
- 日程提醒要通过跨越提醒触发时间的真机测试；无法仅依靠单元测试证明系统通知可靠。

## 更新与正式发布

`cloud/studyflow-updates.json` 默认未配置远程更新源，自动更新保持关闭。**私有源码仓库中的 GitHub Release 不适合作为无需登录凭证的普通用户自动更新源**。公开发行时，应使用可公开下载的 GitHub Release 仓库或可信 HTTPS 更新服务器，并在充分验证后配置来源。

公开发布前还要确定版本号、支持的 Windows 版本、隐私说明及是否进行 Windows 代码签名。缺少签名证书不影响内部功能测试，但会影响普通用户的安装体验。
