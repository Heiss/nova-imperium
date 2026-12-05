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
  ALLOWLIST_FILE,
  allowlistGrowth,
  allowlistPathErrors,
  EXCEPTIONS,
  FILE,
  findNames,
  MIN_LENGTH,
  namesCommand,
  NAMES,
  parseAllowlist,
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

describe('the migrations and the names fixed from outside (owner, 2026-12-02)', () => {
  it('does not check the migrations, and checks every other file of the server', async () => {
    const code = "export const migrations = [{ sql: 'x', ab: 1 }];\n";
    putFile('src/server/db/migrations/578/migrations.ts', code);
    putFile('src/server/db/migration-files.ts', code);
    putFile('src/server/db/upgrades/x.ts', code);
    expect(await shortNames(root)).toEqual(
      new Map([
        ['src/server/db/migration-files.ts', 2],
        ['src/server/db/upgrades/x.ts', 2],
      ]),
    );
  });

  it('exempts a property of the list: a key, an assignment to a member, a member of a type', async () => {
    putFile(
      ALLOWLIST_FILE,
      'sql the Migration type\nkey the repository contract\n',
    );
    putFile(
      'src/a.ts',
      [
        "export const entry = { sql: 'x', key: 'y' };",
        'export interface Contract { readonly key: string; sql: string }',
        'export class Holder { key = 1; sql(): void {} }',
        "entry.key = 'z';",
        'export const { key: renamed } = entry;',
        '',
      ].join('\n'),
    );
    expect(await shortNames(root)).toEqual(new Map());
  });

  it('still counts a name of the list as a variable, a parameter, a function or an import', async () => {
    putFile(
      ALLOWLIST_FILE,
      'sql the Migration type\nkey the repository contract\n',
    );
    putFile(
      'src/a.ts',
      [
        "import { sql } from './b.ts';",
        'export const key = 1;',
        'export function sql2(key: string): string { return key; }',
        'export function sql(): void {}',
        'const { id: key } = { id: 1 };',
        'export const shorthand = { key };',
        '',
      ].join('\n'),
    );
    // The constant `key`, the parameter `key`, the function `sql`, the binding
    // `key` and the shorthand `{ key }`: five. id-length does not see the
    // import `{ sql }` at all, so no case of its own is possible for it.
    const counts = await shortNames(root);
    expect(counts.get('src/a.ts')).toBe(5);
  });

  it('does not exempt a name that is not on the list, as a property either', async () => {
    putFile(ALLOWLIST_FILE, 'sql the Migration type\n');
    putFile(
      'src/a.ts',
      "export const entry = { sql: 'x', key: 'y', ab: 1 };\n",
    );
    expect(await shortNames(root)).toEqual(new Map([['src/a.ts', 2]]));
  });

  it('reads the list: a name, then why it is fixed from outside; comments and blanks apart', () => {
    expect(
      parseAllowlist(
        '# a comment\n\nsql the Migration type\nkey   the contract of a repository\n',
        'list.txt',
      ),
    ).toEqual(
      new Map([
        ['sql', 'the Migration type'],
        ['key', 'the contract of a repository'],
      ]),
    );
    expect(() => parseAllowlist('sql\n', 'list.txt')).toThrow('list.txt:1');
    expect(() => parseAllowlist('sql a\nsql b\n', 'list.txt')).toThrow(
      'list.txt:2',
    );
    expect(() => parseAllowlist('long a reason\n', 'list.txt')).toThrow(
      'list.txt:1',
    );
  });

  it('fails when the list grows, unless the pull request has the label owner-review', () => {
    const base = 'sql a reason\nkey another reason\n';
    expect(allowlistGrowth(base, base, false)).toEqual([]);
    expect(allowlistGrowth('sql a reason\n', base, false)).toEqual([]);
    const grown = base + 'due a column\n';
    const errors = allowlistGrowth(grown, base, false);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('due');
    expect(errors[0]).toContain(ALLOWLIST_FILE);
    expect(errors[0]).toContain('owner-review');
    expect(allowlistGrowth(grown, base, true)).toEqual([]);
    // No list on the base: the change that introduces it has nothing to grow from.
    expect(allowlistGrowth(grown, undefined, false)).toEqual([]);
    // A new reason for a name that was there is no growth.
    expect(
      allowlistGrowth('sql a new reason\nkey another reason\n', base, false),
    ).toEqual([]);
  });

  it('holds exactly the names the owner allowed, each with a reason', () => {
    const listed = parseAllowlist(
      readFileSync(ALLOWLIST_FILE, 'utf8'),
      ALLOWLIST_FILE,
    );
    expect([...listed.keys()].sort()).toEqual(
      [
        'arr',
        'c',
        'd',
        'def',
        'dep',
        'due',
        'g',
        'key',
        'm',
        'msg',
        'n',
        'off',
        'ok',
        'p',
        'ret',
        's',
        'sql',
        'tag',
        'to',
        'toC',
        'url',
      ].sort(),
    );
  });

  it('the command checks the names and the growth of the list against the base', async () => {
    const runGit = (...args: string[]): void => {
      spawnSync('git', [
        '-C',
        root,
        '-c',
        'user.name=x',
        '-c',
        'user.email=x@example.org',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ]);
    };
    putFile(FILE, '');
    mkdirSync(path.join(root, 'src/features/missions'), { recursive: true });
    putFile(ALLOWLIST_FILE, 'sql a reason\n');
    runGit('init', '-q', '-b', 'main');
    runGit('add', '.');
    runGit('commit', '-q', '-m', 'base');
    putFile(ALLOWLIST_FILE, 'sql a reason\nkey another reason\n');
    const said: string[] = [];
    vi.spyOn(console, 'log').mockImplementation(
      (line: string) => void said.push(line),
    );
    vi.spyOn(console, 'error').mockImplementation(
      (line: string) => void said.push(line),
    );
    expect(await namesCommand(root, ['HEAD'], false, '')).toBe(1);
    expect(said.join('\n')).toContain('key');
    said.length = 0;
    expect(await namesCommand(root, ['HEAD'], false, 'owner-review')).toBe(0);
  });

  it('keeps the list at its fixed path: a constant that points elsewhere fails, the path is a literal', () => {
    expect(ALLOWLIST_FILE).toBe('ratchets/name-allowlist.txt');
    expect(allowlistPathErrors(ALLOWLIST_FILE)).toEqual([]);
    const errors = allowlistPathErrors('ratchets/elsewhere.txt');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('ratchets/name-allowlist.txt');
  });

  describe('against a base that has the list', () => {
    const runGit = (...args: string[]): void => {
      spawnSync('git', [
        '-C',
        root,
        '-c',
        'user.name=x',
        '-c',
        'user.email=x@example.org',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ]);
    };
    const said: string[] = [];
    beforeEach(() => {
      said.length = 0;
      vi.spyOn(console, 'log').mockImplementation(
        (line: string) => void said.push(line),
      );
      vi.spyOn(console, 'error').mockImplementation(
        (line: string) => void said.push(line),
      );
      mkdirSync(path.join(root, 'src/features/missions'), { recursive: true });
      putFile(FILE, '');
      putFile(ALLOWLIST_FILE, 'key a contract\n');
      putFile('src/a.ts', "export const entry = { key: 'x' };\n");
      runGit('init', '-q', '-b', 'main');
      runGit('add', '.');
      runGit('commit', '-q', '-m', 'base');
    });

    it('takes a deleted list as an empty one: no exception, the names count again', async () => {
      rmSync(path.join(root, ALLOWLIST_FILE));
      expect(await shortNames(root)).toEqual(new Map([['src/a.ts', 1]]));
      expect(await namesCommand(root, ['HEAD'], false, '')).toBe(1);
      expect(said.join('\n')).toContain('src/a.ts: 1 names shorter than 4');
    });

    it('does not read a list that was moved: its names do not exempt, so the move buys nothing', async () => {
      rmSync(path.join(root, ALLOWLIST_FILE));
      putFile('ratchets/other-list.txt', 'key a contract\nzzz another\n');
      expect(await shortNames(root)).toEqual(new Map([['src/a.ts', 1]]));
      expect(await namesCommand(root, ['HEAD'], false, 'owner-review')).toBe(1);
    });

    it('reads the base at the fixed path, whatever the head says: new names fail without the label', async () => {
      putFile(ALLOWLIST_FILE, 'key a contract\ndue a column\n');
      expect(await namesCommand(root, ['HEAD'], false, '')).toBe(1);
      expect(said.join('\n')).toContain('"due" is new');
      said.length = 0;
      expect(await namesCommand(root, ['HEAD'], false, 'owner-review')).toBe(0);
    });
  });
});
