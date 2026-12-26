import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  base: './',
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1428,
    strictPort: true,
    host: '127.0.0.1',
  },
  build: {
    target: ['es2022', 'chrome105', 'edge105'],
    minify: 'esbuild',
    sourcemap: false,
    rollupOptions: {
      input: {
        overlay: resolve(__dirname, 'index.html'),
        settings: resolve(__dirname, 'settings.html'),
      },
    },
  },
});
