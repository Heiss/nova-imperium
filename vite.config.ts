import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [svelte()],
  publicDir: 'src/client/static',
  build: {
    outDir: 'dist/public',
    target: 'es2022',
    // No source maps (#622, owner, 2026-12-01): none is served, none is built.
    sourcemap: false,
    rolldownOptions: {
      input: 'src/client/main.ts',
      output: { entryFileNames: 'app.js' },
    },
  },
});
