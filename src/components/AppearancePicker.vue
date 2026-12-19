<script setup>
import {APPEARANCES,normalizeAppearance} from '../lib/appearance.mjs';
defineProps({modelValue:{type:String,default:'journal'}});
const emit=defineEmits(['update:modelValue']);
</script>

<template>
  <div class="appearance-picker" role="group" aria-label="界面外观">
    <button v-for="appearance in APPEARANCES" :key="appearance.id" type="button" class="appearance-option" :class="{selected:normalizeAppearance(modelValue)===appearance.id}" :data-appearance-option="appearance.id" :aria-label="appearance.name" :aria-pressed="normalizeAppearance(modelValue)===appearance.id" @click="emit('update:modelValue',appearance.id)">
      <span class="appearance-swatch" :class="appearance.id" aria-hidden="true"><span></span><span></span><span></span></span>
      <span class="appearance-copy"><strong>{{appearance.name}}</strong><span>{{appearance.description}}</span></span>
      <span class="appearance-selected" aria-hidden="true">{{normalizeAppearance(modelValue)===appearance.id?'✓':''}}</span>
    </button>
  </div>
</template>

<style scoped>
.appearance-picker{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:12px 0 20px}
.appearance-option{display:flex;align-items:center;gap:12px;min-width:0;padding:16px;text-align:left;color:inherit;background:var(--surface);border:1px solid var(--line);border-radius:14px;font:inherit;font-style:normal;cursor:pointer}
.appearance-option.selected{border-color:var(--accent,var(--blue));box-shadow:inset 0 0 0 1px var(--accent,var(--blue))}
.appearance-option:focus-visible{outline:2px solid var(--accent,var(--blue));outline-offset:3px}
.appearance-copy{display:grid;gap:5px;min-width:0}.appearance-copy>span{font-size:12px;line-height:1.6;color:var(--muted)}
.appearance-selected{margin-left:auto;color:var(--accent,var(--blue));font-weight:700;flex-shrink:0;width:1em}
.appearance-swatch{display:flex;align-items:flex-end;gap:4px;flex-shrink:0;width:44px;height:48px;padding:8px;border-radius:7px;background:#f6f3ec}
.appearance-swatch span{width:7px;background:#bd6c51;height:22px}.appearance-swatch span:nth-child(2){height:15px}.appearance-swatch span:nth-child(3){height:29px}
.appearance-swatch.ghibli{background:#e8eedc}.appearance-swatch.ghibli span{background:#6b8a55;border-radius:7px 7px 2px 2px}
@media(max-width:600px){.appearance-picker{grid-template-columns:1fr}}
</style>
