// The ratchet of the type escapes (#560): what counts as an escape, which
// files are counted, and the check of a change against its base.
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  baseCount,
  changedFiles,
  countCode,
  counted,
  countFile,
  countSvelte,
  grown,
  parseStatus,
  report,
  run,
} from '../../scripts/type-escapes.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

/** A git repository; `put` writes a file, `commit` commits all and gives the commit. */
const repo = () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'type-escapes-'));
  made.push(dir);
  const git = (...args: string[]): string =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      stdio: 'pipe',
      env: {
        PATH: process.env.PATH,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_SYSTEM: '/dev/null',
        GIT_AUTHOR_NAME: 'x',
        GIT_AUTHOR_EMAIL: 'x@example.org',
        GIT_COMMITTER_NAME: 'x',
        GIT_COMMITTER_EMAIL: 'x@example.org',
      },
    }).trim();
  git('init', '-q', '-b', 'main');
  const put = (file: string, text: string): void => {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  };
  const commit = (): string => {
    git('add', '-A');
    git('commit', '-qm', 'c', '--allow-empty');
    return git('rev-parse', 'HEAD');
  };
  return { dir, git, put, commit };
};

/** A file with n non-null assertions, each on a line of its own. */
const bangs = (n: number, extra = ''): string =>
  `${extra}declare const x: { a?: number };\n${'x.a!;\n'.repeat(n)}`;

