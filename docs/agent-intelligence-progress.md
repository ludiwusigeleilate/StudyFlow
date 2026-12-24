# 研序 StudyFlow · 小砚智能体增强开发进度

- 开发分支：`codex/agent-intelligence-v2`
- 基线提交：`4f972f30631ae94301d1a2ddac79e266641b0e0b`（原开发分支 `codex/kaoyan-agent-upgrade`）
- 实施计划：`StudyFlow-DeepSeek-Harness.md`（用户提供，2026-12-23）
- 开始日期：2026-12-23
- 约束：保留 LangGraph.js 与 Windows/安卓共用契约；自然语言意图由模型判断；写操作先预览、明确确认后保存；不提交密钥/私人配置，不生成安装包，不合并 `main`，不强推。

## 当前总体状态

| 阶段 | 状态 | 说明 |
| --- | --- | --- |
| 1 上下文与范围 | 已实施，核心与桌面 UI 验证通过 | 见下方阶段 1 |
| 2 冲突解释与替代方案 | 已实施，核心与桌面/390 手机 UI 验证通过 | 见下方阶段 2 |
| 3 组合操作与部分接受 | 已实施，核心与桌面/390 手机 UI 验证通过 | 见下方阶段 3 |
| 4 结果自检与纠错 | 已实施，核心与桌面/390 手机 UI 验证通过 | 见下方阶段 4 |
| 5 个性化滚动规划 | 纯模块与单元/口语回归通过；尚未接入小砚与写入流程 | 见下方阶段 5 |

> 本文件只记录实际运行过的验证。真实模型选工具准确率、Android 真机和安装包均未在本轮验证。

## 阶段 1：上下文、草稿续改与范围解析

### 改动范围

- `shared/assistant-routing.json`
  - 提示词新增 `references.pendingDraft / lastQuery / lastExecuted` 的区分规则、草稿续改协议 `draft:{mode:"revise",retain?}`、完整 selector 字段与排除项说明、数量/逾期边界规则。
  - 两个模型适配器（`electron/ai-service.cjs` 与 `src/mobile/ai-service.mjs`）都读取同一份 `assistant-routing.json`，已确认收到更新后的提示词；验证见 `tests/agent-tools.mjs`、`tests/ai-assistant-service.cjs`。
- `src/lib/assistant-actions.mjs`
  - selector 扩展为 `startDate/endDate/subjects/excludeSubjects/seriesId/excludeSeriesIds/excludeWeekdays/excludeIds`，`move_tasks/replan` 另支持 `timingState:"overdue"`，`edit_times` 另支持 `all:true`。
  - 新增草稿叠加续改：`draft.mode=revise` 以最新草稿 `after` 为起点；`retain` 仅保留匹配旧草稿变更，其余恢复原始数据；最终 `changes` 始终是原始数据到最终状态的完整差异，确认与撤销仍对比原始快照。
  - 新增 `revalidateAssistantProposal`：确认前、同步/监控变化时按原始数据重新计算草稿差异；草稿引用缺失/对象不在当前工作区/原任务已变化时拒绝。
  - `parseAssistantAnswer` 接受 `draft` 元数据；仅允许安排类动作；无草稿时拒绝 `revise`。
  - `buildAssistantQuestion` 支持独立 `references` 字段，不影响原有 `request/today/learning/history` 结构。
- `src/lib/agent-graph.mjs`
  - `actions:[]` 的 retain-only 草稿修订也进入 `buildProposal`、暂停在确认前；批准时只提交一次。
- `src/pages/StudyAI.vue`
  - 维护会话内 `lastQuery/lastExecuted` 引用，不跨新话题或账号切换携带；构建 `pendingDraft` 与 `references`。
  - 草稿修订完整预览写入 checkpoint，重启后可恢复并继续修订；确认/撤销后更新已执行批次引用。
  - UI 预览、同步失效监控、恢复逻辑统一使用 `revalidateAssistantProposal`。
- 新增测试：`tests/agent-intelligence-phase1.mjs`、`tests/agent-intelligence-ui.cjs`。

### 验收示例覆盖（模拟模型选工具，程序真实执行）

