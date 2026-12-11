import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Exact GitHub Pages project URL: https://dipam03.github.io/Vibra/
export default defineConfig({
  plugins: [react()],
  base: '/Vibra/',
  build: { outDir: 'dist', emptyOutDir: true },
});
