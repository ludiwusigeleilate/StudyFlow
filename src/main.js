import { createApp } from 'vue';
import App from './App.vue';
import './style.css';
import './workspace.css';

createApp(App).mount('#app');

// Browser-only lightweight edition; desktop Electron uses its own offline assets.
if (!window.studyflowDesktop && 'serviceWorker' in navigator &&
    (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(new URL('./sw.js', document.baseURI)).catch(() => {});
  });
}
