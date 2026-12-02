// The ratchet files of the code checks (#546): tight, only down against the
// base, carried over a moved file, and lowered by --write, never raised.
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  carried,
  type Counts,
  formatCounts,
  lowered,
  mismatches,
  movedSince,
  parseCounts,
  type Ratchet,
  labelsOf,
  ownerAllows,
  raised,
  runRatchet,
  textAt,
} from '../../scripts/ratchet.ts';

const counts = (entries: Record<string, number>): Map<string, number> =>
  new Map(Object.entries(entries));

describe('the ratchet file', () => {
  it('reads "<key> <count>" and "<key>" alone, and skips comments and blank lines', () => {
    expect(
      parseCounts(
        '# head\n\nsrc/a.ts 3\n  src/core/b.ts  \nsrc/c.ts 12\n',
        'f',
      ),
    ).toEqual(counts({ 'src/a.ts': 3, 'src/core/b.ts': 1, 'src/c.ts': 12 }));
  });

  it('refuses a malformed or repeated line, with its file and line', () => {
    for (const [text, error] of [
      ['src/a.ts 0\n', 'f:1: not "<key> <count>"'],
      ['src/a.ts x\n', 'f:1: not "<key> <count>"'],
      ['src/a.ts 3 4\n', 'f:1: not "<key> <count>"'],
      ['src/a.ts -1\n', 'f:1: not "<key> <count>"'],
      ['src/a.ts 01\n', 'f:1: not "<key> <count>"'],
      ['# c\nsrc/a.ts 2\nsrc/a.ts 1\n', 'f:3: src/a.ts again'],
    ] as const)
      expect(() => parseCounts(text, 'f'), text).toThrow(error);
  });

  it('writes the header as comments and the keys sorted, without zeros, bare when asked', () => {
    const found = counts({ 'src/b.ts': 1, 'src/a.ts': 2, 'src/c.ts': 0 });
    expect(formatCounts(found, ['one', 'two'])).toBe(
      '# one\n# two\nsrc/a.ts 2\nsrc/b.ts 1\n',
    );
    expect(formatCounts(found, [], true)).toBe('src/a.ts 2\nsrc/b.ts\n');
    expect(formatCounts(counts({ 'b/': 1, 'a/': 1 }), [], true)).toBe(
      'a/\nb/\n',
    );
    const text = formatCounts(found, ['h']);
    expect(parseCounts(text, 'f')).toEqual(
      counts({ 'src/a.ts': 2, 'src/b.ts': 1 }),
    );
  });
});

describe('the rules of a ratchet', () => {
  it('fails a new finding and a removed one that is still on the list', () => {
    const stored = counts({ 'src/a.ts': 2, 'src/b.ts': 1 });
    expect(mismatches(stored, stored, 'f.txt', 'names')).toEqual([]);
    expect(
      mismatches(
        counts({ 'src/a.ts': 3, 'src/new.ts': 1 }),
        stored,
        'f.txt',
        'names',
      ),
    ).toEqual([
      'src/a.ts: 3 names, f.txt allows 2. Remove the new ones; only the owner raises a ratchet (#546).',
      'src/b.ts: 0 names, f.txt still says 1. Lower the line in the same change (--write).',
      'src/new.ts: 1 names, f.txt allows 0. Remove the new ones; only the owner raises a ratchet (#546).',
    ]);
  });

  it('refuses a line above the base, also one added, and carries a moved file', () => {
    const base = counts({ 'src/a.ts': 2, 'src/old.ts': 4 });
    const moved = new Map([['src/new.ts', 'src/old.ts']]);
    expect(
      raised(counts({ 'src/a.ts': 1, 'src/new.ts': 4 }), base, moved, 'f'),
    ).toEqual([]);
    expect(
      raised(
        counts({ 'src/a.ts': 3, 'src/new.ts': 5, 'src/c.ts': 1 }),
        base,
        moved,
        'f',
      ),
    ).toEqual([
      'src/a.ts: f allows 3, 2 on the base. A ratchet only goes down; only the owner raises it (#546).',
      'src/c.ts: f allows 1, 0 on the base. A ratchet only goes down; only the owner raises it (#546).',
      'src/new.ts: f allows 5, 4 on the base. A ratchet only goes down; only the owner raises it (#546).',
    ]);
    // Without the move the new path has no line on the base.
    expect(
      raised(counts({ 'src/new.ts': 4 }), base, new Map(), 'f'),
    ).toHaveLength(1);
  });

  it('carries the count of a moved file to its new path, unless the new path has its own', () => {
    const before = counts({ 'src/old.ts': 4, 'src/keep.ts': 1 });
    expect(carried(before, new Map([['src/new.ts', 'src/old.ts']]))).toEqual(
      counts({ 'src/keep.ts': 1, 'src/new.ts': 4 }),
    );
    expect(carried(before, new Map([['src/keep.ts', 'src/old.ts']]))).toEqual(
      before,
    );
    expect(carried(before, new Map([['src/x.ts', 'src/none.ts']]))).toEqual(
      before,
    );
  });

  it('lowers each line to the findings, never above it, and adds no line', () => {
    const stored = counts({ 'src/a.ts': 3, 'src/b.ts': 2, 'src/old.ts': 2 });
    const found = counts({
      'src/a.ts': 1,
      'src/b.ts': 5,
      'src/c.ts': 4,
      'src/new.ts': 1,
    });
    expect(
      lowered(found, stored, new Map([['src/new.ts', 'src/old.ts']])),
    ).toEqual(counts({ 'src/a.ts': 1, 'src/b.ts': 2, 'src/new.ts': 1 }));
  });
});

