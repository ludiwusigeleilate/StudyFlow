<script setup>
import {useId} from 'vue';
defineProps({kind:{type:String,default:'plant'}});
const artId='watercolor-'+useId().replace(/:/g,'');
</script>
<template>
<svg class="water-art" viewBox="0 0 230 180" aria-hidden="true">
 <defs><filter :id="artId" x="-30%" y="-30%" width="160%" height="160%"><feTurbulence type="fractalNoise" baseFrequency=".025" numOctaves="2" seed="5" result="grain"/><feDisplacementMap in="SourceGraphic" in2="grain" scale="6" xChannelSelector="R" yChannelSelector="G"/><feGaussianBlur stdDeviation=".5"/></filter><radialGradient :id="artId+'-peach'"><stop stop-color="#e8a87c" stop-opacity=".64"/><stop offset="1" stop-color="#e8a87c" stop-opacity="0"/></radialGradient><radialGradient :id="artId+'-mint'"><stop stop-color="#85cdca" stop-opacity=".65"/><stop offset="1" stop-color="#85cdca" stop-opacity="0"/></radialGradient></defs>
 <ellipse cx="90" cy="108" rx="84" ry="59" :fill="`url(#${artId}-peach)`"/><ellipse cx="152" cy="70" rx="77" ry="64" :fill="`url(#${artId}-mint)`"/>
 <template v-if="kind==='cup'"><g :filter="`url(#${artId})`"><ellipse cx="119" cy="139" rx="73" ry="18" fill="#c38d94" opacity=".18"/><path d="M72 74q48-12 97 0l-8 53q-43 31-82 0z" fill="#faf8f5"/><path d="M73 76q45 18 96-1l-8 54q-42 27-81-1z" fill="#e8a87c" opacity=".48"/><ellipse cx="120" cy="75" rx="48" ry="11" fill="#805843" opacity=".3"/><path d="M170 85q39-5 31 25-4 15-37 12" fill="none" stroke="#d4a373" stroke-width="9" opacity=".5"/></g><g fill="none" stroke="#4a6fa5" stroke-width="1.4" stroke-linecap="round" opacity=".55"><path d="M93 61q-11-14 0-28m25 23q-11-17 0-35m24 39q-10-11 0-26"/></g></template>
 <template v-else><g :filter="`url(#${artId})`"><path d="M103 155q-43-7-46-42 31-4 46 42M107 134q42-8 46-40-36-2-46 40M111 109q-38-8-40-36 30 0 40 36M117 91q35-8 44-35-29-1-44 35" fill="#85cdca" opacity=".55"/><path d="M116 104q-6-29-28-43-9 25 28 43m-7 36q-27-8-34-27-7 22 34 27" fill="#4a6fa5" opacity=".18"/><g fill="#e8a87c" opacity=".52"><ellipse cx="129" cy="42" rx="14" ry="19" transform="rotate(-35 129 42)"/><ellipse cx="147" cy="47" rx="16" ry="20" transform="rotate(28 147 47)"/><ellipse cx="141" cy="28" rx="16" ry="18"/><ellipse cx="122" cy="55" rx="16" ry="13"/><ellipse cx="150" cy="61" rx="17" ry="13"/></g><circle cx="138" cy="48" r="10" fill="#d4a373" opacity=".6"/></g><path d="M102 160q8-67 35-112m-31 99-35-27m42-14 35-31m-32 14L84 79" fill="none" stroke="#4a6fa5" opacity=".58" stroke-width="1.4" stroke-linecap="round"/></template>
</svg>
</template>