- 四天数学/英语共 8 项：数学 08:00、英语 19:00，各 60 分钟。
  1. “这四天都往后挪半小时” → 8 项，数学 08:30、英语 19:30。
  2. “英语再晚半小时，数学不变” → 8 项，数学 08:30、英语 20:00；模型用 `draft.mode=revise`，未重述数学，程序保留草稿中数学变更。
  3. “只保留英语的调整” → 4 项，英语 20:00，数学恢复 08:00；actions 可为空。
  4. 无关问答并入后再继续、刷新重启恢复后再继续；确认前任务零变化；确认后只写一次；整批撤销恢复原始 8 项。
- 替换语义：不带 `draft` 的新动作基于原始数据重新计算，不会叠加旧草稿。
- selector 实测：日期闭区间、科目、系列、`excludeSubjects`、`excludeSeriesIds`、`excludeWeekdays`（周三英语除外）、`excludeIds`。
- 历史错误边界：`list_tasks` 在局部只匹配 2 项时 `matchedCount=2`；未来未完成任务只能是 `upcoming`，只有 `timingState=overdue` 才算逾期；本地日期按设备时区。
- 草稿隔离：草稿引用当前工作区不存在的任务时拒绝应用。

### 运行命令与结果（2026-12-23）

- `npm ci`：通过（安装锁定依赖）。
- `npm run verify`：通过，退出码 0；包含全量 Node 测试、学习广场测试与 `vite build`。
- `node tests/agent-intelligence-phase1.mjs`：通过（草稿→相对修订→仅保留→确认/撤销；替换；selector；引用；数量/逾期；草稿隔离；LangGraph 仅修订确认）。
- `node tests/agent-intelligence-ui.cjs`：通过（1360×900、浅色、桌面场景；预览、无关问答保留草稿、相对修订、重启恢复、仅保留、确认、整批撤销）。
- `node tests/assistant-actions-ui.cjs`：通过（1440/390、明暗主题、既有预览/确认/撤销/重启/同步失效场景）。
- `node tests/agent-ui.cjs`：通过（1440/390/360、明暗主题、既有计划/复盘/偏好/导航场景）。
- `node tests/agent-write-ui.cjs`：通过（1440/390、既有写入工具场景）。
- 关键单元回归：`tests/assistant-actions.mjs`、`tests/agent-graph.mjs`、`tests/agent-tools.mjs`、`tests/agent-write-tools.mjs`、`tests/agent-checkpoint.mjs`、`tests/agent-core.mjs`、`tests/agent-skills.mjs`、`tests/ai-assistant-service.cjs` 均通过。

### 未验证 / 已知边界

- 以上“模型选择”均为测试桩固定回答，不是实际 DeepSeek/OpenAI/Qwen 调用；真实模型是否会稳定输出 `draft.mode=revise`/`retain` 与排除字段未验证。
- 新增 UI 场景本轮只在 1360×900 桌面浅色下运行；390 宽度与深色场景沿用既有 UI 套件，未新增阶段 1 专属手机截图。
- 未在 Android 真机、未在 Electron 打包程序内验证；未生成安装包。
- 草稿续改当前对 `nearestSlot` 明确拒绝并要求改用明确日期，阶段 2/3 再扩展；跨工具组合尚未打通。
- 阶段 2–5 尚未完成，见后续记录。

### 下一步

- 集成冲突解释与候选时段引擎，接入 `edit_times`/`move_tasks` 预览和点选重算，保证指定准确时间不暗中改期、无空档不循环调用模型。
- 之后实现同 ID 多动作合成、按日期分组清单、勾选/编辑/继续对话与部分接受；再做结果计数、同步差异、确认/撤销边界；最后接入滚动规划。

## 阶段 2：冲突解释与替代方案

### 改动范围

- 新增 `src/lib/agent-conflict.mjs`：纯函数冲突引擎，复用 `dayCapacity/freeSlots/timetableOccursOn` 与任务块/事件/依赖/截止校验。
  - `explainScheduleConflict`：列出任务、课表（含单双周/学期）、未完成提醒事件、容量冲突来源与原因。
  - `suggestConflictAlternatives`：同日优先最近可用候选（保留现有 10 分钟休息间隔），`allowNextDay` 显式开启时才找次日；无空档返回 `shortage`/日期级缺口；不改变请求日期。
  - `findNearestSlot`：最近空档搜索，排除自身、已选新时段、锁定/进行中任务，支持分段 `blockId`。