describe('a ratchet check in a repository', () => {
  let root: string;
  const gitIn = (...args: string[]): string =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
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
  const putFile = (file: string, text: string): void => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  const files = {
    read: (file: string) => readFileSync(path.join(root, file), 'utf8'),
    save: (file: string, text: string) =>
      writeFileSync(path.join(root, file), text),
  };
  /** A ratchet whose findings are given, not searched. */
  const fixed = (found: Counts): Ratchet => ({
    file: 'floors.txt',
    what: 'findings',
    header: ['head'],
    find: () => found,
  });

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'ratchet-'));
    gitIn('init', '-q', '-b', 'main');
    putFile('floors.txt', 'src/a.ts 2\nsrc/old.ts 3\n');
    putFile('src/a.ts', 'a\n');
    putFile('src/old.ts', 'one\ntwo\nthree\nfour\nfive\n');
    gitIn('add', '-A');
    gitIn('commit', '-q', '-m', 'base');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('passes the findings the list holds, and names the base it compared with', async () => {
    const found = counts({ 'src/a.ts': 2, 'src/old.ts': 3 });
    const base = gitIn('rev-parse', 'HEAD');
    expect(
      await runRatchet(root, fixed(found), { base, write: false }, files),
    ).toEqual({
      code: 0,
      lines: ['floors.txt: 5 findings, as the ratchet allows.'],
    });
    expect(
      (
        await runRatchet(
          root,
          fixed(found),
          { base: undefined, write: false },
          files,
        )
      ).lines,
    ).toEqual([
      'floors.txt: 5 findings, as the ratchet allows (no base to compare with).',
    ]);
  });

  it('fails a raised line against the base, even when the findings match it', async () => {
    const base = gitIn('rev-parse', 'HEAD');
    putFile('floors.txt', 'src/a.ts 4\nsrc/old.ts 3\n');
    const found = counts({ 'src/a.ts': 4, 'src/old.ts': 3 });
    const outcome = await runRatchet(
      root,
      fixed(found),
      { base, write: false },
      files,
    );
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toEqual([
      'src/a.ts: floors.txt allows 4, 2 on the base. A ratchet only goes down; only the owner raises it (#546).',
    ]);
    // Without the file on the base there is nothing to compare with.
    expect(textAt(root, base, 'none.txt')).toBeUndefined();
    expect(textAt(root, base, 'floors.txt')).toBe('src/a.ts 2\nsrc/old.ts 3\n');
  });

  it('passes a raised line with the label owner-review, and says so (owner, #546 3)', async () => {
    const base = gitIn('rev-parse', 'HEAD');
    putFile('floors.txt', 'src/a.ts 4\nsrc/old.ts 3\n');
    const found = counts({ 'src/a.ts': 4, 'src/old.ts': 3 });
    const outcome = await runRatchet(
      root,
      fixed(found),
      { base, write: false, ownerRaise: true },
      files,
    );
    expect(outcome).toEqual({
      code: 0,
      lines: [
        'src/a.ts: floors.txt allows 4, 2 on the base. A ratchet only goes down; only the owner raises it (#546). Allowed: the label owner-review.',
        'floors.txt: 7 findings, as the ratchet allows.',
      ],
    });
    // The label allows a raise, not a finding above its line.
    const above = await runRatchet(
      root,
      fixed(counts({ 'src/a.ts': 5, 'src/old.ts': 3 })),
      { base, write: false, ownerRaise: true },
      files,
    );
    expect(above.code).toBe(1);
  });

  it('reads the label from the labels of the pull request', () => {
    expect(ownerAllows('owner-review')).toBe(true);
    expect(ownerAllows('kein-changelog,owner-review')).toBe(true);
    expect(ownerAllows('owner-reviewed,x')).toBe(false);
    expect(ownerAllows('')).toBe(false);
    expect(ownerAllows(undefined)).toBe(false);
  });

  it('lets a push and a merge group raise, as the pull request passed already, and a pull request only with the label (review of #652)', () => {
    // A pull request without a label: none, so no raise (the `||` of the
    // workflow once turned the empty list into the label).
    expect(labelsOf({ GITHUB_EVENT_NAME: 'pull_request', PR_LABELS: '' })).toBe(
      '',
    );
    expect(ownerAllows(labelsOf({ GITHUB_EVENT_NAME: 'pull_request' }))).toBe(
      false,
    );
    expect(
      ownerAllows(
        labelsOf({
          GITHUB_EVENT_NAME: 'pull_request',
          PR_LABELS: 'x,owner-review',
        }),
      ),
    ).toBe(true);
    for (const event of ['push', 'merge_group'])
      expect(ownerAllows(labelsOf({ GITHUB_EVENT_NAME: event }))).toBe(true);
    // Locally there is no event: the labels, none by default.
    expect(ownerAllows(labelsOf({}))).toBe(false);
    expect(ownerAllows(labelsOf({ PR_LABELS: 'owner-review' }))).toBe(true);
  });

  it('fails a finding above its line and one the list still holds', async () => {
    const base = gitIn('rev-parse', 'HEAD');
    const outcome = await runRatchet(
      root,
      fixed(counts({ 'src/a.ts': 3 })),
      { base, write: false },
      files,
    );
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toHaveLength(2);
  });

  it('lowers the file with --write, carried over a moved file, and says when nothing is left', async () => {
    const base = gitIn('rev-parse', 'HEAD');
    gitIn('mv', 'src/old.ts', 'src/new.ts');
    expect(movedSince(root, base)).toEqual(
      new Map([['src/new.ts', 'src/old.ts']]),
    );
    const found = counts({ 'src/a.ts': 1, 'src/new.ts': 3, 'src/c.ts': 2 });
    expect(
      await runRatchet(root, fixed(found), { base, write: true }, files),
    ).toEqual({
      code: 0,
      lines: ['floors.txt: 4 findings allowed now.'],
    });
    expect(files.read('floors.txt')).toBe('# head\nsrc/a.ts 1\nsrc/new.ts 3\n');
    // The moved file keeps the line of its old path against the base.
    const checked = await runRatchet(
      root,
      fixed(counts({ 'src/a.ts': 1, 'src/new.ts': 3 })),
      { base, write: false },
      files,
    );
    expect(checked.code, checked.lines.join('\n')).toBe(0);
    putFile('floors.txt', '# nothing\n');
    expect(
      await runRatchet(root, fixed(new Map()), { base, write: false }, files),
    ).toEqual({
      code: 0,
      lines: ['floors.txt: no findings left: every new one fails (#546).'],
    });
  });

  it('fails without a base it can diff against', async () => {
    await expect(
      runRatchet(
        root,
        fixed(new Map()),
        { base: 'f'.repeat(40), write: true },
        files,
      ),
    ).rejects.toThrow(`git diff against ${'f'.repeat(40)} failed`);
  });
});

describe('the label of the ratchets in ci.yml (review of #652)', () => {
  const CI = readFileSync('.github/workflows/ci.yml', 'utf8');
  const lines = CI.split('\n').filter((l) => l.includes('PR_LABELS:'));

  it('passes the labels as they are, never with a fallback to the label', () => {
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines)
      expect(line.trim()).toBe(
        "PR_LABELS: ${{ join(github.event.pull_request.labels.*.name, ',') }}",
      );
    expect(CI).not.toContain("|| 'owner-review'");
  });
});
