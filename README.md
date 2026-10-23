# StudyFlow

Windows 考研学习管理软件，基于 Electron、Vue 3、Vite、SQLite 与腾讯云 CloudBase PG。学习记录立即保存到本机；登录后自动同步，离线期间正常使用。

## 使用功能

- 自定义科目、考研倒计时、桌面任务浮窗；今日任务、固定/弹性计划、重复任务、日历与专注计时。
- 错题和笔记、知识点检索、掌握反馈、间隔复习与薄弱点追踪。
- 自适应七日排程与学习负荷预测；无需 AI 接口也能使用。
- 按账号隔离本地数据、后台自动同步、冲突选择、独立备份和历史恢复。
- 浅深主题、任务右键菜单、批量操作与删除撤销。
- 可选 AI 学习助手、模板排版与加密密钥保存；AI 自动规划和预览后动态调整。
- 图片笔记/手机拍照录题、长期目标和章节、常用时间表、周复盘、模考失分分析与任务联动。

## 快捷键

| 快捷键 | 操作 |
| --- | --- |
| Ctrl+K | 搜索任务和笔记 |
| Ctrl+N | 新建任务 |
| Ctrl+1/2/3 | 今日、计划、专注 |
| Ctrl+Z | 撤销最近一次删除 |
| Escape | 关闭弹窗 |

## 开发与验证

使用 Node.js 24：

```sh
npm ci
npm run dev
npm run verify
npx playwright install chromium
npm run test:ui
```

`verify` 包含功能单元/存储/同步测试与生产构建，UI 测试另外运行 Chromium。CI 对 main、codex 开发分支与 PR 执行 Windows 验证和打包。

## Windows 构建

本机双击 `build-local.cmd`，或执行 `npm run build:local`，可依次完成测试和安装包构建，无需 GitHub Actions。[本机构建说明](docs/LOCAL_BUILD.md)包含环境要求、验证内容与输出位置。

```sh
npm run build:win
npm run build:portable
```

构建不会自动发布 GitHub Releases。安装包在 `release`，Actions 的 `StudyFlow-Windows-install-QA` 提供对应 EXE 下载。正式签名和更新源未配置时，仍需真机验收。

## 数据与云配置

已有本地 SQLite 自动保留数据升级，迁移前保存独立副本。云项目使用发布者的客户端公共配置；登录获取的用户令牌另行加密保存。不要在代码、日志或配置中填写管理员 Key、云 SecretKey 或个人密码。

日常无需手动上传下载；同一字段并发修改会要求选择，本地备份在「设置与数据」中管理。账户注册与生产 RLS 依赖现有 CloudBase 项目设置。此次客户端升级不要求修改生产云表。

- [完整交付与验证说明](docs/FINAL_DELIVERY.md)
- [发布验收清单](docs/RELEASE_CHECKLIST.md)
- [CloudBase 初次配置](docs/CLOUDBASE_SETUP.md)
- [隐私说明](docs/PRIVACY.md)

## 手机端

安卓与 iOS 工程、构建和验收范围见 [手机端说明](docs/MOBILE.md)。手机代码通过独立 PR 验证；iOS 真机安装需要运营者配置签名和 App Group。

## 学习广场

电脑和安卓共用进度分享、公开打卡、鼓励、评论、举报与屏蔽。云端开通及验证见 [docs/LEARNING_SQUARE.md](docs/LEARNING_SQUARE.md)，增量 SQL 在 `cloud/studyflow_square.sql`。安装新版后仍需先执行云端升级，才会有真实的共享动态。

## 学习成长

电脑侧栏、手机“更多”中进入学习成长。功能入口、图片容量、AI 发送范围、跨版本同步与验证见 [docs/STUDY_GROWTH.md](docs/STUDY_GROWTH.md)。升级后再在所有设备使用新内容；拍照录题当前保存图片，不含 OCR。
