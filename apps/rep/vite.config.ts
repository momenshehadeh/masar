import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// تطبيق المندوب: صفحة واحدة تعمل بدون إنترنت. يُبنى مرتين:
// - داخل تطبيق الأندرويد (المسار الجذر)
// - كتطبيق ويب قابل للتثبيت على الخادم تحت /app/ (REP_BASE=/app/)
export default defineConfig({
  base: process.env.REP_BASE || './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: 'next/link', replacement: here('./src/shims/link.tsx') },
      { find: /^~\//, replacement: here('./src/') + '/' },
      { find: /^@\//, replacement: here('../web/src/') + '/' },
    ],
  },
  build: { outDir: process.env.REP_OUT || 'dist', emptyOutDir: true, target: 'es2020' },
  server: { port: 5174 },
});
