import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, type Plugin } from 'vite';

// The build id (#560; owner, 2026-12-01): a hash over the client bundle and
// the SDK (src/client/sdk.gen.ts), so the same code is the same build and
// a changed one is another. The bundle carries a placeholder of the same
// length as `__NOVA_BUILD__`; once the bundle is written, the hash replaces
// it and goes to dist/build-id for the server. The client sends it with every
// call; the server answers a call of an older build with 409 and the page
// loads again (src/server/http/build.ts).
const PLACEHOLDER = 'nova-build-0000000000000000';
const SDK = 'src/client/sdk.gen.ts';

/** The id of a bundle: its files in order, then the SDK, hashed. */
export function buildIdOf(files: [string, string][], sdk: string): string {
  const hash = createHash('sha256');
  for (const [name, text] of [...files].sort(([a], [b]) => (a < b ? -1 : 1)))
    hash.update(`${name}\0${text}\0`);
  hash.update(sdk);
  return `nova-build-${hash.digest('hex').slice(0, 16)}`;
}

/** Hashes the bundle, puts the id into it and writes dist/build-id. */
const buildId = (): Plugin => ({
  name: 'nova-build-id',
  apply: 'build',
  generateBundle(_options, bundle) {
    const files = Object.values(bundle).map((file): [string, string] => [
      file.fileName,
      file.type === 'chunk' ? file.code : String(file.source),
    ]);
    const id = buildIdOf(
      files,
      existsSync(SDK) ? readFileSync(SDK, 'utf8') : '',
    );
    for (const file of Object.values(bundle))
      if (file.type === 'chunk')
        file.code = file.code.replaceAll(PLACEHOLDER, id);
    mkdirSync('dist', { recursive: true });
    writeFileSync('dist/build-id', `${id}\n`);
  },
});

export default defineConfig({
  plugins: [svelte(), buildId()],
  define: { __NOVA_BUILD__: JSON.stringify(PLACEHOLDER) },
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
