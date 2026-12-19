<script setup>
import {computed} from 'vue';
import {getDailyQuote} from '../lib/daily-quote.mjs';
import AppIcon from './AppIcon.vue';
import WatercolorArt from './WatercolorArt.vue';
const props=defineProps({date:{type:String,required:true},appearance:{type:String,default:'journal'}});
const quote=computed(()=>getDailyQuote(props.date));
</script>

<template>
  <figure class="daily-quote" :data-quote-id="quote.id">
    <figcaption class="daily-quote-caption"><AppIcon :name="appearance==='ghibli'?'growth':'notes'"/><span>每日格言</span><time :datetime="date">{{date.slice(5).replace('-',' / ')}}</time></figcaption>
    <div class="daily-quote-body"><WatercolorArt v-if="appearance!=='ghibli'" class="quote-art" kind="cup"/><svg v-else class="quote-art quote-leaf" viewBox="0 0 90 95" aria-hidden="true"><path d="M43 85c3-32 7-49 17-71m-12 48-21-18m25 1 16-17" fill="none" stroke="#69865b" stroke-width="1.6" stroke-linecap="round"/><path d="M47 64C28 62 19 47 23 35c14 3 24 14 24 29Zm5-19c15-3 25-14 23-27-15 1-24 10-23 27Zm6-22c-4-13 2-21 12-23 3 10-1 19-12 23Z" fill="#9ab38a"/><path d="M28 78c-7-3-12-1-14 5 6 6 12 5 14-5Zm33 0c7-5 15-2 17 5-7 4-13 3-17-5Z" fill="#d7b783"/><path d="M30 87c8-5 22-5 31 0" fill="none" stroke="#bdc398" stroke-width="2" stroke-linecap="round"/></svg><blockquote class="daily-quote-text">{{quote.text}}</blockquote></div>
    <p class="daily-quote-attribution"><span>{{quote.author}}</span><template v-if="quote.source"> · <a :href="quote.sourceUrl" target="_blank" rel="noreferrer">{{quote.source}}</a></template><span v-else> · 出处待核实</span></p>
  </figure>
</template>

<style scoped>
.daily-quote{margin:0;font-style:normal}.daily-quote-caption{font-size:11px;letter-spacing:.12em;color:var(--muted)}
.daily-quote-text{margin:10px 0;line-height:1.8;font-style:normal;overflow-wrap:anywhere}
.daily-quote-attribution{margin:0;font-size:11px;line-height:1.7;color:var(--muted);font-style:normal}.daily-quote-attribution a{color:inherit;text-decoration:underline;text-decoration-color:color-mix(in srgb,var(--muted) 35%,transparent);text-underline-offset:2px}
</style>
