import { defineConfig } from 'vite';
// base './' so the build works from a GitHub Pages sub-path (user.github.io/fairway/)
export default defineConfig({
  base: './',
  define: { __BUILD__: JSON.stringify(String(Date.now())) },
  server: { port: 5173, host: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000, assetsInlineLimit: 0 },
});
