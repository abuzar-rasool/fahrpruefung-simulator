import { defineConfig } from 'vite';

const LIVE_LOG = ' http://localhost:8766';

function contentSecurityPolicy() {
  return {
    name: 'content-security-policy',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        if (ctx.server) return html.replace(LIVE_LOG + ';', LIVE_LOG + ' ws://localhost:* ws://127.0.0.1:*;');
        return html.replace(LIVE_LOG, '');
      },
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [contentSecurityPolicy()],
  server: { port: 8765, strictPort: true },
  preview: { port: 8765, strictPort: true },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 16000,
    rollupOptions: { input: { main: 'index.html', privacy: 'privacy.html' } },
  },
});
