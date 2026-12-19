import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig(({mode})=>({
  define: mode==='mobile'?{'import.meta.env.VITE_MOBILE_PREVIEW':JSON.stringify('true')}:{},
  plugins: [vue()],
  base: './',
  build: { outDir: 'dist', emptyOutDir: true },
  server: { host: '127.0.0.1', port: 5173, strictPort: true, watch:{ignored:['**/.cache/**','**/test-results/**','**/release/**','**/android/.gradle/**']} },
}));
