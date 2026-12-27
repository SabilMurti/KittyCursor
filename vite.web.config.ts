import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { copyFileSync, existsSync, renameSync, writeFileSync } from 'node:fs';

function renamePlaygroundEntry() {
  return {
    name: 'rename-playground-to-index',
    closeBundle() {
      const outDir = resolve(__dirname, 'dist-web');
      const from = resolve(outDir, 'playground.html');
      const to = resolve(outDir, 'index.html');
      if (existsSync(from)) renameSync(from, to);

      // Web-only SEO & social assets (zero bloat in the Windows desktop bundle!)
      const ogSrc = resolve(__dirname, 'docs/promo/00-thumbnail-16x9.png');
      if (existsSync(ogSrc)) copyFileSync(ogSrc, resolve(outDir, 'og-preview.png'));

      const favSrc = resolve(__dirname, 'src-tauri/icons/128x128.png');
      if (existsSync(favSrc)) copyFileSync(favSrc, resolve(outDir, 'favicon.png'));

      writeFileSync(
        resolve(outDir, 'robots.txt'),
        'User-agent: *\nAllow: /\nSitemap: https://sabilmurti.github.io/KittyCursor/sitemap.xml\n'
      );

      const today = new Date().toISOString().slice(0, 10);
      writeFileSync(
        resolve(outDir, 'sitemap.xml'),
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
          `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
          `  <url>\n` +
          `    <loc>https://sabilmurti.github.io/KittyCursor/</loc>\n` +
          `    <lastmod>${today}</lastmod>\n` +
          `    <changefreq>weekly</changefreq>\n` +
          `    <priority>1.0</priority>\n` +
          `  </url>\n` +
          `</urlset>\n`
      );

      writeFileSync(
        resolve(outDir, 'googled2228830b00f658e.html'),
        'google-site-verification: googled2228830b00f658e.html'
      );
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
