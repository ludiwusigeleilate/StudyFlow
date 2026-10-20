<script setup>
import {computed} from 'vue';
import {inlineParts} from '../lib/study-document.mjs';
const props=defineProps({text:{type:String,default:''}});
const parts=computed(()=>inlineParts(props.text));
</script>
<template><template v-for="(part,index) in parts" :key="index"><code v-if="part.code" class="document-inline-code">{{part.text}}</code><strong v-else-if="part.strong">{{part.text}}</strong><em v-else-if="part.em">{{part.text}}</em><template v-else>{{part.text}}</template></template></template>
