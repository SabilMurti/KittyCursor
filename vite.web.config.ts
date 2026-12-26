import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { existsSync, renameSync } from 'node:fs';

function renamePlaygroundEntry() {
  return {
    name: 'rename-playground-to-index',
    closeBundle() {
      const outDir = resolve(__dirname, 'dist-web');
      const from = resolve(outDir, 'playground.html');
      const to = resolve(outDir, 'index.html');
      if (existsSync(from)) renameSync(from, to);
    },
  };
}

export default defineConfig({
  base: '/KittyCursor/',
  plugins: [react(), renamePlaygroundEntry()],
  build: {
    outDir: 'dist-web',
    emptyOutDir: true,
    target: ['es2022', 'chrome105', 'edge105'],
    minify: 'esbuild',
    sourcemap: false,
    rollupOptions: {
      input: resolve(__dirname, 'playground.html'),
    },
  },
});
