# 本机一键测试与打包

Windows 下双击项目根目录的 `build-local.cmd`，或在项目目录运行：

```sh
npm run build:local
```

需要 Node.js 22.13 或更新版本，推荐 Node.js 24 LTS。首次安装依赖和下载构建工具需要联网，无需 GitHub 登录、Actions 额度或模型密钥。

入口按顺序安装锁定版本的依赖，运行核心测试、数据库/同步验证、手机数据兼容性测试、电脑/手机界面回归、原生桌面浮窗测试，最后生成 Windows 安装包。任何一步失败都会停止，控制台保留错误。原生浮窗测试会短暂显示一个独立测试窗口，使用临时资料目录。

优先使用本机 Edge 做界面测试；未找到时自动安装 Playwright Chromium。命令行可用 `PLAYWRIGHT_EXECUTABLE_PATH` 指定其他兼容的 Chromium 浏览器。

成功后，双击入口会打开 `release` 文件夹，其中的 `StudyFlow Setup 1.5.0.exe` 是安装程序。测试截图保存在 `test-results`。构建生成的文件不加入源码；本入口仅在本机执行测试和打包。安装包未配置正式代码签名。

打包工具缓存保存在项目内的 `.cache/electron-builder`，避免用户缓存目录映射到其他磁盘时出现重命名错误；该目录已排除源码管理。

如果只需要重复运行界面回归：

```sh
npm run build
npx playwright install chromium
npm run test:local:ui
```

本机 Android 构建另外需要 JDK 21 和 Android SDK，准备好环境后运行 `npm run mobile:android`，APK 在 `android/app/build/outputs/apk/debug/`。iOS 的原生构建需要 macOS、Xcode 和相应签名环境，参见 [手机端说明](MOBILE.md)。

以后可由 Windows 任务计划程序调用 `npm.cmd run build:local` 定时验证；需要全程有人登录的桌面会话来运行原生浮窗测试。

## 本次验证（2026-10-23）

Windows / Node.js 22.19：33 个核心测试脚本、广场数据库验证、手机数据兼容性、七组界面回归与原生桌面浮窗测试通过。修正构建缓存位置后，NSIS 安装包构建通过，生成 `release/StudyFlow Setup 1.5.0.exe`。Android SDK 未安装，本机未构建 APK；iOS 未在本机构建。