- `src/lib/assistant-actions.mjs`
  - `edit_times` 指定时间/平移冲突不再直接抛错，改为返回 `conflicts`（原因、占用来源、原安排、请求时段、候选、缺口）；不擅自改期，不写入。
  - 冲突预览 `changes` 不包含未解决冲突项；`applyAssistantActions` 遇到未解决冲突拒绝写入并提示先选候选。
  - 新增 `selectScheduleConflictCandidate`：点选候选后按原始数据重新校验并生成常规变更预览；同一批多任务已选候选参与后续占用；分段任务按 `blockId` 处理。
  - 草稿续改时发生冲突仍保留旧草稿差异，候选选择仍以原始数据为 before；确认/撤销一致。
- `src/pages/StudyAI.vue` / `src/agent.css`
  - 冲突面板：任务名、原安排、请求时段、冲突原因、占用来源、缺口、候选按钮；有未解决冲突时禁用确认按钮；点选候选后自动重算预览并更新恢复检查点。
- `shared/assistant-routing.json`
  - 提示模型：显式时间用 `edit_times set`；同时改日期先 `move_tasks` 再 `edit_times`；不得为避冲突擅自换时间；只有用户允许顺延才加 `allowNextDay:true`；冲突由程序展示候选。
- 新增测试：`tests/agent-conflict.mjs`、`tests/agent-intelligence-phase2.mjs`、`tests/agent-intelligence-phase2-ui.cjs`；`package.json` 的 `npm test` 已纳入冲突引擎与阶段 1/2 单元测试。
- 调整既有 `tests/assistant-actions.mjs` 两处断言：事件/课表冲突由“抛错”改为“返回冲突预览”（这是阶段 2 的有意行为变化）。

### 验收覆盖（模拟模型选工具，程序真实执行）

- 明天 19:00–20:00 晚课，英语 19:00 学 60 分钟：冲突面板显示晚课来源；候选为同日 20:10–21:10（10 分钟休息，晚于 20:00）；确认按钮禁用；点选候选后预览 1 项 20:10–21:10；确认写入、撤销恢复。
- 默认不跨日；`allowNextDay:true` 时追加次日 19:00–20:00 等候选；点选次日候选才改到次日。
- 同日其他固定任务、锁定任务、未完成提醒事件均参与占用；锁定任务不能被 selector 选中；候选避开它们。
- 全天无空档：返回 `shortage` 原因且无候选；确认仍禁用；不再次调用模型。
- 同一批两个任务先后选择候选：第一个已选时段参与第二个候选计算，不重叠。
- 跨天分段任务平移遇到周五晚课：报告冲突，不暗中挪到其他天或改原任务。
- 草稿续改时冲突：旧草稿 18:00 保留，19:00 冲突未解决不可确认；选候选后完整差异仍相对原始任务，可确认/撤销。
- UI：1360×900 浅色与 390×844 深色；冲突面板无横向溢出、确认禁用/启用、点选候选、确认、整批撤销；候选选择不触发模型调用。

### 运行命令与结果（2026-12-23）

- `node tests/agent-conflict.mjs`：通过（14 组纯引擎断言：来源、候选、事件、任务、占用、缺口、跨日、单双周、分段、依赖、最近空档、输入不可变）。
- `node tests/agent-intelligence-phase2.mjs`：通过（显式冲突、次日、占用、事件/缺口、批次候选、跨天分段、草稿冲突）。
- `node tests/agent-intelligence-phase2-ui.cjs`：通过（1360×900 浅色 + 390×844 深色；冲突→候选→确认→撤销、次日候选）。
- `node tests/agent-intelligence-phase1.mjs`、`node tests/assistant-actions.mjs`、`tests/agent-core.mjs` 等既有核心回归：通过。
- 既有 UI 套件 `assistant-actions-ui.cjs`、`agent-ui.cjs`、`agent-write-ui.cjs`、`agent-intelligence-ui.cjs`：通过。
- `npm run verify`：见阶段 2 提交前运行记录（本阶段已把新单测加入 `npm test` 后重新运行）。

### 未验证 / 已知边界

