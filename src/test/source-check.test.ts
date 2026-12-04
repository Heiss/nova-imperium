// The check of #554: every new or changed [E] in okf/ names its source, every
// pull request links an issue with a „Geklärt“ comment, with the exceptions.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  blocksOf,
  changedLines,
  type Cli,
  clarified,
  escapeRegExp,
  exemption,
  RELEASE_BOT,
  type Fetch,
  hasSource,
  issueRefs,
  issueUrl,
  main,
  type PullRequest,
  prFailure,
  unsourced,
} from '../../scripts/source-check.ts';

describe('the blocks of a Markdown file (#554)', () => {
  it('splits items, paragraphs and table rows, without front matter and code', () => {
    const md = [
      '---',
      'title: [E] in front matter',
      '---',
      '# Title',
      '',
      '* **[E]** one',
      '  goes on',
      '  * nested',
      '* two',
      '',
      'A paragraph',
      'goes on.',
      '| a | [E] |',
      '```',
      '[E] in code',
      '```',
      '1. numbered',
    ].join('\n');
    const blocks = blocksOf(md);
    expect(blocks.map((b) => [b.from, b.to, b.text.split('\n')[0]])).toEqual([
      [4, 4, '# Title'],
      [6, 7, '* **[E]** one'],
      [8, 8, '  * nested'],
      [9, 9, '* two'],
      [11, 12, 'A paragraph'],
      [13, 13, '| a | [E] |'],
      [17, 17, '1. numbered'],
    ]);
    expect(blocks[2]!.context).toBe('* **[E]** one\n  goes on');
    expect(blocks[3]!.context).toBe('');
    expect(blocks[5]!.context).toBe('');
  });

  it('reads the edges of items, fences, tables and rules', () => {
    const md = [
      '* item',
      '  | a | b',
      '  * nested after a table',
      'a * b goes on',
      '',
      '10. ten',
      'x. no item',
      '11. eleven',
      'text ``` not a fence',
      '   ',
      '  ```',
      '  [E] in code',
      '  ```',
      '---',
      'after a rule',
    ].join('\n');
    const blocks = blocksOf(md);
    expect(blocks.map((b) => [b.from, b.text])).toEqual([
      [1, '* item'],
      [2, '  | a | b'],
      [3, '  * nested after a table\na * b goes on'],
      [6, '10. ten\nx. no item'],
      [8, '11. eleven\ntext ``` not a fence'],
      [14, '---\nafter a rule'],
    ]);
    // A table row ends the list: the item after it has no parent.
    expect(blocks[1]!.context).toBe('');
    expect(blocks[2]!.context).toBe('');
  });

  it('gives a nested item every open item above it as context', () => {
    expect(blocksOf('* a\n  * b\n    * c')[2]!.context).toBe('* a\n  * b');
  });

  it('keeps a file without a closing front matter whole', () => {
    expect(blocksOf('---\n* a').map((b) => b.text)).toEqual(['---', '* a']);
  });
});

