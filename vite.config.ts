import { defineConfig } from 'vite';

// Relative base so the static build works from any path (GitHub Pages project sites included).
export default defineConfig({
  base: './',
  build: { target: 'es2022', sourcemap: false },
  worker: { format: 'es' },
});
