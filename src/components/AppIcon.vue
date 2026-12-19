<script setup>
defineProps({ name: { type: String, required: true } });
const paths = {
 math:'M5 7h6 M8 4v6 M15 7h5 M5 16h6 M7 19l2-6 M15 15h5 M15 19h5',
 language:'m3 19 5-14 5 14 M5 14h6 M14 7h7 M17 4v3 M15 9c1 4 3 6 6 7 M20 9c-1 4-3 6-6 7',
 code:'m8 7-5 5 5 5 M16 7l5 5-5 5 M13 3l-2 18',
 growth:'M12 21v-8 M12 13C6 13 3 10 3 4c6 0 9 3 9 9Z M12 16c0-7 3-10 9-10 0 6-3 10-9 10Z',
 square:'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6 M16 10a3 3 0 1 0 0-6 M2 21v-3a6 6 0 0 1 12 0v3 M16 13a6 6 0 0 1 6 5v3',
 heart:'M12 21l-8-8C-2 6 6-1 12 6c6-7 14 0 8 7Z',
 home:'M8 3v4 M16 3v4 M4 11h16 M9 16l2 2 4-4 M8 5h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4Z',
 plan:'M9 4H8a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3h-1 M9 3h6v3H9Z M9 11h6 M9 16h4',
 focus:'M9 2h6 M12 6a8 8 0 1 0 0 16 8 8 0 0 0 0-16 M12 10v4l3 2 M18 4l2 2',
 notes:'M12 5c-3-2-7-2-10-1v15c3-1 7-1 10 1 3-2 7-2 10-1V4c-3-1-7-1-10 1Z M12 5v15',
 calendar:'M4 5h16v16H4Z M8 2v6 M16 2v6 M4 10h16',
 stats:'M3 3v18h18 M7 16v-5 M12 16V7 M17 16v-9',
 ai:'m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3 M20 2v4 M18 4h4',
 account:'M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M4 21v-2a8 8 0 0 1 16 0v2',
 settings:'M10 2h4l.6 2.4 1.5.9 2.4-.7 2 3.5-1.7 1.8v1.8l1.7 1.8-2 3.5-2.4-.7-1.5.9L14 20h-4l-.6-2.4-1.5-.9-2.4.7-2-3.5 1.7-1.8v-1.8L3.5 8.5l2-3.5 2.4.7 1.5-.9L10 2Z M15 11a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
 panel:'M3 4h18v16H3Z M8 4v16',
 play:'M8 4l12 8-12 8Z',
 plus:'M12 5v14 M5 12h14',
 check:'M5 12l4 4L19 6',
 copy:'M8 8h12v12H8Z M16 4H4v12',
 search:'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14 M15 15l6 6',
};
</script>
<template><svg class="app-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="paths[name] || paths.plan" /></svg></template>