describe('the source of an [E] (#554)', () => {
  it('is an issue, its address, or the owner with a date', () => {
    expect(hasSource('**[E]** (owner, 2026-11-16) D1')).toBe(true);
    expect(hasSource('**[E]** D1 (2026-11-16, Owner)')).toBe(true);
    expect(hasSource('**[E]** as #221 decided')).toBe(true);
    expect(
      hasSource(
        'see https://github.com/nova-imperium-game/nova-imperium/issues/521#c',
      ),
    ).toBe(true);
    expect(hasSource('**[E]** the owner said so')).toBe(false);
    expect(hasSource('**[E]** on 2026-11-16')).toBe(false);
    expect(hasSource('**[E]** colour &#160; or a#1 or /#2')).toBe(false);
    expect(hasSource('**[E]** ownership 2026-11-16')).toBe(false);
  });

  it('takes the address of an issue of this repository only (CodeQL)', () => {
    const own = 'https://github.com/nova-imperium-game/NOVA-imperium/pull/7';
    for (const text of [
      own,
      `(${own})`,
      `[x](${own})`,
      `<${own}>`,
      `a\n${own}`,
    ])
      expect(hasSource(text)).toBe(true);
    for (const text of [
      'https://github.com/Other/repo/issues/7',
      'https://evil.com/github.com/nova-imperium-game/nova-imperium/issues/7',
      'evil.com/https://github.com/nova-imperium-game/nova-imperium/issues/7',
      'https://github.com/nova-imperium-game/nova-imperium-fork/issues/7',
      'https://github.com/nova-imperium-game/nova-imperium/issues/x7',
      'github.com/nova-imperium-game/nova-imperium/issues/7',
    ])
      expect(hasSource(text)).toBe(false);
    // The repository of the check, from GITHUB_REPOSITORY.
    expect(hasSource('https://github.com/a/b/issues/1', 'a/b')).toBe(true);
    expect(hasSource('https://github.com/a/b/issues/1')).toBe(false);
    expect(
      unsourced(
        'okf/a.md',
        '* **[E]** https://github.com/a/b/issues/1',
        null,
        'a/b',
      ),
    ).toEqual([]);
  });

  it('finds the new or changed [E] without a source, also with its parent as source', () => {
    const md = [
      '* **[E]** sourced (owner, 2026-11-16)',
      '* **[E]** not sourced',
      '  still the same item',
      '* **[E]** D1 (#221)',
      '  * **[E]** nested, the parent names it',
      '* no decision',
    ].join('\n');
    expect(unsourced('okf/a.md', md, null)).toEqual([
      'okf/a.md:2: * **[E]** not sourced',
    ]);
    // Only what the diff touched: the continuation line counts.
    expect(unsourced('okf/a.md', md, new Set([3]))).toEqual([
      'okf/a.md:2: * **[E]** not sourced',
    ]);
    expect(unsourced('okf/a.md', md, new Set([1, 4, 5, 6]))).toEqual([]);
    expect(unsourced('okf/a.md', md, new Set())).toEqual([]);
    // The line of a nested item is named without its indent.
    expect(
      unsourced('okf/b.md', '* no source\n  * **[E]** nested', null),
    ).toEqual(['okf/b.md:2: * **[E]** nested']);
  });
});

describe('the lines a diff changed (#554)', () => {
  it('takes the added lines and the place of a removal, per file', () => {
    const diff = [
      'diff --git a/okf/a.md b/okf/a.md',
      '--- a/okf/a.md',
      '+++ b/okf/a.md',
      '@@ -3 +3 @@',
      '@@ -10,2 +11,3 @@',
      '@@ -20,2 +22,0 @@',
      'diff --git a/okf/gone.md b/okf/gone.md',
      '+++ /dev/null',
      '@@ -1,3 +0,0 @@',
      '+++ b/okf/new.md',
      '@@ -0,0 +1,2 @@',
    ].join('\n');
    const lines = changedLines(diff);
    expect([...lines.keys()]).toEqual(['okf/a.md', 'okf/new.md']);
    expect([...lines.get('okf/a.md')!]).toEqual([3, 11, 12, 13, 22, 23]);
    expect([...lines.get('okf/new.md')!]).toEqual([1, 2]);
  });

  it('reads long hunks, no hunk inside a line, and a path without the prefix', () => {
    const lines = changedLines(
      [
        '+++ okf/b/x.md',
        '@@ -100,12 +120,12 @@',
        'x@@ -1 +5 @@',
        '@@ -1,1 +140 @@',
      ].join('\n'),
    );
    expect([...lines.keys()]).toEqual(['okf/b/x.md']);
    expect([...lines.get('okf/b/x.md')!]).toEqual([
      ...Array.from({ length: 12 }, (_, k) => 120 + k),
      140,
    ]);
  });
});

