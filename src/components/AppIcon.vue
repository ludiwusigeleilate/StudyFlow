<script setup>
defineProps({ name: { type: String, required: true } });
const paths = {
 growth:'M21 12a9 9 0 1 1-9-9 M17 12a5 5 0 1 1-5-5 M12 12l9-9 M17 3h4v4',
 square:'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6 M16 10a3 3 0 1 0 0-6 M2 21v-3a6 6 0 0 1 12 0v3 M16 13a6 6 0 0 1 6 5v3',
 heart:'M12 21l-8-8C-2 6 6-1 12 6c6-7 14 0 8 7Z',
 home:'M4 4h6v6H4Z M14 4h6v6h-6Z M4 14h6v6H4Z M14 14h6v6h-6Z',
 plan:'M9 6h11 M9 12h11 M9 18h11 M3 5l1 1 2-2 M3 11l1 1 2-2 M3 17l1 1 2-2',
 focus:'M9 2h6 M12 6a8 8 0 1 0 0 16 8 8 0 0 0 0-16 M12 10v4l3 2 M18 4l2 2',
 notes:'M12 5c-3-2-7-2-10-1v15c3-1 7-1 10 1 3-2 7-2 10-1V4c-3-1-7-1-10 1Z M12 5v15',
 calendar:'M4 5h16v16H4Z M8 2v6 M16 2v6 M4 10h16',
 stats:'M3 3v18h18 M7 16v-5 M12 16V7 M17 16v-9',
 ai:'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4V6a2 2 0 0 1 1-2Z M8 9h8 M8 13h5',
 account:'M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M4 21v-2a8 8 0 0 1 16 0v2',
 settings:'M5 3v18 M12 3v18 M19 3v18 M2 7h6 M9 16h6 M16 9h6',
 panel:'M3 4h18v16H3Z M8 4v16',
 play:'M8 4l12 8-12 8Z',
 plus:'M12 5v14 M5 12h14',
 check:'M5 12l4 4L19 6',
 copy:'M8 8h12v12H8Z M16 4H4v12',
 search:'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14 M15 15l6 6',
};
</script>
<template><svg class="app-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="paths[name] || paths.plan" /></svg></template>
