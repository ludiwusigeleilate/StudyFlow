# 本机一键测试与打包

Windows 下双击项目根目录的 `build-local.cmd`，或在项目目录运行：

```sh
npm run build:local
```

需要 Node.js 22.13 或更新版本，推荐 Node.js 24 LTS。首次安装依赖和下载构建工具需要联网，无需 GitHub 登录、Actions 额度或模型密钥。

入口按顺序安装锁定版本的依赖，运行核心测试、数据库/同步验证、手机数据兼容性测试、电脑/手机界面回归、原生桌面浮窗测试，生成 Windows 安装包后，再检查打包后的程序能否加载界面、SQLite、云服务和更新组件。任何一步失败都会停止，控制台保留错误。原生浮窗和打包后检查会短暂显示独立测试窗口，使用临时资料目录。

优先使用本机 Edge 做界面测试；未找到时自动安装 Playwright Chromium。命令行可用 `PLAYWRIGHT_EXECUTABLE_PATH` 指定其他兼容的 Chromium 浏览器。

成功后，双击入口会打开 `release` 文件夹，其中的 `StudyFlow Setup 1.5.0.exe` 是安装程序。测试截图保存在 `test-results`。构建生成的文件不加入源码；本入口仅在本机执行测试和打包。安装包未配置正式代码签名。

打包工具缓存保存在项目内的 `.cache/electron-builder`，避免用户缓存目录映射到其他磁盘时出现重命名错误；该目录已排除源码管理。

Windows 安装包仅包含主进程需要的运行依赖；Vue 和 Capacitor 在构建时编译进网页或原生工程，归为开发依赖。Electron 语言资源保留简体中文与美式英文，图标仅包含运行需要的 ICO/PNG。`npm run test:packaged` 可单独检查 `release/win-unpacked` 中的实际程序。

如果只需要重复运行界面回归：

```sh
npm run build
npx playwright install chromium
npm run test:local:ui
```

## 在 Windows 本机生成 Android APK

双击根目录的 `build-android.cmd`，或执行：

```sh
npm run build:android:local
```

入口安装锁定依赖，运行核心测试和手机数据兼容性测试，更新 Android 内的网页文件，再执行 release APK 构建、Lint 和可用的原生单元测试。release 开启代码和资源缩减，使用优化版 ProGuard 默认规则。任一步失败都会停止；成功后 APK 复制到 `release/StudyFlow-Android.apk`，也保留在 `android/app/build/outputs/apk/release/app-release.apk`。本机入口显式传入 `-PstudyflowLocalApk`，使用原有调试证书签名，可供安装测试；普通 release 构建不会自动使用调试证书。正式发行与升级需固定保管签名证书。

失败时保留上一次成功构建的安装包；已有文件不代表本轮构建成功，以控制台成功提示和文件更新时间为准。

本机需要 JDK 21、Android SDK Platform 36、Build Tools 35.0.0 和 platform-tools。可通过 `JAVA_HOME`、`ANDROID_HOME` 配置，或在不会提交的 `.cache/android-local.json` 中设置 `javaHome`、`sdkRoot`；相对路径以项目目录为准。本项目的独立 SDK 位于 `.cache/android-sdk`，Gradle 缓存位于 `.cache/gradle`。

构建进程将 Java 本地套接字临时文件放到 `.cache/java-tmp`，避免 Windows 用户临时目录映射导致 Gradle 的本地连接初始化失败。该设置仅用于本次构建进程。

SDK 命令行工具使用 [Google 官方固定版本 19.0（Windows）](https://dl.google.com/android/repository/commandlinetools-win-13114758_latest.zip)，解压到 `SDK目录/cmdline-tools/19.0`，安装依赖的命令如下（`SDK目录` 替换为实际目录）：

```sh
sdkmanager.bat --sdk_root="SDK目录" "platform-tools" "platforms;android-36" "build-tools;35.0.0"
```

首次准备和构建需要下载 SDK、Gradle 与 Maven 依赖。以后再次打包可以复用本机缓存，不需要 GitHub 账号、Actions 或开发者共享密钥。本入口不自动安装模拟器；完整 Android 原生仪器测试需连接手机或另行启动模拟器，再运行 `gradlew.bat :app:connectedDebugAndroidTest`。运行仪器测试会写入测试设备中的应用数据，宜使用一次性模拟器。

iOS 的原生构建需要 macOS、Xcode 和相应签名环境，参见 [手机端说明](MOBILE.md)。

以后可由 Windows 任务计划程序调用 `npm.cmd run build:local` 定时验证；需要全程有人登录的桌面会话来运行原生浮窗测试。

## 本次验证（2026-10-23）

Windows / Node.js 22.19：核心测试、广场数据库验证、手机数据兼容性、七组界面回归与原生桌面浮窗测试通过。修正构建缓存位置后，NSIS 安装包构建通过，生成 `release/StudyFlow Setup 1.5.0.exe`。

Android / JDK 21 / SDK 36：`npm run build:android:local` 完整通过，包括 34 个核心测试脚本、广场数据库验证、手机数据兼容性、APK 构建和 Lint。Gradle 单元测试任务当前为 `NO-SOURCE`，不计作原生仪器测试通过。生成 `release/StudyFlow-Android-debug.apk`（5,107,100 字节），调试签名 v2、归档完整性及与构建原件的 SHA256 一致性均核验通过；包名 `com.studyflow.mobile`，最低 API 24、目标 API 36。

本机未执行 Android 模拟器仪器测试或真机安装验收；iOS 未在本机构建。

## 体积优化验证（2026-10-24）

| 项目 | 优化前（字节） | 优化后（字节） |
| --- | ---: | ---: |
| Android APK | 5,107,100 | 1,782,644 |
| Windows 安装程序 | 120,246,129 | 105,448,021 |
| Windows 安装后文件 | 428,352,960 | 353,293,026 |
| Windows app.asar | 42,794,252 | 17,199,150 |

核心测试、广场数据库验证、手机兼容性、七组界面回归、原生浮窗及打包后实际程序检查通过。打包检查会拒绝依赖回退到项目的 `node_modules`，验证所有实际加载的依赖来自归档。Android release 构建、Lint、v2 签名、归档完整性及七个原生插件类保留均通过；原生单元测试任务仍为 `NO-SOURCE`，未执行真机或模拟器验收。资源保留文件 `android/app/src/main/res/raw/keep.xml` 显式保留按名称动态读取的通知图标，并核实它存在于最终 APK 中。

本次清理了已解压的 SDK 下载包、未使用的第二份命令行工具及验证后的 `release/win-unpacked`，合计 830,416,316 字节。安装程序、APK、SDK 19.0 工具和常用 Gradle 缓存保留。下次 Windows 构建会重新生成 `win-unpacked`；单独运行 `test:packaged` 前需要先执行 `npm run build:win`。