describe('the clarified issue of a pull request (#554)', () => {
  const pr: PullRequest = {
    number: 600,
    body: 'Fixes #549, see #600 and https://github.com/nova-imperium-game/nova-imperium/issues/521 and &#160; x#5',
    author: 'someone',
    head: 'claude/x',
    labels: [],
    repo: 'nova-imperium-game/nova-imperium',
  };

  it('names the issues of the body, each once, without itself', () => {
    expect(issueRefs(pr.body, pr.repo, 600)).toEqual([549, 521]);
    expect(
      issueRefs(
        '#5 #5 https://github.com/nova-imperium-game/nova-imperium/pull/5',
        pr.repo,
        1,
      ),
    ).toEqual([5]);
    expect(
      issueRefs('https://github.com/Other/repo/issues/7', pr.repo, 1),
    ).toEqual([]);
    // A dot of the repository is a dot, not any sign.
    expect(issueRefs('https://github.com/axb/c/issues/7', 'a.b/c', 1)).toEqual(
      [],
    );
    expect(issueRefs('https://github.com/a.b/c/issues/7', 'a.b/c', 1)).toEqual([
      7,
    ]);
  });

  it('escapes every sign of a regular expression in the repository (CodeQL)', () => {
    expect(escapeRegExp('a.b*c+d?e^f$g{h}i(j)k|l[m]n\\o')).toBe(
      'a\\.b\\*c\\+d\\?e\\^f\\$g\\{h\\}i\\(j\\)k\\|l\\[m\\]n\\\\o',
    );
    expect(issueRefs('https://github.com/a+/b/issues/3', 'a+/b', 1)).toEqual([
      3,
    ]);
    expect(issueRefs('https://github.com/aa/b/issues/3', 'a+/b', 1)).toEqual(
      [],
    );
    expect(issueRefs('https://github.com/a/b/issues/3', 'a?/b', 1)).toEqual([]);
    expect(issueUrl('x/y', true).flags).toBe('gim');
    expect(issueUrl('x/y').flags).toBe('im');
  });

  it('is clarified by a comment that starts with „Geklärt“', () => {
    expect(clarified(['x', '  Geklärt (owner, 2026-12-01): …'])).toBe(true);
    expect(clarified(['Geklärt, Nachtrag (owner)'])).toBe(true);
    expect(clarified(['Noch nicht Geklärt', 'geklärt'])).toBe(false);
    expect(clarified([])).toBe(false);
  });

  it('is not needed for Renovate and the label „kein-issue“ [V]', () => {
    expect(exemption(pr)).toBeNull();
    expect(exemption({ ...pr, labels: ['x', 'kein-issue'] })).toBe(
      'the label kein-issue',
    );
    expect(exemption({ ...pr, author: 'renovate[bot]' })).toBe('Renovate');
    // Only the author counts: a branch named renovate/… of a person is none.
    expect(exemption({ ...pr, head: 'renovate/vite-8.x' })).toBeNull();
    expect(
      exemption({ ...pr, author: 'peter', head: 'renovate/vite-8.x' }),
    ).toBeNull();
    expect(exemption({ ...pr, head: 'claude/release/x' })).toBeNull();
  });

  it('is not needed for the release, the hotfix and its merge-back, only from the release bot [V] (review of #652)', () => {
    // The author of the pull request release/main on GitHub (2026-12-02).
    expect(RELEASE_BOT).toBe('nova-imperium-release[bot]');
    const heads = {
      'release/main': 'the release pull request',
      'sec-fix/GHSA-1': 'the automatic hotfix of the release App',
      'hotfix-back/hotfix-26.12': 'the automatic hotfix of the release App',
    };
    for (const [head, why] of Object.entries(heads)) {
      expect(exemption({ ...pr, author: RELEASE_BOT, head })).toBe(why);
      // A person, another bot or a lookalike with that branch: a pull request like any other.
      for (const author of [
        'peter',
        'other[bot]',
        'nova-release[bot]',
        'nova-imperium-release',
      ])
        expect(exemption({ ...pr, author, head })).toBeNull();
    }
    // The release bot with another branch is none either.
    expect(
      exemption({ ...pr, author: RELEASE_BOT, head: 'feature/x' }),
    ).toBeNull();
  });

  /** A fake GitHub with the comments of each issue, in pages of 100. */
  function github(comments: Record<number, string[]>, status = 200) {
    const asked: string[] = [];
    const fetcher: Fetch = async (url, init) => {
      asked.push(url);
      expect(init.headers).toEqual({
        accept: 'application/vnd.github+json',
        authorization: 'Bearer tok',
        'user-agent': 'nova-imperium-source-check',
      });
      const m = /issues\/(\d+)\/comments\?per_page=100&page=(\d+)/.exec(url)!;
      const list = comments[Number(m[1])];
      if (!list) return new Response('{}', { status: 404 });
      if (status !== 200) return new Response('{}', { status });
      const page = Number(m[2]);
      const slice = list
        .slice((page - 1) * 100, page * 100)
        .map((body) => ({ body }));
      return new Response(JSON.stringify(slice), { status: 200 });
    };
    return { fetcher, asked };
  }

  it('passes with a clarified issue, also on a later page', async () => {
    const many = [...Array.from({ length: 100 }, () => 'x'), 'Geklärt: ja'];
    const { fetcher, asked } = github({ 549: ['nope'], 521: many });
    expect(await prFailure(pr, fetcher, 'tok')).toBeNull();
    expect(
      asked.map((u) =>
        u.replace(
          'https://api.github.com/repos/nova-imperium-game/nova-imperium/issues/',
          '',
        ),
      ),
    ).toEqual([
      '549/comments?per_page=100&page=1',
      '521/comments?per_page=100&page=1',
      '521/comments?per_page=100&page=2',
    ]);
  });

  it('fails without a link, and without a clarified issue among them', async () => {
    const { fetcher } = github({ 549: ['nope'] });
    expect(await prFailure({ ...pr, body: 'no link' }, fetcher, 'tok')).toBe(
      'The pull request links no issue. Link the issue with its „Geklärt“ comment, or set the label kein-issue for CI and docs only.',
    );
    expect(await prFailure(pr, fetcher, 'tok')).toBe(
      'None of the linked issues (#549, #521) has a comment that starts with „Geklärt“.',
    );
  });

  it('asks nothing for an exception, and stops at an error of GitHub', async () => {
    const { fetcher, asked } = github({});
    expect(
      await prFailure({ ...pr, labels: ['kein-issue'] }, fetcher, 'tok'),
    ).toBeNull();
    expect(asked).toEqual([]);
    const broken = github({ 549: [] }, 500);
    await expect(prFailure(pr, broken.fetcher, 'tok')).rejects.toThrow(
      'GitHub: comments of #549: 500',
    );
  });

  it('asks at most 20 issues', async () => {
    const body = Array.from({ length: 25 }, (_, i) => `#${i + 1}`).join(' ');
    const { fetcher, asked } = github(
      Object.fromEntries(Array.from({ length: 25 }, (_, i) => [i + 1, ['no']])),
    );
    expect(await prFailure({ ...pr, body }, fetcher, 'tok')).toContain('#25');
    expect(asked).toHaveLength(20);
  });
});

