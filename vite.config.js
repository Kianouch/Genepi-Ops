import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)));
// Numérotation affichée : 0.25, 0.26… (package.json garde 0.25.0, format exigé par npm).
const shortV = (v) => v.replace(/^(\d+\.\d+)\.0$/, '$1');
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(shortV(pkg.version)) },
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2020' },
  server: { proxy: { '/api': 'http://localhost:8787', '/ws': { target: 'ws://localhost:8787', ws: true }, '/photos': 'http://localhost:8787' } }
});
