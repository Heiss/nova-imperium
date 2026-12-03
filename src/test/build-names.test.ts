// The names of the scripts of a build (#482 D1; owner, 2026-12-03): the build
// id is the suffix, so the same name is the same bytes. The sizes are kept by
// name without the id (scripts/budgets.ts).
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { chunkName } from '../../scripts/budgets.ts';
import {
  buildIdOf,
  nameBuilt,
  renameReferences,
  withBuildId,
} from '../../vite.config.ts';

const BUILD_ID = 'nova-build-0123456789abcdef';

describe('the name of a script with the build id', () => {
  it('replaces the hash of a chunk and puts the id after the name of the entry', () => {
    expect(withBuildId('app.js', BUILD_ID)).toBe('app.0123456789abcdef.js');
    expect(withBuildId('assets/LevelTable-CrZoR0Q7.js', BUILD_ID)).toBe(
      'assets/LevelTable.0123456789abcdef.js',
    );
    expect(withBuildId('assets/Lexi-con_Panel-BtA8iMWY.js', BUILD_ID)).toBe(
      'assets/Lexi-con_Panel.0123456789abcdef.js',
    );
  });

  it('is the name the budgets keep: the same for every build', () => {
    for (const file of ['app.js', 'assets/LevelTable-CrZoR0Q7.js'])
      expect(chunkName(withBuildId(file, BUILD_ID))).toBe(chunkName(file));
    expect(chunkName('app.0123456789abcdef.js')).toBe('app.js');
    expect(chunkName('assets/LevelTable.0123456789abcdef.js')).toBe(
      'assets/LevelTable.js',
    );
    expect(chunkName('style.css')).toBe('style.css');
    expect(chunkName('push-worker.js')).toBe('push-worker.js');
  });
});

describe('the references of the scripts to each other', () => {
  const names = new Map(
    [
      'app.js',
      'assets/LevelOverview-Aa1Bb2Cc.js',
      'assets/LevelTable-Dd3Ee4Ff.js',
    ].map((file) => [file, withBuildId(file, BUILD_ID)]),
  );
  const id = '0123456789abcdef';

  it('are renamed as each script writes them: from the entry, from a script beside the other, from a script that goes up', () => {
    // The entry names the lazy scripts by their folder.
    expect(
      renameReferences(
        'import("./assets/LevelOverview-Aa1Bb2Cc.js")',
        'app.js',
        names,
      ),
    ).toBe(`import("./assets/LevelOverview.${id}.js")`);
    // A script of assets/ names one beside it without the folder (the bug of
    // D1: the page of a lazy view failed with a 404 on the old name of the neighbour).
    expect(
      renameReferences(
        'import("./LevelTable-Dd3Ee4Ff.js")',
        'assets/LevelOverview-Aa1Bb2Cc.js',
        names,
      ),
    ).toBe(`import("./LevelTable.${id}.js")`);
    // And the entry by the way up.
    expect(
      renameReferences(
        'import("../app.js")',
        'assets/LevelOverview-Aa1Bb2Cc.js',
        names,
      ),
    ).toBe(`import("../app.${id}.js")`);
  });

  it('leaves a script that is none of the build alone', () => {
    expect(
      renameReferences('import("./Other-Gg5Hh6Ii.js")', 'assets/X.js', names),
    ).toBe('import("./Other-Gg5Hh6Ii.js")');
  });
});

describe('the name of the style and of the fonts with the build id', () => {
  it('puts the id before the extension, and strips no hash from a font named like a chunk', () => {
    expect(withBuildId('style.css', BUILD_ID)).toBe(
      'style.0123456789abcdef.css',
    );
    expect(withBuildId('fonts/cinzel-latin-600-normal.woff2', BUILD_ID)).toBe(
      'fonts/cinzel-latin-600-normal.0123456789abcdef.woff2',
    );
  });
});

describe('the id of a build', () => {
  it('changes with a byte of the style or of a font, not only with the scripts', () => {
    const scripts: [string, string | Uint8Array][] = [['app.js', 'code']];
    const base = buildIdOf(
      [...scripts, ['static/style.css', Buffer.from('a{}')]],
      'sdk',
    );
    expect(base).toMatch(/^nova-build-[0-9a-f]{16}$/);
    expect(
      buildIdOf([...scripts, ['static/style.css', Buffer.from('a{}')]], 'sdk'),
    ).toBe(base);
    expect(
      buildIdOf([...scripts, ['static/style.css', Buffer.from('b{}')]], 'sdk'),
    ).not.toBe(base);
    expect(
      buildIdOf([...scripts, ['static/style.css', Buffer.from('a{}')]], 'sdk2'),
    ).not.toBe(base);
  });
});

