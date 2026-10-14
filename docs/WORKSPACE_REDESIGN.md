# StudyFlow 工作区设计与功能补齐

2026-10-14。本轮在已有蓝色主题、主导航学习助手、默认免费模型基础上完成。

## 产品对照

| 参考功能 | 已有产品 | StudyFlow 本轮实现 |
| --- | --- | --- |
| 任务说明 | Todoist：说明可写材料、链接及背景，并参与搜索 | 最多 4000 字；当日筛选和全局搜索覆盖说明 |
| 任务检查项 | TickTick：任务说明内支持 Check Items | 最多 20 个学习步骤；独立勾选，整项任务由用户确认完成 |
| 复制任务 | Todoist：复制任务并保留详情 | 右键打开新任务草稿，默认今天；清空完成状态、步骤进度、历史时长及关联复习任务，保存前可修改或取消 |

现有的重复任务、多行录入、番茄钟、自由专注、自动同步、错题复习和批量改期继续保留，未作为新增功能重复计算。步骤为任务内检查项，不具有独立日期、优先级或计时器。

官方参考：
- https://www.todoist.com/help/todoist/features/add-a-task-description-in-todoist-rOryWIHn
- https://www.todoist.com/help/todoist/features/add-or-manage-multiple-tasks-in-todoist-PcPoskdUp
- https://blog.ticktick.com/2020/12/18/ticktick-feature-review-2020/

## 前端设计原则

参考并应用以下现有 skill 的公开指导，没有声称安装它们的插件或改变本地技能系统：
- Anthropic frontend-design：https://github.com/anthropics/skills/tree/main/skills/frontend-design
- Vercel web-design-guidelines：https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines

视觉主题集中在 src/workspace.css，功能基础样式保留在 src/style.css。
- 背景 #F2F5FA、内容 #FFFFFF、导航 #172C49、正文 #20314B、次级文字 #66758C、强调 #355FB3。
- 中文以系统 UI 字体保证 Windows 可读性；标题 23–25px，任务 14px，正文/元信息 11–13px。
- 明确分隔导航和学习内容，深蓝只集中用于导航；内容区保留平静白色，不新增欢迎横幅、装饰统计卡或广告说明。
- 任务主体为扁平列表；笔记使用适合预览的双列内容卡，窄窗口改为单列。
- 主次按钮、输入框、日期控件和弹窗统一圆角与状态；菜单图标统一 24px 网格、1.8px 描边。
- 学习助手保持主导航。账号、备份、更新在设置；任务说明/步骤按需展开。
- 可见键盘焦点、图标按钮标签、头像尺寸、长文本换行、跳转主内容入口及 reduced-motion 规则保留。
- 用户选择 A「流动书页」图标：深蓝圆角底、白色打开的书与蓝色流动页。应用、Windows 安装包/快捷方式、托盘、标题栏、侧栏、网页 favicon 与 PWA 图标统一使用该标志；导航功能仍使用统一线性图标。

## 头像

设置 → 个人资料与学习目标 → 更换头像 → 保存个人资料。
接受 JPG、PNG、WebP，最大 5 MB；在浏览器内解码并居中裁为 160×160 JPEG，不修改用户原文件。
预览和移除均在点击保存后生效；没有图片或解码失败时以昵称首字显示。
头像作为个人资料进入本地 SQLite、JSON 备份和现有云同步；同步头像冲突显示预览，不直接显示长 Base64 内容。
不接受 SVG、远程图片 URL 或超出大小限制的备份头像。

## 验证与边界

- 真实 SQLite 重启测试覆盖头像、说明和步骤。
- 备份恢复保留新增内容，拒绝 SVG 头像。
- 三方合并覆盖头像、任务说明与步骤的独立字段编辑；步骤列表作为整字段处理，发生同时修改时依照已有冲突流程选择版本。
- UI 覆盖头像上传/预览/保存/重启/移除、说明与步骤录入、步骤进度、复制草稿取消/保存和既有学习流程。
- 浅深主题下八个主要页面检查 1360×860 / 880×600，另检查 960×720 的九页面可达性。
- Windows 安装包以最新提交 Actions 产物为准；用户设备真机、真实两设备云同步仍需实际验收。
- 全用户共享模型的服务端代理仍未部署，与本轮前端改造独立。

## A 图标资源

按用户选定的 A 候选生成独立透明 PNG，保留深蓝底、白色书页与蓝色流动页，去除候选标签；尺寸导出不改变标志。`assets/studyflow-large.png` 为 1024px，`assets/studyflow.png` 为 256px，PWA 图标为 192/512px。Windows ICO 包含 16/20/24/32/40/48/64/128/256px，已逐帧检查尺寸与透明通道。旧的未引用 S 字母 SVG 已删除。PWA 的圆角透明图标声明为 `any`，离线缓存版本更新并预缓存两个图标。Chromium 验证标题栏、侧栏图片解码和 favicon 可访问，并检查浅深主题、收起侧栏与最低窗口。
