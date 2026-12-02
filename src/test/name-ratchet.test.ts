// The ratchet of the short names (#546, #543): id-length with a minimum of
// 4 and the keys of the feature folders, and the guard that today's short
// keys stand in name-floors.txt.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EXCEPTIONS,
  FILE,
  findNames,
  MIN_LENGTH,
  NAMES,
  shortKeys,
  shortNames,
} from '../../scripts/name-ratchet.ts';
import { parseCounts, ratchetCommand } from '../../scripts/ratchet.ts';

let root: string;
const putFile = (file: string, text: string): void => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
};

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'names-'));
  putFile('eslint.config.js', "export const ignores = ['skipped/**'];\n");
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('the short names', () => {
  it('counts the names below 4 per file, property names too (owner, 2026-12-01), not the exceptions, a use of a property or the generated files', async () => {
    putFile(
      'src/a.ts',
      [
        'export const xy = 1;',
        'export function sum(abc: number): number { return abc; }',
        'for (let i = 0, j = 0, k = 0; i < 1; i++) j += k;',
        'export const id = 2;',
        'export const record = { ab: 1, cd: 2 };',
        'export const four = record.ab;',
        '',
      ].join('\n'),
    );
    putFile('src/fine.ts', 'export const long = 1;\n');
    putFile('src/list.gen.ts', 'export const ab = 1;\n');
    putFile('skipped/b.ts', 'export const ab = 1;\n');
    putFile('src/c.mjs', 'export const ab = 1;\n');
    expect(await shortNames(root)).toEqual(
      new Map([
        // xy, sum, abc and the properties ab and cd; `record.ab` only uses one.
        ['src/a.ts', 5],
        ['src/c.mjs', 1],
      ]),
    );
    expect(EXCEPTIONS).toEqual(['i', 'j', 'k', 'id']);
    expect(MIN_LENGTH).toBe(4);
  });

  it('counts a tracked *.gen.ts, only an untracked one is ignored', async () => {
    putFile('src/tracked.gen.ts', 'export const ab = 1;\n');
    putFile('src/untracked.gen.ts', 'export const ab = 1;\n');
    for (const args of [
      ['init', '-q'],
      ['add', 'src/tracked.gen.ts'],
    ])
      spawnSync('git', args, { cwd: root });
    expect(await shortNames(root)).toEqual(
      new Map([['src/tracked.gen.ts', 1]]),
    );
  });

  it('names each feature folder with a key below 4, of the entries and the missions', () => {
    for (const folder of [
      'll',
      'yard',
      'abm',
      'missions/spy',
      'missions/attack',
    ])
      mkdirSync(path.join(root, 'src/features', folder), { recursive: true });
    putFile('src/features/ab.ts', '');
    expect(shortKeys(root)).toEqual(
      new Map([
        ['src/features/abm/', 1],
        ['src/features/ll/', 1],
        ['src/features/missions/spy/', 1],
      ]),
    );
  });

  it('finds both, and the command lowers and checks the ratchet file', async () => {
    mkdirSync(path.join(root, 'src/features/ll'), { recursive: true });
    mkdirSync(path.join(root, 'src/features/missions'), { recursive: true });
    putFile('src/a.ts', 'export const ab = 1;\nexport const cd = 1;\n');
    expect(await findNames(root)).toEqual(
      new Map([
        ['src/a.ts', 2],
        ['src/features/ll/', 1],
      ]),
    );
    putFile(FILE, 'src/a.ts 3\nsrc/features/ll/ 1\nsrc/gone.ts 2\n');
    const said: string[] = [];
    vi.spyOn(console, 'log').mockImplementation(
      (line: string) => void said.push(line),
    );
    vi.spyOn(console, 'error').mockImplementation(
      (line: string) => void said.push(line),
    );
    // No git here: no base, so only the findings count.
    expect(await ratchetCommand(NAMES, root, [], false)).toBe(1);
    expect(said).toEqual([
      'src/a.ts: 2 names shorter than 4, name-floors.txt still says 3. Lower the line in the same change (--write).',
      'src/gone.ts: 0 names shorter than 4, name-floors.txt still says 2. Lower the line in the same change (--write).',
    ]);
    said.length = 0;
    expect(await ratchetCommand(NAMES, root, ['--write'], false)).toBe(0);
    expect(readFileSync(path.join(root, FILE), 'utf8')).toMatch(
      /^# .*\n# .*\nsrc\/a\.ts 2\nsrc\/features\/ll\/ 1\n$/,
    );
    expect(await ratchetCommand(NAMES, root, [], false)).toBe(0);
    expect(said.at(-1)).toBe(
      'name-floors.txt: 3 names shorter than 4, as the ratchet allows (no base to compare with).',
    );
  });

  it('wants the base in the CI', async () => {
    await expect(ratchetCommand(NAMES, root, [], true)).rejects.toThrow(
      'The CI passes the base commit',
    );
  });
});

describe('the guard of the catalog keys (#546)', () => {
  it('holds every feature folder with a short key in name-floors.txt, and no other', () => {
    const stored = parseCounts(readFileSync(FILE, 'utf8'), FILE);
    const keys = [...stored.keys()].filter((entry) => entry.endsWith('/'));
    expect(keys.sort()).toEqual([...shortKeys(process.cwd()).keys()].sort());
  });
});
