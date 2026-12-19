<script setup>
import AppIcon from '../components/AppIcon.vue';
const emit=defineEmits(['navigate']);
const tools=[['focus','专注计时','按任务计时，也可以自由专注'],['notes','错题与笔记','记录、整理和复习学过的内容']];
</script>
<template><div class="native-page learning-hub"><header class="native-heading"><div><h1>学习</h1><p class="subtle">专注当下，回顾学过的内容。</p></div></header>
<div class="hub-grid"><button v-for="[id,name,description] in tools" :key="id" class="hub-item" :aria-label="name" @click="emit('navigate',id)"><span class="hub-icon"><AppIcon :name="id"/></span><span><strong>{{name}}</strong><small>{{description}}</small></span><span class="hub-chevron" aria-hidden="true">›</span></button></div></div></template>
