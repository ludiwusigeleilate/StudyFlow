<script setup>
// 交互概念移植自 Bencho 的 Rolling counter（MIT，见同目录 NOTICE.md）。
import { onMounted, ref, watch } from 'vue';

const props = defineProps({
  value: { type: [String, Number], default: 0 },
});

const el = ref(null);

function paint(roll, value, animate = true) {
  if (!roll) return;
  const text = String(value);
  const prev = roll._roll;
  if (prev && prev.text === text) return;
  const sameShape = prev && prev.text.length === text.length
    && prev.text.replace(/\d/g, '0') === text.replace(/\d/g, '0');

  if (sameShape) {
    let digitIndex = 0;
    for (let i = 0; i < text.length; i++) {
      if (/\d/.test(text[i])) {
        const strip = prev.strips[digitIndex++];
        strip.style.setProperty('--i', String(digitIndex - 1));
        strip.style.setProperty('--d', text[i]);
      }
    }
    roll._roll.text = text;
    return;
  }

  roll.textContent = '';
  const strips = [];
  let digitIndex = 0;
  for (const ch of text) {
    if (/\d/.test(ch)) {
      const col = document.createElement('span');
      col.className = 'rd-col';
      const strip = document.createElement('span');
      strip.className = 'rd-strip';
      for (let d = 0; d <= 9; d++) {
        const digit = document.createElement('span');
        digit.textContent = String(d);
        strip.appendChild(digit);
      }
      strip.style.setProperty('--i', String(digitIndex));
      strip.style.setProperty('--d', animate ? '0' : ch);
      col.appendChild(strip);
      roll.appendChild(col);
      strips.push(strip);
      digitIndex++;
    } else {
      const mark = document.createElement('span');
      mark.className = `rd-mark ${ch === '.' ? 'dot' : 'sep'}`;
      mark.textContent = ch;
      roll.appendChild(mark);
    }
  }
  roll._roll = { text, strips };

  if (animate) {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (roll._roll.text !== text) return;
      let index = 0;
      for (const ch of text) {
        if (/\d/.test(ch)) {
          strips[index].style.setProperty('--d', ch);
          index++;
        }
      }
    }));
  }
}

onMounted(() => paint(el.value, props.value, true));
watch(() => props.value, value => paint(el.value, value, true));
</script>

<template>
  <span ref="el" class="roll" role="img" :aria-label="String(value)"></span>
</template>