- 模型选工具仍为测试桩；真实模型是否总能选择 `edit_times set`、正确加 `allowNextDay` 未验证。
- 冲突候选当前主要用于 `edit_times` 与带明确 `timeWindow` 的 `move_tasks`；无时间窗口的显式 `move_tasks/replan` 放不下时仍沿用“无法放入目标日期”的错误反馈，不生成候选。
- 未在真机 Android、Electron 打包或真实同步服务上验证；未生成安装包。
- 分段任务候选选择只支持 `shift` 的 `blockId` 路径；多段 `set` 仍明确拒绝。

### 下一步

- 阶段 3：同 ID 多动作按顺序合成、最终差异校验、按日期分组清单、勾选与编辑、部分接受、确认一次/失败零写入/重复点击保护。

## 阶段 3：组合操作与部分接受

### 改动范围

- `src/lib/assistant-actions.mjs`
  - 同一批动作中的同一任务 ID 允许被多个动作按 `actions` 顺序引用；批量开始时先释放全部被操作任务的旧占用，再按顺序应用，避免交换时段或“先移动再定时”触发中间态误报冲突。
  - 最终 `changes` 按 ID 合并为相对原始数据的单一差异；同一任务不会重复出现在清单，也不会重复写入。
  - 新增 `refineScheduleSelection(state, proposal, selectedIds)`：按勾选子集重新计算结果，重新校验依赖；未勾选任务保持原始数据；保留冲突任务，避免通过取消勾选绕过冲突。
  - 新增 `overrideScheduleChange(state, proposal, taskId, patch)`：清单内单项编辑日期/开始/结束时间，重新按原始数据校验占用、容量与截止；通过已有 `overrides` 元数据进入重算、确认、恢复和撤销链路。
  - 预览返回 `counts: {matched, changed, unchanged, skipped, conflicts}`、`conflicts`、`skipped` 和按动作顺序的最终 `changes`；数字由实际结果生成。
  - `parse` 保留单次最多 3 个模型动作限制；同任务的多个动作在这一限制内组合，不扩大模型动作上限。
- `src/pages/StudyAI.vue` / `src/agent.css`
  - 预览按目标日期分组，显示每组数量；每项显示原安排、调整后、时长变化（保持/增加/减少），支持勾选/取消勾选；未勾选项保留在清单中并划线显示，确认只应用勾选项。
  - 每个已勾选项提供“编辑时间”：日期、开始、结束；保存后本地重算冲突/容量/依赖，不调用模型，不写数据。
  - 确认按钮在无勾选项时禁用；保留“补充条件”继续对话及取消；确认后仍只触发一次保存并可整批撤销。
- 新增测试：`tests/agent-intelligence-phase3.mjs`、`tests/agent-intelligence-phase3-ui.cjs`；`npm test` 纳入阶段 3 单测。

### 验收覆盖（模拟模型选工具，程序真实执行）

- “下周数学全部取消固定时间，英语每天晚上七点到八点，周三英语除外”：7 项数学清空 + 6 项英语 19:00–20:00 = 13 项；周三英语保持原时段；`counts.matched=13/changed=13/conflicts=0`；确认写入、整批撤销 13 项。
- “把明天数学移到后天并改成九点开始”：`move_tasks` 后接 `edit_times set 09:00` 引用同一 ID，只生成 1 项差异，最终日期为后天、时间 09:00–10:00；任务数不增加；只撤销 1 项。
- 两项任务同批交换时段：无重复任务拒绝、无中间态冲突误报，最终两项交换成功。
- 部分接受：4 项后移只勾选 2 项英语，仅 2 项变化，数学保持原安排；单项编辑时间后其余勾选项保留；取消勾选到 0 项时没有待保存变更。
- 依赖重校验：仅勾选被移动的后置任务时保持合法；取消勾选依赖导致前置晚于后续时拒绝该子集并提示前置/依赖。
- UI：1360×900 浅色 + 390×844 深色；日期分组标题与数量、逐项时长说明、勾选/取消勾选、未勾选项保留、连续两次同步点击确认只保存一次、单项编辑时间重算、继续对话仅保留英语、部分确认与整批撤销、无横向溢出。

### 运行命令与结果（2026-12-23）