describe('the built folder', () => {
  const made: string[] = [];
  afterEach(() => {
    for (const folder of made.splice(0))
      rmSync(folder, { recursive: true, force: true });
  });

  /** A built folder: the page, the style naming two fonts, the fonts and a file that keeps its name. */
  function built(): string {
    const folder = mkdtempSync(path.join(tmpdir(), 'nova-built-'));
    made.push(folder);
    mkdirSync(path.join(folder, 'fonts'));
    writeFileSync(
      path.join(folder, 'index.html'),
      '<link rel="stylesheet" href="/style.css" /><script type="module" src="/app.js"></script>',
    );
    writeFileSync(
      path.join(folder, 'style.css'),
      "@font-face{src:url('/fonts/a-b.woff2')}@font-face{src:url('/fonts/c.woff2')}",
    );
    for (const name of ['a-b.woff2', 'c.woff2', 'OFL-A.txt'])
      writeFileSync(path.join(folder, 'fonts', name), name);
    writeFileSync(
      path.join(folder, 'push-worker.js'),
      readFileSync('src/client/static/push-worker.js', 'utf8'),
    );
    return folder;
  }

  it('names the style and the fonts after the id, in the style and in the page, and leaves the other files', () => {
    const folder = built();
    nameBuilt(folder, BUILD_ID, 'app.0123456789abcdef.js');
    const id = '0123456789abcdef';
    expect(readFileSync(path.join(folder, 'index.html'), 'utf8')).toBe(
      `<link rel="stylesheet" href="/style.${id}.css" /><script type="module" src="/app.${id}.js"></script>`,
    );
    expect(readFileSync(path.join(folder, `style.${id}.css`), 'utf8')).toBe(
      `@font-face{src:url('/fonts/a-b.${id}.woff2')}@font-face{src:url('/fonts/c.${id}.woff2')}`,
    );
    expect(existsSync(path.join(folder, 'style.css'))).toBe(false);
    for (const name of ['a-b', 'c'])
      expect(
        readFileSync(path.join(folder, 'fonts', `${name}.${id}.woff2`), 'utf8'),
      ).toBe(`${name}.woff2`);
    expect(existsSync(path.join(folder, 'fonts', 'c.woff2'))).toBe(false);
    // What no id names stays: a licence text, the worker of Web Push.
    expect(existsSync(path.join(folder, 'fonts', 'OFL-A.txt'))).toBe(true);
    expect(existsSync(path.join(folder, 'push-worker.js'))).toBe(true);
  });

  it('puts the build id and the files of the shell into the worker, whose name stays', () => {
    const folder = built();
    nameBuilt(folder, BUILD_ID, 'app.0123456789abcdef.js');
    const worker = readFileSync(path.join(folder, 'push-worker.js'), 'utf8');
    const id = '0123456789abcdef';
    expect(worker).toContain(`const build = '${BUILD_ID}';`);
    expect(worker).toContain(
      `const shell = '/ /app.${id}.js /style.${id}.css /fonts/a-b.${id}.woff2 /fonts/c.${id}.woff2'.split(' ');`,
    );
    expect(worker).not.toContain('nova-build-0000000000000000');
  });

  it('fails the build when the worker lacks the line of its build id or of its shell', () => {
    for (const line of [
      "const build = 'nova-build-0000000000000000';",
      "const shell = '/'.split(' ');",
    ]) {
      const folder = built();
      const file = path.join(folder, 'push-worker.js');
      writeFileSync(file, readFileSync(file, 'utf8').replace(line, ''));
      expect(() =>
        nameBuilt(folder, BUILD_ID, 'app.0123456789abcdef.js'),
      ).toThrow(/push-worker\.js/);
    }
  });

  it('does nothing to a folder without a page or a style', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'nova-built-'));
    made.push(folder);
    expect(() => nameBuilt(folder, BUILD_ID, 'app.js')).not.toThrow();
  });
});
