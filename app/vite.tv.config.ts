// The TV page (specs/0009, SHOW-12), built by itself for the engine of a 2020 LG TV's browser.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('./src/web', import.meta.url)),
  build: {
    outDir: fileURLToPath(new URL('./dist/web', import.meta.url)),
    // The app's own build is already there.
    emptyOutDir: false,
    assetsDir: 'tv-assets',
    target: 'chrome68',
    cssTarget: 'chrome68',
    modulePreload: false,
    rollupOptions: { input: fileURLToPath(new URL('./src/web/tv.html', import.meta.url)) },
  },
});