- `node tests/agent-intelligence-phase3.mjs`：通过（13 项批量、同 ID 组合、交换、部分接受、单项编辑、依赖重校验）。
- `node tests/agent-intelligence-phase3-ui.cjs`：通过（桌面浅色与 390 深色、日期分组、勾选/取消、双点击、单项编辑、继续对话、部分保存、撤销）。
- `node tests/agent-conflict.mjs`、`tests/agent-intelligence-phase1.mjs`、`tests/agent-intelligence-phase2.mjs`、`tests/agent-intelligence-phase1/2-ui`：通过。
- 既有 UI 套件 `assistant-actions-ui.cjs`、`agent-ui.cjs`、`agent-write-ui.cjs`：通过。
- `npm run verify`：阶段 3 提交前执行；结果见提交说明/后续记录。

### 未验证 / 已知边界

- 真实模型能否正确按“先 move 再 edit”的动作顺序输出、是否稳定使用单任务差异仍属未验证；测试使用模拟回答。
- 跨工具创建和修改（create_task/update_task 与排期动作混用）尚未支持；单次模型动作上限仍为 3。
- 分段的逐块勾选/编辑仍通过继续对话；清单内单项编辑只支持单段任务。
- 未在真实 Android/Windows 打包程序、线上同步或真实模型上验证。

### 下一步

- 阶段 4：计数和写入范围核对、确认前差异/同步重预览、过期/重复/中断/断网等边界，以及口语回归集汇总。

## 阶段 4：结果自检与纠错

### 改动范围

- `src/lib/assistant-actions.mjs`
  - 预览 `counts` 由真实 `order/changes/conflicts` 计算：`matched/changed/unchanged/skipped/conflicts`；42 项创建等写入工具预览也附带 `counts`。
  - `describeScheduleStateChange(before, after)`：比较任务字段、增删任务、课表与日历事件，生成等待期外部变化摘要。
  - 草稿续改范围保护：显式 `ids` 只能引用当前 `pendingDraft.changes` 内的任务；若用户改口要加入新对象，模型须使用结构化 `selector` 或省略 `draft` 的完整替换预览。结构化 selector 仍可合法扩展科目/日期范围（口语回归 p1-03、p3-04 覆盖）。
  - `undoAssistantActions` 增加事件占用检查：撤销不把任务恢复到后来新增的未完成提醒事件时段；既有的后续手动修改、学习进度保留逻辑继续生效。
- `src/lib/agent-write-tools.mjs`
  - `previewWriteTool` 增加实际计数；42 项系列预览 `matched=42/changed=42`。
- `src/pages/StudyAI.vue` / `src/agent.css`
  - 预览显示程序统计条：`本次匹配 X 项 · 变更 X 项 · 未变化 X 项 · 跳过 X 项 · 冲突 X 项`，与对话区查询结果摘要分开。
  - 等待确认期间检测到外部任务/课表/事件变化时：展示具体差异（任务名、变化字段、新增/删除、课表/事件更新），按最新数据自动重算预览；重算仍不写入，并更新检查点 `proposal` 与 `baselineVersion`，用户必须再次确认。
  - 若无法重算（原任务被删除/状态改变等），旧预览作废且保留最新数据，明确提示重新提出需求。
  - 确认进行中（备份/保存未完成）检测到外部变化时立即作废旧预览，阻止旧快照覆盖新数据。
  - 模型校验失败重试一次；仍失败时旧草稿保留在页面中，显示具体错误；断网失败显示“重试这条请求”，不会生成预览或写入。
- `shared/assistant-routing.json`
  - 增加草稿续改显式 ID 边界、校验失败反馈处理、按真实结果说明数量、查询数量与变更数量分开的提示。
- 新增测试：`tests/agent-intelligence-phase4.mjs`、`tests/agent-intelligence-phase4-ui.cjs`。
- 口语回归：`tests/agent-speech-regressions.mjs` 实际运行 **39 条通过 / 1 条待集成 / 0 失败**（40 条，模拟模型回答 54 次，真实模型 0 次）。待集成项 `p4-08-sync-diff-repreview` 是确定性运行器尚未模拟 StudyAI watcher 自动刷新；UI 层已由 phase4-ui 实测，runner 侧不冒充通过（见 fixture pendingReason）。

### 验收覆盖（模拟模型选工具，程序真实执行）

