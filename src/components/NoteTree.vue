<script setup>
defineProps({nodes:Map,selected:Array});
defineEmits(['choose']);
</script>
<template>
<ul class="shelf-tree">
 <li v-for="node of nodes.values()" :key="node.name">
  <details v-if="node.children.size" :open="node.path.every((v,i)=>selected[i]===v)">
    <summary><button type="button" :class="{selected:node.path.length===selected.length&&node.path.every((v,i)=>selected[i]===v)}" @click.prevent="$event.currentTarget.closest('details').open=true;$emit('choose',node.path)">{{node.name}}</button></summary>
    <NoteTree :nodes="node.children" :selected="selected" @choose="$emit('choose',$event)"/>
  </details>
  <button v-else class="shelf-leaf" :class="{selected:node.path.every((v,i)=>selected[i]===v)}" @click="$emit('choose',node.path)">{{node.name}}</button>
 </li>
</ul>
</template>