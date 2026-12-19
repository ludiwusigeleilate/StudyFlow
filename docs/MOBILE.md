# StudyFlow 安卓与 iOS

手机端沿用电脑版的 Vue 学习页面和数据格式，使用 Capacitor 8 的原生容器。安卓最低 Android 7（API 24），iOS 主应用及 WidgetKit 小组件最低 iOS 16。学习助手保持底部导航；日历、统计、头像、账号与设置在右上角菜单。

## 功能

任务、说明和步骤、复制和批量添加、科目定制、计划与排程、自由专注和番茄钟、错题连续复习、笔记、日历、统计、头像、考研倒计时、AI 回答转笔记、JSON 导入/分享导出均复用现有学习逻辑。

手机本地使用原生 SQLite。不同云账号与访客独立保存；账号首次登录不自动上传访客资料，需在账号页主动复制。学习快照与同步基线/重试状态一起原子保存。原有 CloudBase 邮箱注册、登录、注销、密码流程和按用户 RLS 接口复用；自动同步前执行三方合并，冲突暂停供用户选择，不直接覆盖另一设备。

登录刷新令牌与勾选记住的个人模型密钥使用 iOS Keychain（ThisDeviceOnly）或 Android Keystore AES-GCM。密钥不进入 SQLite 学习快照、云同步、小组件或导出备份。模型服务仍是个人密钥模式，之前讨论的运营者共享代理尚未部署。

桌面小组件显示上次保存的任务与倒计时。Android 使用 AppWidgetProvider，支持从设置请求固定到桌面；iOS 使用独立 WidgetKit 扩展，支持主屏小/中组件与锁屏矩形组件。考试倒计时按日历天更新；任务数据来自最近一次打开软件后的保存/同步，不声称应用被关闭时仍持续云同步。点击组件回到应用。

每日通知使用系统本地通知，用户启用提醒或试发时才申请权限；提前安排未来 14 天的待办提示，修改计划后重新安排。番茄钟可安排完成通知，暂停/结束会取消。通知准确到达仍受系统省电、勿扰及通知权限影响。

主动锁屏/切到后台时保存计时检查点，进程仍在时恢复后按时间戳计算持续专注，番茄钟最多记 25 分钟。系统杀死应用后仅恢复已保存的时段，并安全暂停；不把未知的离线时长记为学习。后台停止云轮询，返回前台后自动检查变化。

## 构建

需要 Node.js 24、安卓 Java 21/SDK 36，iOS 需要 macOS 与满足 Capacitor 8 要求的 Xcode。

```sh
npm ci
npm run verify
npm run test:mobile
npx playwright install chromium
npm run test:mobile:ui
npm run mobile:sync
```

安卓测试包：`cd android && ./gradlew assembleDebug`。通过 debug keystore 签名，可以安装，但不是正式发布签名；不同构建机的 debug 签名可能不同。正式升级发行需由运营者保管固定签名证书。原生数据库、KeyStore 和小组件摘要可通过 `./gradlew :app:connectedDebugAndroidTest` 在一次性模拟器测试。

Windows 本机也可双击项目根目录的 `build-android.cmd`，或运行 `npm run build:android:local`，自动验证后生成经过代码和资源缩减的 `release/StudyFlow-Android.apk`。该入口使用 release 优化和本机调试证书，适合安装测试；不等于配置了正式发行签名。JDK/SDK 配置、缓存与本次实际验证结果见 [本机构建说明](LOCAL_BUILD.md)。

iOS：打开 `ios/App/App.xcodeproj` 的 App scheme。App 和 StudyFlowWidget target 必须选择同一 Team，注册 `com.studyflow.mobile`、`com.studyflow.mobile.widget` 和 `group.com.studyflow.mobile` App Group，并为两个 target 启用该 App Group。仓库不含签名证书、个人 Team ID、密钥或生产学习数据。无账号时可构建模拟器应用验证代码；该模拟器产物不能作为 iPhone 安装包。正式设备签名/TestFlight 需要用户自己的 Apple Developer 配置。

`.github/workflows/mobile-validation.yml` 分别执行网页回归、安卓构建与模拟器原生检查、iOS 主应用/小组件的无分发签名构建。桌面工作流仍独立运行。源码改动在独立手机分支，不修改生产云数据，不自动合并或上架。

## 验证边界

本地已验证共享学习回归、桌面 UI，以及 360/390/430px 竖屏和 667px 横屏的九页面、浅深主题、触屏菜单、任务新增/复制/重启、自定义科目、倒计时和后台计时恢复。移动存储/同步测试用模拟网络验证重启、账号隔离、同时编辑、冲突选择和失败时保留记录。

真实三端 CloudBase 同步、真实模型调用、手机后台杀进程、厂商省电、多种系统版本、iOS App Group 签名、小组件实际更新时间和正式安装升级均需要对应设备/账号验收。不能把模拟服务或浏览器布局验证当成真机通过。

## CI 模拟器环境

iOS 启动检查固定在 `macos-15`、Xcode 26.3、iOS 18.6 模拟器，避免 `macos-latest` 更新导致环境漂移。此前 macOS 26 / iOS 26.5 在应用安装前卡在 `CoreLocationMigrator`，主程序及 WidgetKit 编译成功。模拟器使用本地 ad hoc 签名测试 Keychain，不使用发布证书。SceneDelegate 与 storyboard 均使用注册原生插件的 StudyFlowViewController。脚本要求实际启动应用并检查 SQLite 初始化，不跳过失败；构建产物先单独保存，启动截图无论成功失败均上传，失败时记录不含凭据的固定原生诊断消息。该环境不代表最新 iOS 的真机兼容性已经验收。