- 14 天 × 3 科 = 42 项：`create_task_series` 真实展开 42 项，首日 11-04、末日 11-17，每天 3 项；`counts.matched=42/changed=42`；确认前零写入；确认后 42 项；撤销 42 项。
- 计数：两项目标中一项已在目标时间 → `matched=2/changed=1/unchanged=1`；读取范围仍为全局 3 项，写入范围 2 项；冲突无候选 → `matched=1/changed=0/conflicts=1` 并附缺口原因。
- 模型纠错：缺少 `mode`、不存在 ID、非法时间首次失败 → 图把原因作为 feedback 回传 → 模型修正一次 → 预览成功；连续两次错误 → failed，commit 0，错误说明具体原因。UI 中旧草稿在两次续改失败后仍保留。
- 范围保护：草稿续改显式 IDs 加入草稿外任务被拒绝并提示 selector/replace；合法的“改口只保留英语”“补充英语范围”通过口语回归。
- 确认前变化：任务状态/完成、已学分钟、事件、课表、删除任务均使旧预览不能按旧结果写入；失败零写入。
- 撤销保护：撤销不覆盖后续 `actual` 进度、手动改名、课表/任务占用变化，也不恢复到后来新增的事件时段。
- 同步差异重预览（UI）：后天原定 08:00–09:00 空闲，预览把数学挪到后天；确认前同步新增任务占用 08:00–09:00 → 提示差异并点名“外部加入·数学模考” → 自动重算为 09:10–10:10 → 用户确认后写入且不覆盖外部任务 → 撤销保留外部任务。
- UI 还验证：预览计数条、校验重试、连续失败保留旧草稿、断网后“重试这条请求”成功且不创建草稿；1360×900 浅色与 390×844 深色。

### 运行命令与结果（2026-12-23）

- `node tests/agent-intelligence-phase4.mjs`：通过（42 项、计数、范围保护、模型纠错、确认前状态变化、撤销保护、差异摘要）。
- `node tests/agent-intelligence-phase4-ui.cjs`：通过（1360 浅色 + 390 深色；同步差异重预览、确认/撤销、计数、纠错重试、失败保留草稿、断网重试）。
- `node tests/agent-speech-regressions.mjs`：通过（39/40；1 项为 runner 待补步骤；退出码 0）。
- `node tests/assistant-actions-ui.cjs`、`agent-ui.cjs`、`agent-write-ui.cjs`、phase1–3 UI：通过（其中既有“过期预览直接作废”断言已按新行为改为“重算预览并仍需确认”；确认进行中的变化仍作废并零写入）。
- `node tests/assistant-actions.mjs`、`agent-core.mjs`、`agent-graph.mjs`、`agent-tools.mjs`、`agent-write-tools.mjs`、`agent-checkpoint.mjs`、`plan-history.mjs` 及 phase1–4 单测：通过。
- `npm run verify`：阶段 4 提交前执行并记录（结果见最终交接报告/提交）。

### 未验证 / 已知边界

- 真实模型选择工具、真实同步服务/多端并发、Android 真机、Electron 打包程序仍未验证；测试使用模拟模型回答与本地事件回放。
- `p4-08` 在口语回归运行器里仍为 pending；UI watcher 已实测，但 runner 的 confirm 步未模拟刷新。
- 草稿续改“扩大范围”的自动判定只约束显式 IDs；若模型用结构化 selector 选错范围，仍需模型自身理解用户意图，程序按 selector 交集执行并展示清单。
- 账号切换保护复用账号/工作区隔离与检查点隔离测试；本轮未新增真实账号切换 UI 场景。

### 下一步

- 阶段 5：把已完成的滚动规划纯模块接入小砚工具/预览/确认/撤销与“复盘并安排未来七天”入口，并补真实 UI 回归。

## 阶段 5：个性化滚动规划

### 已完成（纯模块与测试，尚未接入小砚）

- 新增 `src/lib/agent-rolling-plan.mjs` 与 `tests/agent-rolling-plan.mjs`（由子代理完成，lead 复核并运行）。
- API：`buildRollingPlan(state,{startDate,days=7,now})`、`applyRollingPlan(state,plan,{now})`、`undoRollingPlan(state,plan)`；纯函数，无模型/网络/存储副作用。
- 150 分钟已学 40 分钟：保留 `minutes=150/actual=40/sessions`，用现有 `remainingMinutes=110` 约束，真实空档 110 分钟放在 `change.slot`，不把 `start/end` 与 `minutes` 冲突；次日重复实例仍 150。
- 复用 `weeklyReview`、`learningForecast`、`recentStudyEvidence`、`learningProfileForPlanning`/`bookTaskProgress`、`remainingWork`、`dayCapacity/freeSlots`；样本不足明确沿用原时长；通用任务不套考研；固定/锁定/专注中任务不被移动；覆盖依赖、截止、事件、单双周、缓冲、专注历史保留与安全撤销。
- 验证：`node tests/agent-rolling-plan.mjs` 通过；口语回归 phase 5 的 6 条真实纯函数场景通过（runner 0 次模型调用）。

