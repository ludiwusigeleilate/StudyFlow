import { createApp } from 'vue';
import App from './App.vue';
import './style.css';
import './workspace.css';
import './mobile.css';
import './experience.css';
import './agent.css';
import './mobile-workspace.css';
import './folio.css';
import './motion.css';
import './ink.css';
import {glide} from './lib/glide.mjs';

async function start(){
  if (!window.studyflowDesktop && (import.meta.env.VITE_MOBILE_PREVIEW === 'true' || window.Capacitor?.isNativePlatform?.())) {
    try { const {installMobileRuntime}=await import('./mobile/runtime.mjs'); await installMobileRuntime(); }
    catch { document.getElementById('app').textContent='手机本地数据暂时无法加载。为保护学习记录，已停止初始化；请关闭后重试。'; return; }
  }
  createApp(App).directive('glide',glide).mount('#app');
}
start();

// Browser-only lightweight edition; desktop Electron uses its own offline assets.
if (!window.studyflowDesktop && 'serviceWorker' in navigator &&
    (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(new URL('./sw.js', document.baseURI)).catch(() => {});
  });
}
