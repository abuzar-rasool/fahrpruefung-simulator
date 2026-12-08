import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { port: 8767, strictPort: true },
  worker: { format: 'es' },
  build: {
    outDir: 'dist-dev',
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 16000,
    rollupOptions: { input: { city: 'dev/city.html' } },
  },
});