### 尚未完成（Codex 接手重点）

- 尚未注册小砚工具/动作、接入 `StudyAI.vue` 预览/确认/撤销、`App.vue` apply/undo、checkpoint 恢复及账号同步；当前只能通过模块 API 调用，不能说“小砚已支持复盘并安排未来七天”。
- 尚未新增滚动规划 UI 回归；`tests/agent-speech-regressions.mjs` 的 phase5 只是纯函数链路验证。
- 需要决定已开始任务的 110 分钟是否要固定 `start/end`；当前方案只写日期/`remainingMinutes` 并在建议中展示真实空档，保留现有任务校验契约。若要固定 110 分钟块，需要同步调整 `validateTaskFields/normalizeTaskSchedule/taskDayView/dayCapacity` 等共享契约并补回归。
- 需为滚动规划入口明确“默认不后台调用模型、不自动改任务”；模型只负责判断是否调用规划工具，预览由程序生成，确认后走一次保存与整批撤销。

## 提交记录与最终交接（2026-12-23）

### 分支与提交

- 开发分支：`codex/agent-intelligence-v2`，从 `codex/kaoyan-agent-upgrade` 的 `4f972f3` 切出；未合并 `main`，未生成安装包，未提交密钥或私人配置。
- 提交：
  - `f2e1ca5` 阶段 1：上下文引用、草稿续改与范围解析
  - `8555230` 阶段 2：冲突解释、候选时段与点名选择
  - `80fc3fa` 阶段 3：日期分组、部分接受、清单内编辑
  - `a8b61e7` 阶段 4：真实计数、校验重试、同步差异重预览
  - `944ec03` 口语回归集与确定性运行器
  - 阶段 5 纯模块/测试与最终交接：本文件所在提交
- 说明：`package.json` 已将 phase1–4、冲突引擎、滚动规划纯模块与口语回归运行器纳入 `npm test`；UI 回归通过单独命令运行（见下）。

### 最终验证命令（2026-12-23）

- `npm run verify`：通过（退出码 0；包含全量 Node 测试、学习广场测试与 `vite build`）。
- `node tests/agent-speech-regressions.mjs`：通过（模拟模型选工具 39/40 通过、1 项 `p4-08` 运行器待补步骤、0 失败；真实模型/网络 0 次）。
- `node tests/agent-rolling-plan.mjs`：通过（滚动规划纯模块全部断言）。
- UI 套件（均在最终构建产物上运行）：`tests/assistant-actions-ui.cjs`、`tests/agent-ui.cjs`、`tests/agent-write-ui.cjs`、`tests/agent-intelligence-ui.cjs`、`tests/agent-intelligence-phase2-ui.cjs`、`tests/agent-intelligence-phase3-ui.cjs`、`tests/agent-intelligence-phase4-ui.cjs` 均通过。
  - 新增强的 agent-intelligence phase2/3/4 UI 套件覆盖 1360×900 浅色与 390×844 深色；phase1 新场景为 1360 浅色，桌面/手机主题沿用既有 `agent-ui.cjs`/`assistant-actions-ui.cjs`。

### 实际已交付能力

