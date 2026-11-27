import { defineConfig } from 'vite';

export default defineConfig({
  build: { assetsInlineLimit: path => (/\.woff2?$/i.test(path) ? false : undefined) },
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
});
