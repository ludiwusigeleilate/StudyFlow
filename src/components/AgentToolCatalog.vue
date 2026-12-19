<script setup>
import {TOOL_REGISTRY} from '../lib/agent-tools.mjs';
defineProps({runs:{type:Array,default:()=>[]}});
const groups=[['read','读取学习资料'],['compute','分析与规划'],['write','执行与记录']];
const labels={get_user_profile:'学习档案',get_exam_goal:'考研目标',list_tasks:'任务清单',get_schedule:'日程查询',get_availability:'可用时间',get_fixed_events:'固定课程',get_study_history:'专注记录',get_learning_metrics:'学习指标',decompose_goal:'拆解学习目标',estimate_task_duration:'估算任务用时',calculate_free_slots:'计算空闲时段',generate_schedule:'生成学习排程',detect_schedule_conflicts:'检查时间冲突',preview_reschedule:'预览重新排程',analyze_plan_risk:'分析计划风险',generate_review:'生成学习复盘',create_task:'创建任务',update_task:'修改任务',update_task_status:'更新完成状态',apply_schedule_changes:'应用安排预览',start_study_session:'开始专注',finish_study_session:'结束专注',create_reminder:'任务提醒',save_user_preference:'保存学习偏好'};
</script>
<template>
 <details class="settings-section">
   <summary>工具与执行记录</summary>
   <p class="setting-hint">读取与分析只使用你本次允许的资料。修改安排先预览，确认后保存；专注由你主动开始或结束。</p>
   <section v-for="[kind,title] in groups" :key="kind" class="tool-catalog-group"><h3>{{title}}</h3><ul><li v-for="tool in TOOL_REGISTRY.filter(item=>item.kind===kind)" :key="tool.name"><div><strong>{{labels[tool.name]||tool.name}}</strong><span :class="['tool-status',tool.status]">{{tool.status==='available'?'可调用':tool.status==='workflow'?'通过确认流程':'待接通'}}</span></div><code>{{tool.name}}</code><p v-if="tool.reason">{{tool.reason}}</p></li></ul></section>
   <section class="tool-catalog-group"><h3>最近执行记录</h3><p v-if="!runs.length" class="setting-hint">还没有工具执行记录。工具调用后会记录结果，不保存提问原文或密钥。</p><ul v-else><li v-for="run in runs.slice(-20).reverse()" :key="run.requestId"><strong>{{labels[run.name]||run.name}}</strong><p>{{run.status==='failed'?'未成功执行':(run.idempotencyKey||TOOL_REGISTRY.find(tool=>tool.name===run.name)?.kind==='write')?'已确认保存':'已完成查询'}} · {{new Date(run.at).toLocaleString()}}</p></li></ul></section>
 </details>
</template>
