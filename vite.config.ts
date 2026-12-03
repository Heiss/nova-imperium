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

/** The part of an id in the names of the files: the hex digits, without the prefix. */
const suffixOf = (id: string): string => id.slice('nova-build-'.length);

/**
 * The name of a chunk with the build id as its suffix (#482 D1; owner,
 * 2026-12-03): `app.js` becomes `app.<id>.js`, `assets/LevelTable-<hash>.js`
 * becomes `assets/LevelTable.<id>.js`. Every script of a build carries the
 * id, so a name is never the name of another build's content and the server
 * may serve them `immutable`.
 */
export function withBuildId(fileName: string, id: string): string {
  return fileName.replace(/(-[\w-]{8})?\.js$/, `.${suffixOf(id)}.js`);
}

/** The file of the entry in index.html, and the page itself in the built folder. */
const PAGE = 'dist/public/index.html';

/**
 * Hashes the bundle, puts the id into it, names every script after it and
 * writes dist/build-id; index.html names the script of the entry.
 */
const buildId = (): Plugin => {
  let names = new Map<string, string>();
  return {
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
      names = new Map(
        Object.values(bundle)
          .filter((file) => file.type === 'chunk')
          .map((file) => [file.fileName, withBuildId(file.fileName, id)]),
      );
      for (const file of Object.values(bundle)) {
        if (file.type !== 'chunk') continue;
        let code = file.code.replaceAll(PLACEHOLDER, id);
        // The scripts name each other relative to their folders: `./app.js`,
        // `../app.js`, `./assets/X-hash.js`.
        for (const [before, after] of names)
          code = code.replaceAll(`/${before}`, `/${after}`);
        file.code = code;
      }
      for (const file of Object.values(bundle))
        if (file.type === 'chunk') file.fileName = names.get(file.fileName)!;
      mkdirSync('dist', { recursive: true });
      writeFileSync('dist/build-id', `${id}\n`);
    },
    writeBundle() {
      const entry = names.get('app.js');
      if (!entry || !existsSync(PAGE)) return;
      const page = readFileSync(PAGE, 'utf8');
      writeFileSync(PAGE, page.replaceAll('/app.js', `/${entry}`));
    },
  };
};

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
