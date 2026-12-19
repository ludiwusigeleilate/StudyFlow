<script setup>
import {computed} from 'vue';
import guide from '../../shared/kaoyan-guide.json';
import {buildExamPreparation} from '../lib/kaoyan-guide.mjs';
import {useToday} from '../lib/day-clock.mjs';
const props=defineProps({state:{type:Object,required:true}});
const today=useToday();
const preparation=computed(()=>{today.value;return buildExamPreparation(props.state);});
</script>
<template>
  <details class="exam-preparation-guide settings-section">
    <summary>内置备考方法与参考来源</summary>
    <p class="setting-hint">基础 → 强化 → 真题 → 考前巩固，按你的进度、科目与课表调整。当前参考阶段：{{preparation.stage}}。这是按{{preparation.dateEstimated?'预计考试日期':'考试日期'}}估算的建议，不代表已掌握程度。</p>
    <p class="setting-hint">资料整理于 {{guide.version}}，不是实时联网查询。机构经验仅供参考；考试日期、科目与招生要求请核对研招网和目标院校。</p>
    <p v-for="source in guide.sources" :key="source.id" class="setting-hint"><a :href="source.url" target="_blank" rel="noopener noreferrer">[{{source.id}}] {{source.title}}</a><br>{{source.publisher}} · {{source.published}}<br>{{source.summary}}</p>
  </details>
</template>