describe('type escapes', () => {
  it('counts assertions but `as const`, non-null assertions and `any`', () => {
    expect(countCode('const a = 1;')).toBe(0);
    expect(countCode('const a = [1] as const;')).toBe(0);
    expect(countCode('const a = b as number;')).toBe(1);
    expect(countCode('const a = b as unknown as number;')).toBe(2);
    expect(countCode('const a = <number>b;')).toBe(1);
    expect(countCode('const a = b!;')).toBe(1);
    expect(countCode('const a = b!.c!;')).toBe(2);
    expect(countCode('let a: any;')).toBe(1);
    expect(countCode('function f(a: any[]): Promise<any> {}')).toBe(2);
    expect(countCode('const a = b satisfies number;')).toBe(0);
    expect(countCode('const a = b !== c;')).toBe(0);
    expect(countCode('type Any = { any: string };')).toBe(0);
  });

  it('counts every switched-off check', () => {
    expect(countCode('// @ts-ignore\nconst a = 1;')).toBe(1);
    expect(countCode('// @ts-expect-error: no\nconst a = 1;')).toBe(1);
    expect(countCode('// @ts-nocheck\n')).toBe(1);
    expect(countCode('// eslint-disable-next-line no-x\n')).toBe(1);
    expect(countCode('/* eslint-disable */\n// eslint-disable-line\n')).toBe(2);
    expect(countCode('// ts-ignore is fine as a word\n')).toBe(0);
  });

  it('counts a Svelte component whole: its scripts and its markup (owner, 2026-12-01)', () => {
    const svelte = [
      '<script lang="ts" module>const a = b as number; const k = [1] as const;</script>',
      '<p>{#each items as item}{item!}{/each}{x as string}{<number>y}</p>',
      '<script lang="ts">let c: any;</script>',
      '<!-- eslint-disable -->',
      '<style>p { color: red; }</style>',
    ].join('\n');
    // b as number, item!, x as string, <number>y, any, the switched-off
    // check; not `as const` and not the `as` of an each block.
    expect(countSvelte(svelte)).toBe(6);
    expect(countFile('src/client/A.svelte', svelte)).toBe(6);
    expect(countFile('src/client/a.ts', 'const a = b!;')).toBe(1);
    expect(countSvelte('<p>none</p>')).toBe(0);
    expect(countSvelte('<script lang="ts">let a = 1;</script><b>{a}</b>')).toBe(
      0,
    );
  });

  it('counts the code of the client, the server and the core, without tests', () => {
    for (const file of [
      'src/client/a.ts',
      'src/client/views/A.svelte',
      'src/client/a.svelte.ts',
      'src/server/http/app.ts',
      'src/core/rules.ts',
      // Generated files are ignored by git and never reach a change; a name
      // does not make a file generated (#591, review).
      'src/core/a.gen.ts',
      'src/core/sub/test-helpers.ts',
    ])
      expect(counted(file), file).toBe(true);
    for (const file of [
      'src/client/a.test.ts',
      'src/client/a.svelte.test.ts',
      'src/server/test-helpers.ts',
      'src/test/http.ts',
      'src/features/x/entry.ts',
      'scripts/a.ts',
      'e2e/a.ts',
      'src/client/a.css',
      'src/client/a.tsx',
      'x/src/client/a.ts',
    ])
      expect(counted(file), file).toBe(false);
  });

  it('reads the changes of git: changed, added, renamed, copied; not deleted', () => {
    const out = [
      'M',
      'src/a.ts',
      'A',
      'src/b.ts',
      'R087',
      'src/old.ts',
      'src/new.ts',
      'C100',
      'src/c.ts',
      'src/d.ts',
      'D',
      'src/gone.ts',
      'T',
      'src/t.ts',
      '',
    ].join('\0');
    expect(parseStatus(out)).toEqual([
      { file: 'src/a.ts', before: 'src/a.ts' },
      { file: 'src/b.ts', before: undefined },
      { file: 'src/new.ts', before: 'src/old.ts' },
      { file: 'src/d.ts', before: 'src/c.ts' },
      { file: 'src/t.ts', before: 'src/t.ts' },
    ]);
    expect(parseStatus('')).toEqual([]);
  });

  it('says which file grew, by how much, and what to do', () => {
    expect(
      report([
        { file: 'src/core/a.ts', count: 3, base: 1 },
        { file: 'src/core/b.ts', count: 1, base: 0 },
      ]),
    ).toBe(
      'src/core/a.ts has 3 type escapes, 2 more than on its base (1). Type it instead: no `as` but `as const`, no `!`, no `any`, no switched-off check (#560).\n' +
        'src/core/b.ts has 1 type escapes, 1 more than on its base (0). Type it instead: no `as` but `as const`, no `!`, no `any`, no switched-off check (#560).',
    );
  });

  describe('against the base commit', () => {
    it('passes a file with as many escapes as on the base, or fewer', () => {
      const { dir, put, commit } = repo();
      put('src/core/a.ts', bangs(2));
      const base = commit();
      put('src/core/a.ts', bangs(2, '// changed\n'));
      expect(run(dir, true, base)).toEqual({
        code: 0,
        text: 'Type escapes: no file has more than on its base.',
      });
      put('src/core/a.ts', bangs(1));
      commit();
      expect(grown(dir, base)).toEqual([]);
    });

    it('fails a file that gained an escape, in a commit or in the working tree', () => {
      const { dir, put, commit } = repo();
      put('src/core/a.ts', bangs(2));
      const base = commit();
      put('src/core/a.ts', bangs(3));
      expect(grown(dir, base)).toEqual([
        { file: 'src/core/a.ts', count: 3, base: 2 },
      ]);
      commit();
      const result = run(dir, true, base);
      expect(result.code).toBe(1);
      expect(result.text).toContain('src/core/a.ts has 3 type escapes');
    });

    it('starts a new file at none, committed or not yet added', () => {
      const { dir, put, commit } = repo();
      put('src/core/a.ts', bangs(0));
      const base = commit();
      put('src/server/new.ts', bangs(1));
      expect(grown(dir, base)).toEqual([
        { file: 'src/server/new.ts', count: 1, base: 0 },
      ]);
      commit();
      expect(grown(dir, base)).toEqual([
        { file: 'src/server/new.ts', count: 1, base: 0 },
      ]);
    });

    it('keeps the escapes of a renamed file as its base', () => {
      const { dir, git, put, commit } = repo();
      put('src/core/old.ts', bangs(2, '// a long file\n'.repeat(20)));
      const base = commit();
      renameSync(
        path.join(dir, 'src/core/old.ts'),
        path.join(dir, 'src/core/new.ts'),
      );
      commit();
      expect(git('diff', '--name-status', '-M', base).split('\t')[0]).toMatch(
        /^R/,
      );
      expect(grown(dir, base)).toEqual([]);
    });

    it('counts a committed file renamed to *.gen.ts or test-helpers.ts: only the files the repository ignores are generated', () => {
      const { dir, put, commit } = repo();
      put('src/core/a.ts', bangs(0));
      put('src/core/b.ts', bangs(0));
      const base = commit();
      // A rename hides nothing: the new name is a file like any other.
      put('src/core/a.gen.ts', bangs(3));
      put('src/core/sub/test-helpers.ts', bangs(2));
      commit();
      expect(grown(dir, base)).toEqual([
        { file: 'src/core/a.gen.ts', count: 3, base: 0 },
        { file: 'src/core/sub/test-helpers.ts', count: 2, base: 0 },
      ]);
    });

    it('does not count tests, deleted files or other folders', () => {
      const { dir, put, commit, git } = repo();
      put('src/core/gone.ts', bangs(0));
      const base = commit();
      put('src/core/a.test.ts', bangs(5));
      put('scripts/a.ts', bangs(5));
      git('rm', '-q', 'src/core/gone.ts');
      commit();
      expect(changedFiles(dir, base)).toEqual([]);
      expect(run(dir, true, base).code).toBe(0);
    });

    it('reads the escapes on the base by the old name, none for a new file', () => {
      const { dir, put, commit } = repo();
      put('src/core/a.ts', bangs(4));
      const base = commit();
      expect(baseCount(dir, base, { file: 'x', before: 'src/core/a.ts' })).toBe(
        4,
      );
      expect(baseCount(dir, base, { file: 'x', before: undefined })).toBe(0);
      expect(
        baseCount(dir, base, { file: 'x', before: 'src/core/no.ts' }),
      ).toBe(0);
    });

    it('fails on a diff git cannot make', () => {
      const { dir, commit } = repo();
      commit();
      expect(() => changedFiles(dir, 'HEAD~5')).toThrow(
        'git diff against HEAD~5 failed.',
      );
    });
  });

  it('needs the base in the CI, and skips locally without one', () => {
    const { dir, commit } = repo();
    commit();
    expect(() => run(dir, true)).toThrow(
      'The CI passes the base commit: type-escapes.ts <base>.',
    );
    // No origin/main in the repository: nothing to compare with.
    expect(run(dir, false)).toEqual({
      code: 0,
      text: 'Type escapes: no base to compare with (skipped).',
    });
  });
});
