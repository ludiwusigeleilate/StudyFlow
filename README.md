# 研序 · StudyFlow

研序将考研复习、日常任务、专注计时和错题笔记放在同一份日历中。Windows 和 Android 可以离线管理本地任务。智能体小砚需要单独配置模型。

## 试用考研规划

1. 在头像菜单进入设置，找到「可选考研工具」，勾选「显示考研倒计时、备考资料和章节进度」，保存设置。填写自己的科目和备考进度，录入固定课表。
2. 在小砚首页选择「安排下周复习」或「复盘近七天」。点击只会填入示例，可以修改后再发送。
3. 试着说「从明天开始连续两周，每天数学和 408 各一小时，英语半小时」。在预览中检查日期和时段，也可以补充「只把英语挪到晚上」。确认后才会保存安排。

小砚通过 LangGraph.js 调用查询、计算和修改工具。模型理解需求，程序按日程核对任务和空档。校验失败时允许模型根据错误修正一次。发送前请留意，学习资料、对话历史和主动附加的图片可能发送到所选模型服务，调用按服务商规则计费。

## 开发与验证

使用 Node.js 22.19 或兼容版本。在项目根目录执行以下命令。

```sh
npm ci
npm run verify
npx playwright install chromium
npm run test:local:ui
npm run dev
```

可选的真实模型回归使用模拟日程。将自己的 `DEEPSEEK_API_KEY` 保存在本地 `.env.local` 后执行 `node scripts/live-agent-test.mjs`。测试会产生模型用量，请勿提交密钥或测试日志。

## 本地构建

Windows 运行 `build-local.cmd`，Android 运行 `build-android.cmd`。Android 需要 JDK 21 和 Android SDK。详见[本机构建说明](docs/LOCAL_BUILD.md)。

## 云端配置

公开分支使用文档示例地址 `192.0.2.1`，默认仅供本地体验。云端登录和同步需要自行部署 [PostgreSQL 账号服务](server/README.md)，并把客户端和服务端的示例地址替换为自己的服务地址。正式环境应配置 HTTPS。数据库密码、签名密钥和邮件凭据只保存在服务端。

旧版 CloudBase 和 Supabase 文档供迁移参考。
