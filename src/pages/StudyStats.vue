<script setup>
import {subjectColor} from '../lib/subjects.mjs';
import {useToday} from '../lib/day-clock.mjs';
import {computed,ref} from 'vue';
import {learningForecast} from '../lib/learning.mjs';
import {dayMinutes,periodStats,rangeDays,monthDates,shiftMonth,planProgress,yearPlanProgress} from '../lib/metrics.mjs';
const props=defineProps({state:{type:Object,required:true},reviewRange:Object});
const forecast=computed(()=>learningForecast(props.state,today.value));
const range=ref(props.reviewRange?'review':'week');
const today=useToday();
const selectedMonth=ref(today.value.slice(0,7));
const selectedYear=ref(Number(today.value.slice(0,4)));
const days=computed(()=>{
  if(range.value==='review'){
    const {start,end}=props.reviewRange;
    return rangeDays(end,Math.round((Date.parse(end)-Date.parse(start))/86400000)+1);
  }
  if(range.value==='week')return rangeDays(today.value,7);
  if(range.value==='fourWeeks')return rangeDays(today.value,28);
  if(range.value==='month')return monthDates(selectedMonth.value).dates;
  return Array.from({length:12},(_,index)=>monthDates(`${selectedYear.value}-${String(index+1).padStart(2,'0')}`).dates).flat();
});
const pastDays=computed(()=>days.value.filter(day=>day<=today.value));
const statsState=computed(()=>{
  const subjects=range.value==='review'&&props.reviewRange.subjects;
  if(!subjects?.length)return props.state;
  return {...props.state,subjects,tasks:props.state.tasks.filter(t=>subjects.includes(t.subject)),sessions:props.state.sessions.filter(s=>subjects.includes(s.subject))};
});
const summary=computed(()=>periodStats(statsState.value,pastDays.value));
const plan=computed(()=>planProgress(statsState.value.tasks.filter(t=>days.value.includes(t.due)),range.value==='review'?pastDays.value.at(-1)||today.value:today.value));
const annual=computed(()=>yearPlanProgress(props.state,selectedYear.value,today.value));
const annualView=computed(()=>range.value==='year');
const values=computed(()=>{
  if(range.value==='week')return days.value.map(day=>({label:`${Number(day.slice(5,7))}/${Number(day.slice(8))}`,value:dayMinutes(statsState.value.sessions,day),text:`${dayMinutes(statsState.value.sessions,day)}`}));
  if(range.value==='year')return annual.value.months.map(item=>({label:`${Number(item.month.slice(5))}月`,value:item.percentage??0,text:item.percentage===null?'—':`${item.percentage}%`}));
  const chunks=[];
  for(let index=0;index<days.value.length;index+=7){
    const dates=days.value.slice(index,index+7);
    const value=dates.reduce((sum,day)=>sum+dayMinutes(statsState.value.sessions,day),0);
    chunks.push({label:`第${chunks.length+1}段`,value,text:`${value}`});
  }
  return chunks;
});
const maxValue=computed(()=>annualView.value?100:Math.max(60,...values.value.map(v=>v.value)));
const title=computed(()=>range.value==='review'?`${props.reviewRange.start} 至 ${props.reviewRange.end}`:range.value==='year'?`${selectedYear.value} 年度`:range.value==='month'?`${selectedMonth.value} 自然月`:range.value==='fourWeeks'?'最近 28 天':'最近 7 天');
</script>
<template>
<div class="native-page stats-page"><header class="native-heading"><div><div class="eyebrow">执行情况 / 数据统计</div><h1>学习数据统计</h1></div><div class="plan-mode-tabs stats-period-tabs"><button v-if="reviewRange" :class="{active:range==='review'}" @click="range='review'">复盘区间</button><button :class="{active:range==='week'}" @click="range='week'">近 7 天</button><button :class="{active:range==='fourWeeks'}" @click="range='fourWeeks'">近 28 天</button><button :class="{active:range==='month'}" @click="range='month'">月度</button><button :class="{active:range==='year'}" @click="range='year'">年度</button></div></header>
 <div v-if="range==='month'||range==='year'" class="stats-period-nav"><strong>{{title}}</strong><div class="calendar-month-nav"><button class="tiny-action" @click="range==='month'?selectedMonth=shiftMonth(selectedMonth,-1):selectedYear=Math.max(2000,selectedYear-1)">‹ 上一{{range==='month'?'月':'年'}}</button><button class="tiny-action" @click="range==='month'?selectedMonth=shiftMonth(selectedMonth,1):selectedYear=Math.min(2100,selectedYear+1)">下一{{range==='month'?'月':'年'}} ›</button></div></div>
 <p v-if="range==='review'" class="setting-hint">{{title}} · {{reviewRange.subjects?.join("、")||"全部科目"}}</p>
 <div class="metric-grid"><div class="metric-card"><div class="metric-caption">计划执行率<span class="metric-icon">✓</span></div><strong>{{plan.percentage===null?'—':`${plan.percentage}%`}}</strong><small>已完成 {{plan.completed}} / 到期 {{plan.due}} 项</small></div><div class="metric-card"><div class="metric-caption">到期未完成<span class="metric-icon">▤</span></div><strong>{{plan.pending}}<em> 项</em></strong><small>另有未来待执行 {{plan.upcoming}} 项</small></div><div class="metric-card"><div class="metric-caption">有效学习时长<span class="metric-icon">◷</span></div><strong>{{(summary.total/60).toFixed(1)}}<em> 小时</em></strong><small>实际已记录 {{summary.total}} 分钟</small></div><div class="metric-card"><div class="metric-caption">平均每日专注<span class="metric-icon">▥</span></div><strong>{{summary.avg}}<em> 分</em></strong><small>仅以已到达日期计算</small></div></div>
 <p class="setting-hint">当前区间另有暂停 {{plan.paused}} 项、跳过 {{plan.skipped}} 项，单独统计；每项分段任务按首个计划日期计数一次。</p>
 <div class="stats-columns"><section class="sf-panel"><div class="panel-heading"><div><h3>{{annualView?'逐月计划执行率':'有效学习时长趋势'}}</h3><p>{{annualView?'各自然月已完成 / 已到期任务，单位为百分比':'按实际专注记录，单位为分钟'}}</p></div></div><p v-if="!summary.total&&!annualView" class="empty-state">还没有专注记录。完成一次计时后，这里会显示学习趋势。</p><div v-else class="stats-native-chart" :class="{'stats-year-chart':annualView}"><div v-for="item in values" :key="item.label" class="stats-native-col"><span>{{item.text}}</span><div class="stats-native-track"><div :style="{height:`${Math.max(item.value?4:0,item.value/maxValue*100)}%`,background:annualView?'var(--blue)':undefined}"></div></div><small>{{item.label}}</small></div></div><p class="chart-explanation">{{annualView?'“—”表示该月还没有到期或提前完成的任务；未来计划不会拉低完成率。':'图表仅使用已保存的计时记录，不会把计划时长当作实际学习时长。'}}</p></section>
 <section class="sf-panel"><div class="panel-heading"><div><h3>各科学习占比</h3><p>当前统计区间：{{title}}</p></div></div><p v-if="!summary.total" class="empty-state">暂无学科时长。</p><div v-for="item in (summary.total?summary.subjects:[])" :key="item.subject" class="stats-subject-row"><div><span class="stats-subject-dot" :style="{background:subjectColor(item.subject)}"></span><strong>{{item.subject}}</strong><small>{{item.minutes}} 分</small></div><div class="stats-subject-track"><div :style="{width:`${summary.total?item.minutes/summary.total*100:0}%`,background:subjectColor(item.subject)}"></div></div><span>{{summary.total?Math.round(item.minutes/summary.total*100):0}}%</span></div></section></div>
 <details class="forecast-details"><summary>学习负荷与进度预测</summary><section class="sf-panel prediction-panel"><div class="panel-heading"><div><h3>学习负荷与进度预测</h3><p>以现有任务和真实专注记录估算，随学习进度更新。</p></div><span class="soft-pill" :class="{'insight-risk':forecast.risk!=='steady'}">{{({steady:'节奏平稳',backlog:'有任务积压',pace:'进度偏慢',expired:'目标已到期',insufficient:'记录不足'})[forecast.risk]}}</span></div><div class="forecast-grid"><div><small>估算剩余工作量</small><strong>{{(forecast.remaining/60).toFixed(1)}} 小时</strong><small>已扣除任务记录的学习时间</small></div><div><small>预计完成现有任务</small><strong>{{forecast.completionDate||'记录不足'}}</strong><small>{{forecast.completionDate?`按近 14 天每日约 ${forecast.pace} 分钟`:'需要至少 3 个学习日的计时记录'}}</small></div><div><small>目标要求每日投入</small><strong>{{forecast.targetNeed===null?'—':`${forecast.targetNeed} 分钟`}}</strong><small>按剩余考试天数估算，不是学习上限</small></div></div><p class="chart-explanation">{{forecast.explanation}} 未来新增内容、复习质量和休息变化未纳入，结果会随记录改变。</p><div class="insight-list"><p v-for="advice in forecast.suggestions" :key="advice">{{advice}}</p></div></section></details>
</div>
</template>
