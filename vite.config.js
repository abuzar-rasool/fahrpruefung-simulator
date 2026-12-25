import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { APP_VERSION } from './js/app/usage.js';

const LIVE_LOG = ' http://localhost:8766';
const MAIN_CHUNK = '__MAIN_CHUNK__';
const FIRST_FILES = ['assets/models.bin'];
const LICENCE_NOTE =
  '/*! © 2026 Glowlane. All rights reserved. No copying, also not with AI tools. Parts of others keep their own licences: ' +
  'https://github.com/abuzar-rasool/fahrpruefung-simulator/blob/main/LICENSE */';
const licenceNote = (chunk) =>
  chunk.moduleIds.some((id) => /\/js\/(?!data\/)/.test(id) && !id.includes('/node_modules/')) ? LICENCE_NOTE : '';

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

function versionInPage() {
  return { name: 'version-in-page', transformIndexHtml: (html) => html.replace('__APP_VERSION__', APP_VERSION) };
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
      for (const file of Object.values(bundle))
        if (file.type === 'asset' && file.originalFileNames.some((name) => FIRST_FILES.includes(name)))
          list.push(
            './' + path.posix.relative(path.posix.dirname(entry.fileName), file.fileName) + '|' + file.source.length,
          );
      entry.code = entry.code.replaceAll(MAIN_CHUNK, list.join(','));
    },
  };
}

const KEPT_FILES_LIMIT = 40_000_000;

function filesToKeep() {
  return {
    name: 'files-to-keep',
    apply: 'build',
    writeBundle({ dir }, bundle) {
      const names = Object.keys(bundle).filter((name) => name.startsWith('assets/'));
      const bytes = names.reduce((sum, name) => sum + fs.statSync(path.join(dir, name)).size, 0);
      if (bytes > KEPT_FILES_LIMIT) throw new Error(`${bytes} bytes are too much to keep in the browser of a player`);
      const file = path.join(dir, 'sw.js');
      const list = names.map((name) => path.basename(name)).join(',');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('__FILES__', list));
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [contentSecurityPolicy(), versionInPage(), mainChunkFiles(), filesToKeep()],
  server: { port: 8765, strictPort: true },
  preview: { port: 8765, strictPort: true },
  worker: { format: 'es', rollupOptions: { output: { postBanner: licenceNote } } },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 16000,
    rollupOptions: {
      input: { main: 'index.html', drive: 'drive.html', privacy: 'privacy.html' },
      output: {
        postBanner: licenceNote,
        manualChunks: (id) =>
          id.includes('/js/data/')
            ? path.basename(id, '.js')
            : /three\.(webgpu|tsl)\.js$/.test(id)
              ? 'three-gpu'
              : id.includes('node_modules/three')
                ? 'three'
                : undefined,
      },
    },
  },
});
