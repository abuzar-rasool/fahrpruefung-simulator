import { defineConfig } from 'vite';
import path from 'node:path';

const LIVE_LOG = ' http://localhost:8766';
const MAIN_CHUNK = '__MAIN_CHUNK__';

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

function mainChunkFiles() {
  return {
    name: 'main-chunk-files',
    apply: 'build',
    enforce: 'post',
    generateBundle(options, bundle) {
      const chunks = Object.values(bundle).filter((file) => file.type === 'chunk');
      const main = chunks.find((chunk) => chunk.facadeModuleId && chunk.facadeModuleId.endsWith('/js/app/main.js'));
      const entry = chunks.find((chunk) => chunk.code.includes(MAIN_CHUNK));
      if (!main || !entry) return;
      const needed = new Set([main.fileName]);
      for (const name of needed) for (const dep of bundle[name].imports) if (dep !== entry.fileName) needed.add(dep);
      const list = [...needed].map(
        (name) =>
          './' +
          path.posix.relative(path.posix.dirname(entry.fileName), name) +
          '|' +
          Buffer.byteLength(bundle[name].code),
      );
      entry.code = entry.code.replaceAll(MAIN_CHUNK, list.join(','));
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [contentSecurityPolicy(), mainChunkFiles()],
  server: { port: 8765, strictPort: true },
  preview: { port: 8765, strictPort: true },
  worker: { format: 'es' },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 16000,
    rollupOptions: {
      input: { main: 'index.html', privacy: 'privacy.html' },
      output: {
        manualChunks: (id) =>
          id.includes('/js/data/')
            ? path.basename(id, '.js')
            : /node_modules\/three\/build\/three\.(webgpu|tsl)\.js$/.test(id)
              ? 'three-gpu'
              : id.includes('node_modules/three')
                ? 'three'
                : undefined,
      },
    },
  },
});