1. 模型输出结构化引用/筛选；程序解析真实 ID，区分待确认草稿、上次查询与上次已执行批次；草稿可叠加修订、按 `retain` 保留部分并恢复其余。
2. 指定时间冲突不默默改期：列出课表/任务/事件/容量来源、原安排、候选与缺口；用户点选候选或编辑时间后重新校验；草稿和确认始终对比原始数据。
3. 同一批同一任务可多动作按顺序合成一次差异（如先改日期再定点）；交换时段不误报中间态冲突；按日期分组、勾选、取消勾选重检依赖、清单内编辑、继续对话、一次确认、整批撤销。
4. 预览计数由真实结果生成；模型缺字段、非法 ID/日期、显式 ID 越界会收到校验反馈并重试一次；连续失败保留旧草稿并说明原因；确认前外部变化在被确认时重检，等待期自动展示差异并重算预览；撤销保留后来进度、手动修改和新增事件。
5. 口语回归集与确定性运行器：40 条，覆盖省略、纠正、否定、模糊日期、切换话题；模拟模型选工具与真实模型调用明确分开。
6. 滚动规划纯模块：150 分钟已学 40 分钟只保留/安排剩余 110 分钟，次日重复实例仍 150；保留专注历史；固定/锁定任务不被移动；样本不足沿用原时长；通用任务不假设考研。

### 尚未完成 / 明确未验证（交给 Codex）

- **阶段 5 尚未接入小砚与写入链路**：没有注册模型动作/工具、没有 `StudyAI.vue` 预览/确认/撤销/恢复、没有 `App.vue` apply/undo、没有 UI 回归；当前只有纯函数模块 API。必须继续完成后再称阶段 5 完成。
- 阶段 5 已开始任务的 110 分钟目前只写日期/`remainingMinutes`，真实空档展示在建议 `slot`，不写 `start/end`；若产品要求固定成 110 分钟块，需调整共享校验/归一化契约并补全回归。
- 真实模型（DeepSeek/OpenAI/Qwen）选工具准确率、是否稳定遵守 `draft.mode=revise`/`retain`/`allowNextDay`/动作顺序，均**未实际调用验证**；本轮所有“模型选择”均为 fixture 模拟回答。
- 未在 Android 真机、Windows Electron 打包程序、真实 CloudBase/Supabase 同步环境验证；仅本地浏览器 + 单元测试 + 构建。
- 未生成安装包；未合并 `main`；未强推。
- 口语回归运行器 `p4-08` 仍为 pending：UI watcher 已实测差异提示与自动重预览，但 runner 的 confirm 步未模拟该自动刷新流程；可在 runner 补 watcher 等价步骤后移除 pending/更新断言。
- 单次模型动作上限仍为 3；跨工具创建与排期混用尚未支持；分段任务的清单内单项编辑未支持（继续对话路径可用）。
- 账号切换：复用既有 workspace/checkpoint 隔离与阶段 1 草稿跨工作区拒绝测试；未新增真实账号切换 UI 自动化。

### 建议 Codex 接手顺序

1. 先读本文件、`shared/assistant-routing.json`、`src/lib/assistant-actions.mjs`（selector/草稿/冲突/override/selection/revalidate）、`src/lib/agent-conflict.mjs`、`src/lib/agent-rolling-plan.mjs`。
2. 在 `agent-graph.mjs`/`agent-tools.mjs`/`StudyAI.vue`/`App.vue` 注册并接通 `buildRollingPlan`：动作 → 预览（建议/原因/110 分钟槽位/跳过）→ 用户确认 → 单次保存 → 整批撤销 → checkpoint 恢复；确认走 `applyRollingPlan`，不要复用会拒绝有 `actual/session` 任务的 `update_task`/`move_tasks` 守卫。
3. 补阶段 5 UI 回归（1360/390、明暗主题）与失败/过期/账号隔离；更新口语回归 runner 的 `p4-08` 与 phase5 UI 断言。
4. 如需真实模型验证，先让用户明确预算与授权，仅用本机安全配置和合成数据，不提交密钥/真实学习记录。

## Codex 接续验收

基线 c7cc0f2。修复编辑时间、同步刷新后恢复全选的问题。重启仅恢复保留项。七日复盘通过 rolling_plan 进入现有审批流程，保留已学任务的总时长，建议空档与实际固定时段分开展示。task_batch 支持先改期或调整时段再创建任务，整批确认及撤销。分段任务可逐段编辑。单次普通安排最多 12 个动作，组合新增最多 30 项。

已执行 npm run verify，口语模拟 40 条通过，含同步重算。四组 agent-intelligence 界面脚本及 agent-ui、agent-write-ui、assistant-actions-ui 均通过。新增回归包括编辑后选择、同步重启、组合创建与撤销、七日复盘和 150 分钟已学 40 分钟的恢复确认。浏览器宽度模拟及合成数据，未覆盖生产同步和原生真机。
