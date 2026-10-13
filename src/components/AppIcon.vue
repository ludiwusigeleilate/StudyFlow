<script setup>
defineProps({ name: { type: String, required: true } });
const paths = {
 home:'M3 10 12 3l9 7v10H3Z M9 20v-7h6v7',
 plan:'M8 4h12v17H4V4h4 M8 2h8v4H8Z M8 11h8 M8 16h6',
 focus:'M9 2h6 M12 6a8 8 0 1 0 0 16 8 8 0 0 0 0-16 M12 10v4l3 2 M18 4l2 2',
 notes:'M4 3h16v18H4Z M8 3v18 M12 8h5 M12 12h5 M12 16h3',
 calendar:'M4 5h16v16H4Z M8 2v6 M16 2v6 M4 10h16',
 stats:'M3 3v18h18 M7 16v-5 M12 16V7 M17 16v-9',
 ai:'M4 4h16v13H9l-5 4Z M8 8h8 M8 12h5',
 account:'M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M4 21v-2a8 8 0 0 1 16 0v2',
 settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2',
 panel:'M3 4h18v16H3Z M8 4v16',
 search:'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14 M15 15l6 6',
};
</script>
<template><svg class="app-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="paths[name] || paths.plan" /></svg></template>
