// The ratchet of the limits written as numbers (#581): what counts, in
// which files, and the findings of a checkout.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  BOUNDS,
  countCalls,
  counted,
  countFile,
  countSvelte,
  FILE,
  files,
  findBounds,
  ROOTS,
} from '../../scripts/literal-bounds.ts';

const made: string[] = [];
afterAll(() => {
  for (const folder of made) rmSync(folder, { recursive: true, force: true });
});

describe('the limits written as numbers (#581)', () => {
  it('counts every number after the first argument of str and int', () => {
    expect(countCalls('str(d.name, 20);')).toBe(1);
    expect(countCalls('int(d.n, 0, 1e9);')).toBe(2);
    expect(countCalls('int(d.n, -1, MAX);')).toBe(1);
    expect(countCalls('int(d.n, 1, Number.MAX_SAFE_INTEGER);')).toBe(1);
    expect(countCalls('str(d.name, MAX_PLAYER_NAME);')).toBe(0);
    expect(countCalls('str(20, MAX);')).toBe(0);
    expect(countCalls('int(d.n, +1, MAX);')).toBe(0);
    expect(countCalls('x.str(d, 20); slice(d, 20); f(str(a, 2));')).toBe(1);
    expect(countCalls('const a = int(int(v, 0, 9), 1, 2);')).toBe(4);
  });

  it('counts a number in the bound attributes of a Svelte component', () => {
    expect(countSvelte('<input maxlength="20" minlength={2}>')).toBe(2);
    expect(countSvelte('<input type="number" min="0" max="-5">')).toBe(2);
    expect(countSvelte('<input max=9>')).toBe(1);
    expect(countSvelte('<input maxlength={MAX} min={MIN_X}>')).toBe(0);
    expect(countSvelte('<div data-min="3" style="min-width: 2px">')).toBe(0);
    expect(countSvelte('<input minmax="3" xmax="4">')).toBe(0);
    expect(countFile('a.svelte', '<input max="1">')).toBe(1);
    expect(countFile('a.ts', 'str(v, 1);')).toBe(1);
    expect(countFile('a.ts', '<input max="1">')).toBe(0);
  });

  it('counts the code of the roots, without tests and generated files', () => {
    expect(ROOTS).toEqual([
      'src/client',
      'src/core',
      'src/features',
      'src/server',
    ]);
    for (const file of ['src/server/a.ts', 'src/client/A.svelte'])
      expect(counted(file), file).toBe(true);
    for (const file of [
      'src/server/a.test.ts',
      'src/client/a.svelte.test.ts',
      'src/server/features.gen.ts',
      'src/server/test-helpers.ts',
      'src/test/http.ts',
      'src/client/a.css',
    ])
      expect(counted(file), file).toBe(false);
  });

  it('finds the files of a checkout with their counts, sorted', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'bounds-'));
    made.push(root);
    for (const folder of ROOTS)
      mkdirSync(path.join(root, folder), { recursive: true });
    mkdirSync(path.join(root, 'src/server/game'));
    writeFileSync(path.join(root, 'src/server/game/b.ts'), 'str(v, 20);');
    writeFileSync(path.join(root, 'src/server/a.test.ts'), 'str(v, 20);');
    writeFileSync(
      path.join(root, 'src/client/A.svelte'),
      '<i max="2" min="1">',
    );
    writeFileSync(path.join(root, 'src/core/c.ts'), 'str(v, MAX);');
    expect(files(root)).toEqual([
      'src/client/A.svelte',
      'src/core/c.ts',
      'src/server/game/b.ts',
    ]);
    expect(findBounds(root)).toEqual(
      new Map([
        ['src/client/A.svelte', 2],
        ['src/server/game/b.ts', 1],
      ]),
    );
  });

  it('is a ratchet in literal-bounds.txt', () => {
    expect(FILE).toBe('literal-bounds.txt');
    expect(BOUNDS.file).toBe(FILE);
    expect(BOUNDS.find).toBe(findBounds);
    expect(BOUNDS.what).toBe('bounds written as numbers');
    expect(BOUNDS.header.join(' ')).toContain('#581');
  });
});