describe('the command line (#554; owner, 2026-12-01: mutated, with tests)', () => {
  const made: string[] = [];
  afterAll(() => {
    for (const dir of made) rmSync(dir, { recursive: true, force: true });
  });

  /** A git repository with okf/; `git` runs a command in it. */
  function repo() {
    const dir = mkdtempSync(path.join(tmpdir(), 'source-check-'));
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
          GIT_AUTHOR_NAME: 't',
          GIT_AUTHOR_EMAIL: 't@example.org',
          GIT_COMMITTER_NAME: 't',
          GIT_COMMITTER_EMAIL: 't@example.org',
        },
      });
    const write = (file: string, text: string) => {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), text);
    };
    git('init', '-q', '-b', 'main');
    return { dir, git, write };
  }

  const cli = (cwd: string, over: Partial<Cli> = {}) => {
    const lines: string[] = [];
    return {
      lines,
      cli: {
        cwd,
        env: {},
        fetcher: async () => new Response('[]'),
        out: (line: string) => lines.push(line),
        ...over,
      } as Cli,
    };
  };

  it('checks the [E] the branch added or changed since its base', async () => {
    const r = repo();
    r.write('okf/a.md', '* **[E]** old, no source\n* **[E]** sourced #1\n');
    r.write('README.md', '* **[E]** not in okf\n');
    r.git('add', '.');
    r.git('commit', '-qm', 'base');
    const base = r.git('rev-parse', 'HEAD').trim();
    r.write(
      'okf/a.md',
      '* **[E]** old, no source\n* **[E]** sourced #1\n* **[E]** new, no source\n',
    );
    r.write('okf/b/c.md', '* **[E]** https://github.com/a/b/issues/3\n');
    r.write('okf/x.txt', '* **[E]** not markdown\n');
    r.git('add', '.');
    r.git('commit', '-qm', 'change');
    const fail = cli(r.dir);
    expect(await main(fail.cli, ['okf', base])).toBe(1);
    expect(fail.lines).toEqual([
      '::error::okf/a.md:3: * **[E]** new, no source — an [E] names its source (#N, or owner with a date)',
      '::error::okf/b/c.md:1: * **[E]** https://github.com/a/b/issues/3 — an [E] names its source (#N, or owner with a date)',
      '2 new or changed [E] without a source.',
    ]);
    // The repository of GITHUB_REPOSITORY is the one whose issues count.
    const other = cli(r.dir, { env: { GITHUB_REPOSITORY: 'a/b' } });
    expect(await main(other.cli, ['okf', base])).toBe(1);
    expect(other.lines.at(-1)).toBe('1 new or changed [E] without a source.');
    const head = cli(r.dir);
    expect(await main(head.cli, ['okf', 'HEAD'])).toBe(0);
    expect(head.lines).toEqual(['0 new or changed [E] without a source.']);
  });

  it('counts every [E] of okf/ without a source, as a report', async () => {
    const r = repo();
    r.write('okf/a.md', '* **[E]** no source\n* **[E]** owner, 2026-12-01\n');
    r.write('okf/sub/b.md', '* **[E]** none either\n');
    r.write('okf/sub/c.txt', '* **[E]** not markdown\n');
    const c = cli(r.dir);
    expect(await main(c.cli, ['count'])).toBe(0);
    expect(c.lines).toEqual([
      'okf/a.md:1: * **[E]** no source',
      'okf/sub/b.md:1: * **[E]** none either',
      '2 [E] in okf/ without a source today.',
    ]);
  });

  it('checks the pull request of the environment', async () => {
    const asked: string[] = [];
    const env = {
      PR_NUMBER: '9',
      PR_BODY: 'Fixes #5',
      PR_AUTHOR: 'someone',
      PR_HEAD: 'claude/x',
      PR_LABELS: 'a,,b',
      GITHUB_REPOSITORY: 'nova-imperium-game/nova-imperium',
      GITHUB_TOKEN: 'tok',
    };
    const answer = (body: string) =>
      cli('.', {
        env,
        fetcher: async (url, init) => {
          asked.push(url);
          expect(init.headers).toMatchObject({ authorization: 'Bearer tok' });
          return new Response(JSON.stringify([{ body }]));
        },
      });
    const ok = answer('Geklärt: ja');
    expect(await main(ok.cli, ['pr'])).toBe(0);
    expect(ok.lines).toEqual([]);
    expect(asked).toEqual([
      'https://api.github.com/repos/nova-imperium-game/nova-imperium/issues/5/comments?per_page=100&page=1',
    ]);
    const no = answer('noch offen');
    expect(await main(no.cli, ['pr'])).toBe(1);
    expect(no.lines).toEqual([
      '::error::None of the linked issues (#5) has a comment that starts with „Geklärt“.',
    ]);
    const free = cli('.', { env: { ...env, PR_LABELS: 'x,kein-issue' } });
    expect(await main(free.cli, ['pr'])).toBe(0);
    const empty = cli('.', { env: {} });
    expect(await main(empty.cli, ['pr'])).toBe(1);
    expect(empty.lines[0]).toMatch(/^::error::The pull request links no issue/);
  });

  it('names its commands without one or with an unknown one', async () => {
    for (const args of [[], ['other'], ['okf']]) {
      const c = cli('.');
      expect(await main(c.cli, args)).toBe(2);
      expect(c.lines).toEqual([
        args[0] === 'okf'
          ? 'usage: source-check.ts okf <base-sha>'
          : 'usage: source-check.ts okf <base-sha> | pr | count',
      ]);
    }
  });
});
