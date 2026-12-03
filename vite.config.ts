import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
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
export function buildIdOf(
  files: [string, string | Uint8Array][],
  sdk: string,
): string {
  const hash = createHash('sha256');
  for (const [name, content] of [...files].sort(([a], [b]) =>
    a < b ? -1 : 1,
  )) {
    hash.update(`${name}\0`);
    hash.update(content);
    hash.update('\0');
  }
  hash.update(sdk);
  return `nova-build-${hash.digest('hex').slice(0, 16)}`;
}

/** The path of a file as a script of `from` writes it: `./X.js`, `../app.js`, `./assets/X.js`. */
const relativeTo = (from: string, file: string): string => {
  const path = posix.relative(posix.dirname(from), file);
  return path.startsWith('.') ? path : `./${path}`;
};

/**
 * The code of the chunk `fileName` with the names of the chunks it refers to
 * renamed. The scripts name each other relative to their own folders, so one
 * file is named differently by each: `./assets/X-hash.js` by the entry,
 * `./X-hash.js` by a script beside it, `../app.js` by one in `assets/`.
 */
export function renameReferences(
  code: string,
  fileName: string,
  names: ReadonlyMap<string, string>,
): string {
  let renamed = code;
  for (const [before, after] of names)
    renamed = renamed
      .replaceAll(relativeTo(fileName, before), relativeTo(fileName, after))
      .replaceAll(`/${before}`, `/${after}`);
  return renamed;
}

/** The part of an id in the names of the files: the hex digits, without the prefix. */
const suffixOf = (id: string): string => id.slice('nova-build-'.length);

/**
 * The name of a file with the build id as its suffix (#482 D1; owner,
 * 2026-12-03): `app.js` becomes `app.<id>.js`, `assets/LevelTable-<hash>.js`
 * becomes `assets/LevelTable.<id>.js`, `style.css` becomes `style.<id>.css`,
 * `fonts/x.woff2` becomes `fonts/x.<id>.woff2`. Everything of a build that the
 * server may keep for ever carries the id, so a name is never the name of
 * another build's content and the server may serve it `immutable`.
 */
export function withBuildId(fileName: string, id: string): string {
  const suffix = `.${suffixOf(id)}`;
  return fileName.endsWith('.js')
    ? fileName.replace(/(-[\w-]{8})?\.js$/, `${suffix}.js`)
    : fileName.replace(/(\.[a-z0-9]+)$/, `${suffix}$1`);
}

/** The built folder: the page, and the style and the fonts that carry the id. */
const BUILT = 'dist/public';
/** The static files of the source that carry the id: the style and the fonts. */
const STATIC = 'src/client/static';

/** The style and the fonts of the folder of the static files, relative to it. */
function namedStatic(folder = STATIC): string[] {
  const fonts = existsSync(`${folder}/fonts`)
    ? readdirSync(`${folder}/fonts`)
        .filter((name) => name.endsWith('.woff2'))
        .map((name) => `fonts/${name}`)
    : [];
  return [
    ...(existsSync(`${folder}/style.css`) ? ['style.css'] : []),
    ...fonts,
  ];
}

/** Renames the fonts of the built folder and writes their new names into the style, which gets a name with the id too. */
function nameStyleAndFonts(
  folder: string,
  rename: ReadonlyMap<string, string>,
): void {
  const fonts = [...rename].filter(([name]) => name.startsWith('fonts/'));
  for (const [name, renamed] of fonts)
    renameSync(`${folder}/${name}`, `${folder}/${renamed}`);
  const style = rename.get('style.css');
  if (!style) return;
  let text = readFileSync(`${folder}/style.css`, 'utf8');
  for (const [name, renamed] of fonts)
    text = text.replaceAll(`/${name}`, `/${renamed}`);
  writeFileSync(`${folder}/${style}`, text);
  rmSync(`${folder}/style.css`);
}

/** The two lines of the worker that a build fills (src/client/static/push-worker.js). */
const WORKER = 'push-worker.js';
const WORKER_BUILD = "const build = 'nova-build-0000000000000000';";
const WORKER_SHELL = "const shell = '/'.split(' ');";

/**
 * Puts the build id (the name of the cache) and the files of the shell (the
 * page, the script, the style and the fonts of this build; #482 D4) into the
 * worker. A worker that lacks one of its two lines fails the build: it would
 * keep nothing, or the files of no build.
 */
export function nameWorker(
  folder: string,
  id: string,
  shell: readonly string[],
): void {
  const file = `${folder}/${WORKER}`;
  if (!existsSync(file)) return;
  const code = readFileSync(file, 'utf8');
  if (!code.includes(WORKER_BUILD) || !code.includes(WORKER_SHELL))
    throw new Error(
      `${WORKER}: the lines of the build id and of the shell are gone`,
    );
  writeFileSync(
    file,
    code
      .replace(WORKER_BUILD, `const build = '${id}';`)
      .replace(WORKER_SHELL, `const shell = '${shell.join(' ')}'.split(' ');`),
  );
}

/**
 * Gives the style and the fonts of the built folder the id in their names, in
 * the style that names the fonts, and in the page that names the style and the
 * entry, and puts the build into the worker. `entry` is the new name of `app.js`.
 */
export function nameBuilt(folder: string, id: string, entry: string): void {
  const rename = new Map(
    namedStatic(folder).map((name) => [name, withBuildId(name, id)]),
  );
  nameStyleAndFonts(folder, rename);
  const page = `${folder}/index.html`;
  if (!existsSync(page)) return;
  const html = readFileSync(page, 'utf8').replaceAll('/app.js', `/${entry}`);
  const style = rename.get('style.css');
  writeFileSync(
    page,
    style ? html.replaceAll('/style.css', `/${style}`) : html,
  );
  nameWorker(folder, id, [
    '/',
    `/${entry}`,
    ...[...rename.values()].map((name) => `/${name}`),
  ]);
}

/**
 * Hashes the bundle, the style and the fonts, puts the id into the bundle,
 * names every script, the style and the fonts after it and writes
 * dist/build-id; the page names the entry and the style.
 */
const buildId = (): Plugin => {
  let names = new Map<string, string>();
  let current = '';
  return {
    name: 'nova-build-id',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.values(bundle).map(
        (file): [string, string | Uint8Array] => [
          file.fileName,
          file.type === 'chunk' ? file.code : file.source,
        ],
      );
      // The style and the fonts are no part of the bundle but of the build.
      for (const name of namedStatic())
        files.push([`static/${name}`, readFileSync(`${STATIC}/${name}`)]);
      const id = buildIdOf(
        files,
        existsSync(SDK) ? readFileSync(SDK, 'utf8') : '',
      );
      current = id;
      names = new Map(
        Object.values(bundle)
          .filter((file) => file.type === 'chunk')
          .map((file) => [file.fileName, withBuildId(file.fileName, id)]),
      );
      for (const file of Object.values(bundle)) {
        if (file.type !== 'chunk') continue;
        file.code = renameReferences(
          file.code.replaceAll(PLACEHOLDER, id),
          file.fileName,
          names,
        );
      }
      for (const file of Object.values(bundle))
        if (file.type === 'chunk') file.fileName = names.get(file.fileName)!;
      mkdirSync('dist', { recursive: true });
      writeFileSync('dist/build-id', `${id}\n`);
    },
    writeBundle() {
      const entry = names.get('app.js');
      if (entry && current) nameBuilt(BUILT, current, entry);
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
