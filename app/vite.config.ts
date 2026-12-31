import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('./src/web', import.meta.url)),
  plugins: [react()],
  build: {
    outDir: fileURLToPath(new URL('./dist/web', import.meta.url)),
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      // The app, the page other devices open on the presenting port, and the page videos are made from.
      input: ['index.html', 'present.html', 'record.html'].map((page) => fileURLToPath(new URL(`./src/web/${page}`, import.meta.url))),
    },
  },
  // The design system sits beside the app.
  server: { fs: { allow: ['../../..'] }, proxy: { '/api': 'http://127.0.0.1:8080', '/data': 'http://127.0.0.1:8080' } },
});
