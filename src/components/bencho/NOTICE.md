# Bencho 交互组件移植说明

本目录中的 Vue 3 组件移植自 **Bencho** 的公开交互区块：

- 项目：https://bencho.dev
- 仓库：https://github.com/cabralorenzo/bencho
- 许可证：MIT License（Copyright (c) 2026 Lorenzo Cabra，全文见同目录 `LICENSE`）

移植范围与改动：

- `RollingCounter.vue` ← Rolling counter（数字滚轮）
- `ChecklistRow.vue` ← Checklist（任务勾选）
- `StackedBars.vue` ← Stacked bars（堆叠柱状图）
- `LiquidToggle.vue` ← Liquid toggle（液体开关）
- `SeekSearch.vue` ← Seek（展开式搜索）
- `LabelInput.vue` ← Label input（上浮标签输入框）
- `SlideConfirm.vue` ← Slide to confirm（滑动确认）
- `OneTimeCode.vue` ← One-time code（六格验证码）
- `WakeSlider.vue` ← Wake slider（时长刻度）

以上组件依据 StudyFlow 的「纸墨 · 朱批」视觉语言重新实现为无第三方依赖的 Vue 3 单文件组件，并使用项目自身的颜色、字体与间距变量；未使用 Bencho 的名称、山羊标识或其站点图片。
