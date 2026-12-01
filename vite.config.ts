import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, type Plugin } from 'vite';

// The build id (#560): new with every build, in the bundle as
// `__NOVA_BUILD__` and in dist/build-id for the server. The client sends it
// with every call; the server answers a call of an older build with 409 and
// the page loads again (src/server/http/build.ts).
const build = randomUUID();

/** Writes the build id next to the bundle, for the server. */
const buildId = (): Plugin => ({
  name: 'nova-build-id',
  apply: 'build',
  closeBundle() {
    mkdirSync('dist', { recursive: true });
    writeFileSync('dist/build-id', `${build}\n`);
  },
});

export default defineConfig({
  plugins: [svelte(), buildId()],
  define: { __NOVA_BUILD__: JSON.stringify(build) },
  publicDir: 'src/client/static',
  build: {
    outDir: 'dist/public',
    target: 'es2022',
    sourcemap: true,
    rolldownOptions: {
      input: 'src/client/main.ts',
      output: { entryFileNames: 'app.js' },
    },
  },
});
