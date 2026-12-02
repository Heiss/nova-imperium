// The ratchet of the core files that exactly one feature imports (#546,
// #542): the import graph of dependency-cruiser, tests and the imports of
// the core, the server and the browser left out.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CORE,
  featureOf,
  type Module,
  modulesOf,
  singleUse,
} from '../../scripts/core-single-use.ts';

const graph = (entries: Record<string, string[]>): Module[] =>
  Object.entries(entries).map(([source, imports]) => ({ source, imports }));

describe('the feature of a file', () => {
  it('is the folder of an entry or of a mission', () => {
    expect(featureOf('src/features/sat/entry.ts')).toBe('sat');
    expect(featureOf('src/features/missions/spy/rules.ts')).toBe(
      'missions/spy',
    );
    expect(featureOf('src/features/index.gen.ts')).toBeUndefined();
    expect(featureOf('src/core/sat.ts')).toBeUndefined();
    expect(featureOf('src/client/features/sat/x.ts')).toBeUndefined();
  });
});

describe('the core files that exactly one feature imports', () => {
  it('finds a core file one feature imports, also next to the core, the server and the browser', () => {
    expect(
      singleUse(
        graph({
          'src/features/sat/entry.ts': [
            'src/core/solar.ts',
            'src/core/shared.ts',
          ],
          'src/features/sat/power.ts': ['src/core/solar.ts'],
          'src/features/missions/spy/rules.ts': [
            'src/core/shared.ts',
            'src/core/spying.ts',
          ],
          'src/core/fleet.ts': ['src/core/spying.ts', 'src/core/only-core.ts'],
          'src/server/game/spy.ts': ['src/core/spying.ts'],
          'src/client/spy.ts': ['src/core/spying.ts'],
        }),
      ),
    ).toEqual(
      new Map([
        ['src/core/solar.ts', 'sat'],
        ['src/core/spying.ts', 'missions/spy'],
      ]),
    );
  });

  it('leaves out tests, generated files and what is no core file', () => {
    expect(
      singleUse(
        graph({
          'src/features/sat/entry.ts': [
            'src/core/solar.test.ts',
            'src/core/list.gen.ts',
            'src/server/x.ts',
            'src/features/sat/power.ts',
            'src/test/helpers.ts',
          ],
          'src/features/sat/entry.test.ts': ['src/core/tested.ts'],
          'src/test/sat.test.ts': ['src/core/tested.ts'],
        }),
      ),
    ).toEqual(new Map());
  });

  it('counts a feature once, however many of its files import the core file', () => {
    expect(
      singleUse(
        graph({
          'src/features/missions/hold/a.ts': ['src/core/hold.ts'],
          'src/features/missions/hold/b.ts': ['src/core/hold.ts'],
          'src/features/hold/entry.ts': ['src/core/two.ts'],
          'src/features/missions/hold/c.ts': ['src/core/two.ts'],
        }),
      ),
    ).toEqual(new Map([['src/core/hold.ts', 'missions/hold']]));
  });
});

describe('the import graph', () => {
  let root: string;
  const putFile = (file: string, text: string): void => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'core-use-'));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('reads the modules of src with the options of the repository, type-only imports included', async () => {
    putFile(
      '.dependency-cruiser.cjs',
      'module.exports = { forbidden: [], options: { tsPreCompilationDeps: true } };\n',
    );
    putFile('src/core/solar.ts', 'export type Solar = number;\n');
    putFile(
      'src/features/sat/entry.ts',
      "import type { Solar } from '../../core/solar.ts';\nexport const power: Solar = 1;\n",
    );
    const previous = process.cwd();
    const modules = await modulesOf(root);
    expect(process.cwd()).toBe(previous);
    expect(modules).toEqual(
      expect.arrayContaining([
        { source: 'src/features/sat/entry.ts', imports: ['src/core/solar.ts'] },
        { source: 'src/core/solar.ts', imports: [] },
      ]),
    );
    expect(await CORE.find(root)).toEqual(new Map([['src/core/solar.ts', 1]]));
  });
});
