<script setup>
import {computed,ref,watch} from 'vue';
import {validAvatar} from '../lib/avatar.mjs';
const props=defineProps({src:{type:String,default:''},name:{type:String,default:'考研同学'},size:{type:Number,default:32}});
const failed=ref(false);watch(()=>props.src,()=>{failed.value=false;});
const usable=computed(()=>validAvatar(props.src)&&!failed.value);
const initial=computed(()=>Array.from(props.name.trim()||'学')[0]);
</script>
<template><span class="user-avatar" :style="{width:`${size}px`,height:`${size}px`}"><img v-if="usable" :src="src" :width="size" :height="size" alt="" @error="failed=true"><span v-else>{{initial}}</span></span></template>
