// Auto-merge of Renovate security pull requests by severity (#572): the
// packages of the description, the alerts they fix, the decision, the calls
// to GitHub, and renovate.json and the workflow in step with the script.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  type Alert,
  atLeast,
  decide,
  eligible,
  type Fetch,
  fixedBy,
  verified,
  MARKER,
  OWNER_LABEL,
  run,
  sweep,
  SECURITY_LABEL,
  updatesOf,
} from '../../scripts/security-automerge.ts';

const BODY = [
  'This PR contains the following updates:',
  '',
  '| Package | Change | Age | Confidence |',
  '|---|---|---|---|',
  '| [vite](https://vite.dev) ([source](https://github.com/vitejs/vite)) | [`8.3.7` -> `8.3.8`](https://renovatebot.com/diffs/npm/vite/8.3.7/8.3.8) | age | conf |',
  '| [@sveltejs/kit](https://svelte.dev) | [`2.1.0` → `2.1.4`](https://x) |',
  '| [vite](https://vite.dev) | `8.3.7` -> `9.0.0` |',
  '| not a link | `1.0.0` -> `1.0.1` |',
  '| [nochange](https://x) | 1.0.0 |',
  'text [vite](x) `1` -> `2`',
].join('\n');

const alert = (over: Partial<Alert> = {}): Alert => ({
  number: 1,
  severity: 'high',
  name: 'vite',
  patched: '8.3.8',
  ...over,
});

describe('the packages of a Renovate security pull request (#572)', () => {
  it('reads the table: name and new version, each package once', () => {
    expect(updatesOf(BODY)).toEqual([
      { name: 'vite', to: '8.3.8' },
      { name: '@sveltejs/kit', to: '2.1.4' },
    ]);
    expect(updatesOf('')).toEqual([]);
  });

  it('compares versions by their numbers', () => {
    expect(atLeast('8.3.8', '8.3.8')).toBe(true);
    expect(atLeast('v8.3.9', '8.3.8')).toBe(true);
    expect(atLeast('8.10.0', '8.9.9')).toBe(true);
    expect(atLeast('8.3.7', '8.3.8')).toBe(false);
    expect(atLeast('7.9.9', '8.0.0')).toBe(false);
    expect(atLeast('9.0.0', '8.99.99')).toBe(true);
    expect(atLeast('latest', '1.0.0')).toBe(false);
    expect(atLeast('1.0.0', 'x')).toBe(false);
  });

  it('matches an alert by package and its first patched version', () => {
    const updates = updatesOf(BODY);
    const alerts = [
      alert({ number: 1 }),
      alert({ number: 2, patched: '8.3.9' }),
      alert({ number: 3, patched: null }),
      alert({ number: 4, name: 'other' }),
      alert({ number: 5, name: '@sveltejs/kit', patched: '2.1.2' }),
    ];
    expect(fixedBy(updates, alerts).map((a) => a.number)).toEqual([1, 5]);
  });
});

describe('the packages come from what the pull request changes (review of #573)', () => {
  const FORGED = [
    BODY,
    '',
    '---',
    '',
    '### Release Notes',
    '',
    '<details><summary>other/other-pkg</summary>',
    '',
    '| [other-pkg](https://x) | `1.0.0` -&gt; `99.0.0` |',
    '| [other-pkg](https://x) | `1.0.0` -> `99.0.0` |',
    '</details>',
  ].join('\n');

  it('reads the table only, not the release notes below it', () => {
    expect(updatesOf(FORGED)).toEqual(updatesOf(BODY));
    expect(updatesOf(FORGED).map((u) => u.name)).not.toContain('other-pkg');
  });

  it('keeps an update only when an added line of the manifest or the lockfile names it at that version', () => {
    const updates = [
      { name: 'vite', to: '8.3.8' },
      { name: '@sveltejs/kit', to: '2.1.4' },
      { name: 'other-pkg', to: '99.0.0' },
      { name: 'vite-plugin', to: '8.3.8' },
    ];
    expect(verified(updates, FILES)).toEqual(updates.slice(0, 2));
    // A removed line, another file, a patch GitHub left out: no evidence.
    expect(
      verified(updates, [
        { filename: 'package.json', patch: '-    "vite": "^8.3.8",' },
        { filename: 'docs/x.md', patch: '+ vite@8.3.8' },
        { filename: 'pnpm-lock.yaml' },
      ]),
    ).toEqual([]);
  });
});

describe('verified() on the real format of this repository (review of #573)', () => {
  // Lines of the real pnpm-lock.yaml (lockfileVersion 9.0) and package.json,
  // as a Renovate pull request adds them: the lines are read from the files.
  const lock = readFileSync('pnpm-lock.yaml', 'utf8').split('\n');
  const manifest = readFileSync('package.json', 'utf8').split('\n');
  const find = (lines: string[], pattern: RegExp): string => {
    const line = lines.find((l) => pattern.test(l));
    if (line === undefined) throw new Error(`no line like ${pattern}`);
    return line;
  };
  const patchOf = (filename: string, ...lines: string[]) => ({
    filename,
    patch: ['@@ -1,1 +1,1 @@', ...lines.map((l) => `+${l}`)].join('\n'),
  });

  it('confirms an unscoped package by its entry of the packages and of the snapshots', () => {
    expect(lock[0]).toBe('---');
    expect(lock[1]).toBe("lockfileVersion: '9.0'");
    const entry = find(lock, /^ {2}vite@\d+\.\d+\.\d+:$/);
    const snapshot = find(lock, /^ {2}vite@\d+\.\d+\.\d+\(.+\):$/);
    const to = /^ {2}vite@([\d.]+)/.exec(entry)![1]!;
    for (const line of [entry, snapshot])
      expect(
        verified([{ name: 'vite', to }], [patchOf('pnpm-lock.yaml', line)]),
      ).toEqual([{ name: 'vite', to }]);
    // Another version, or another package that starts with the name: none.
    expect(
      verified(
        [{ name: 'vite', to: '99.0.0' }],
        [patchOf('pnpm-lock.yaml', entry)],
      ),
    ).toEqual([]);
    expect(
      verified([{ name: 'vit', to }], [patchOf('pnpm-lock.yaml', entry)]),
    ).toEqual([]);
  });

  it('confirms a scoped package by its quoted entry', () => {
    const entry = find(lock, /^ {2}'@types\/node@\d+\.\d+\.\d+':$/);
    const to = /@types\/node@([\d.]+)/.exec(entry)![1]!;
    expect(
      verified(
        [{ name: '@types/node', to }],
        [patchOf('pnpm-lock.yaml', entry)],
      ),
    ).toEqual([{ name: '@types/node', to }]);
    expect(
      verified([{ name: 'node', to }], [patchOf('pnpm-lock.yaml', entry)]),
    ).toEqual([]);
  });

  it('confirms a package.json line with a range prefix and with none', () => {
    const ranged = find(manifest, /^ {4}"@types\/node": "\^[\d.]+",?$/);
    const exact = find(manifest, /^ {4}"vite": "[\d.]+",?$/);
    const rangedTo = /\^([\d.]+)"/.exec(ranged)![1]!;
    const exactTo = /: "([\d.]+)"/.exec(exact)![1]!;
    expect(
      verified(
        [{ name: '@types/node', to: rangedTo }],
        [patchOf('package.json', ranged)],
      ),
    ).toHaveLength(1);
    expect(
      verified(
        [{ name: 'vite', to: exactTo }],
        [patchOf('package.json', exact)],
      ),
    ).toHaveLength(1);
    expect(
      verified(
        [{ name: 'vite', to: '99.0.0' }],
        [patchOf('package.json', exact)],
      ),
    ).toEqual([]);
  });
});

describe('the decision (#572)', () => {
  const updates = [{ name: 'vite', to: '8.3.8' }];

  it('merges only for a fixed alert of high or critical', () => {
    expect(decide(updates, [alert({ number: 7 })])).toEqual({
      merge: true,
      alerts: [7],
    });
    expect(
      decide(updates, [
        alert({ number: 7, severity: 'critical' }),
        alert({ number: 8, severity: 'low' }),
      ]),
    ).toEqual({ merge: true, alerts: [7] });
  });

  it('leaves a lower severity, no match and no table for the loop, with the reason', () => {
    expect(decide(updates, [alert({ severity: 'medium' })])).toEqual({
      merge: false,
      comment: `${MARKER}\nThe Dependabot alerts this pull request fixes are below high: #1 (medium). No auto-merge; the release loop merges it.`,
      owner: false,
    });
    expect(decide(updates, [alert({ patched: '9.0.0' })])).toEqual({
      merge: false,
      comment: `${MARKER}\nNo open Dependabot alert matches the versions of this pull request, but the package has high or critical alerts: #1 (high). No auto-merge; this goes to the owner (label frage-owner).`,
      owner: true,
    });
    expect(
      decide(updates, [alert({ patched: '9.0.0', severity: 'low' })]),
    ).toEqual({
      merge: false,
      comment: `${MARKER}\nNo open Dependabot alert matches this pull request. No auto-merge; the release loop merges it.`,
      owner: false,
    });
    expect(decide([], [alert()])).toEqual({
      merge: false,
      comment: `${MARKER}\nNo package found in the table of the description: no auto-merge. The release loop merges this pull request.`,
      owner: false,
    });
  });
});

/** The files a Renovate pull request changes: the manifest and the lockfile. */
const FILES = [
  {
    filename: 'package.json',
    patch: [
      '@@ -3,3 +3,3 @@',
      '-    "vite": "^8.3.7",',
      '+    "vite": "^8.3.8",',
      '-    "@sveltejs/kit": "2.1.0",',
      '+    "@sveltejs/kit": "2.1.4",',
    ].join('\n'),
  },
  {
    filename: 'pnpm-lock.yaml',
    patch: [
      '@@ -9,3 +9,3 @@',
      '-  vite@8.3.7:',
      '+  vite@8.3.8:',
      "+  '@sveltejs/kit@2.1.4':",
    ].join('\n'),
  },
  { filename: 'README.md', patch: '+ vite@99.0.0' },
];

/** A fake GitHub: alerts by package, the comments, what was asked. */
function github(
  alerts: Record<string, object[]>,
  comments: object[] = [],
  files: object[] = FILES,
) {
  const asked: { url: string; method: string; body?: unknown }[] = [];
  const fetcher: Fetch = async (url, init) => {
    const method = init.method ?? 'GET';
    asked.push({
      url,
      method,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    });
    expect(init.headers).toMatchObject({ authorization: 'Bearer tok' });
    if (url.endsWith('/graphql'))
      return new Response(JSON.stringify({ data: {} }), { status: 200 });
    if (url.includes('/pulls/9/files'))
      return new Response(JSON.stringify(files), { status: 200 });
    if (url.endsWith('/labels')) return new Response('[]', { status: 200 });
    if (url.includes('/comments'))
      return new Response(JSON.stringify(method === 'GET' ? comments : {}), {
        status: method === 'GET' ? 200 : 201,
      });
    const m = /package=([^&]+)&per_page=100&page=(\d+)/.exec(url)!;
    const list = alerts[decodeURIComponent(m[1]!)] ?? [];
    const page = Number(m[2]);
    return new Response(
      JSON.stringify(list.slice((page - 1) * 100, page * 100)),
      { status: 200 },
    );
  };
  return { fetcher, asked };
}

const row = (number: number, severity: string, patched: string | null) => ({
  number,
  security_vulnerability: {
    severity,
    first_patched_version: patched ? { identifier: patched } : null,
  },
  dependency: { package: { name: 'vite' } },
});

const pr = {
  repo: 'Heiss/nova-imperium',
  pr: 9,
  nodeId: 'PR_x',
  body: BODY,
  token: 'tok',
};

describe('the run against GitHub (#572)', () => {
  it('merges nothing for a package that only the release notes of the description name (review of #573)', async () => {
    const forged = {
      ...pr,
      body: `| [other-pkg](https://x) | \`1.0.0\` -> \`1.0.1\` |\n\n---\n\n### Release Notes\n\n| [vite](https://x) | \`8.3.7\` -> \`8.3.8\` |`,
    };
    const { fetcher, asked } = github(
      { vite: [row(5, 'high', '8.3.8')] },
      [],
      [{ filename: 'package.json', patch: '+    "other-pkg": "1.0.1",' }],
    );
    const said = await run(forged, fetcher);
    expect(asked.some((a) => a.url.endsWith('/graphql'))).toBe(false);
    expect(said).toContain('No auto-merge');
  });

  it('turns on auto-merge for a high alert, reading every page of alerts', async () => {
    const many = [
      ...Array.from({ length: 100 }, (_, i) => row(100 + i, 'low', '1.0.0')),
      row(5, 'high', '8.3.8'),
    ];
    const { fetcher, asked } = github({ vite: many });
    expect(await run(pr, fetcher)).toBe('Auto-merge on: fixes #5.');
    expect(asked.map((a) => `${a.method} ${a.url}`)).toEqual([
      'GET https://api.github.com/repos/Heiss/nova-imperium/pulls/9/files?per_page=100&page=1',
      'GET https://api.github.com/repos/Heiss/nova-imperium/dependabot/alerts?state=open&package=vite&per_page=100&page=1',
      'GET https://api.github.com/repos/Heiss/nova-imperium/dependabot/alerts?state=open&package=vite&per_page=100&page=2',
      'GET https://api.github.com/repos/Heiss/nova-imperium/dependabot/alerts?state=open&package=%40sveltejs%2Fkit&per_page=100&page=1',
      'POST https://api.github.com/graphql',
    ]);
    expect(asked.at(-1)!.body).toMatchObject({
      variables: { id: 'PR_x' },
      query: expect.stringContaining('mergeMethod: SQUASH'),
    });
  });

  it('comments the reason once and merges nothing', async () => {
    const { fetcher, asked } = github({ vite: [row(5, 'medium', '8.3.8')] });
    const said = await run(pr, fetcher);
    expect(said).toBe(
      'The Dependabot alerts this pull request fixes are below high: #5 (medium). No auto-merge; the release loop merges it.',
    );
    const posts = asked.filter((a) => a.method === 'POST');
    expect(posts).toEqual([
      {
        url: 'https://api.github.com/repos/Heiss/nova-imperium/issues/9/comments',
        method: 'POST',
        body: { body: `${MARKER}\n${said}` },
      },
    ]);
    // The same comment again is not written twice.
    const again = github({ vite: [row(5, 'medium', '8.3.8')] }, [
      { body: `${MARKER}\n${said}` },
    ]);
    await run(pr, again.fetcher);
    expect(again.asked.filter((a) => a.method === 'POST')).toEqual([]);
  });

  it('comments and sets the label frage-owner for high alerts the versions do not match (PR #573)', async () => {
    const { fetcher, asked } = github({ vite: [row(5, 'critical', '9.0.0')] });
    const said = await run(pr, fetcher);
    expect(said).toContain('this goes to the owner (label frage-owner)');
    expect(asked.filter((a) => a.method === 'POST')).toEqual([
      {
        url: 'https://api.github.com/repos/Heiss/nova-imperium/issues/9/comments',
        method: 'POST',
        body: { body: `${MARKER}\n${said}` },
      },
      {
        url: 'https://api.github.com/repos/Heiss/nova-imperium/issues/9/labels',
        method: 'POST',
        body: { labels: [OWNER_LABEL] },
      },
    ]);
    const refused: Fetch = async (url) =>
      url.endsWith('/labels')
        ? new Response('{}', { status: 403 })
        : url.includes('/files')
          ? new Response(JSON.stringify(FILES), { status: 200 })
          : new Response(
              JSON.stringify(
                url.includes('/comments') ? [] : [row(5, 'high', '9.0.0')],
              ),
              { status: 200 },
            );
    await expect(run(pr, refused)).rejects.toThrow('GitHub: label of #9: 403');
  });

  it('stops at an error of GitHub', async () => {
    const denied: Fetch = async (url) =>
      url.includes('/files')
        ? new Response(JSON.stringify(FILES), { status: 200 })
        : new Response('{}', { status: 403 });
    await expect(run(pr, denied)).rejects.toThrow(
      'GitHub: Dependabot alerts of vite: 403',
    );
    const noFiles: Fetch = async () => new Response('{}', { status: 403 });
    await expect(run(pr, noFiles)).rejects.toThrow('GitHub: files of #9: 403');
    const refused: Fetch = async (url) =>
      url.includes('/files')
        ? new Response(JSON.stringify(FILES), { status: 200 })
        : url.endsWith('/graphql')
          ? new Response(JSON.stringify({ errors: [{ message: 'no' }] }), {
              status: 200,
            })
          : new Response(JSON.stringify([row(5, 'high', '8.3.8')]), {
              status: 200,
            });
    await expect(run(pr, refused)).rejects.toThrow(
      'GitHub: auto-merge: 200 no',
    );
    const noComments: Fetch = async (url) =>
      url.includes('/comments')
        ? new Response('{}', { status: 500 })
        : new Response(url.includes('/files') ? JSON.stringify(FILES) : '[]', {
            status: 200,
          });
    await expect(run(pr, noComments)).rejects.toThrow(
      'GitHub: comments of #9: 500',
    );
    const noPost: Fetch = async (url, init) =>
      url.includes('/comments') && init.method === 'POST'
        ? new Response('{}', { status: 403 })
        : new Response(url.includes('/files') ? JSON.stringify(FILES) : '[]', {
            status: 200,
          });
    await expect(run(pr, noPost)).rejects.toThrow('GitHub: comment on #9: 403');
  });
});

describe('renovate.json and the workflow (#572; owner, 2026-12-01)', () => {
  const config = JSON.parse(readFileSync('renovate.json', 'utf8')) as Record<
    string,
    unknown
  >;
  const workflow = readFileSync(
    '.github/workflows/security-automerge.yml',
    'utf8',
  );

  it('lets Renovate merge nothing by itself, at any level of the configuration', () => {
    const text = JSON.stringify(config);
    expect(text).not.toMatch(/"automerge":true/);
    expect(text).not.toContain('automergeSchedule');
    expect(config.automerge).toBe(false);
    const alerts = config.vulnerabilityAlerts as Record<string, unknown>;
    expect(alerts.automerge).toBe(false);
    expect(alerts.packageRules).toBeUndefined();
  });

  it('labels the security pull requests as the sweep and the script expect', () => {
    const alerts = config.vulnerabilityAlerts as { labels: string[] };
    expect(alerts.labels).toEqual([SECURITY_LABEL]);
    expect(workflow).toContain('permission-vulnerability-alerts: read');
    expect(workflow).toContain('node scripts/security-automerge.ts');
    // The code of a pull request is never checked out.
    expect(workflow).toContain(
      'ref: ${{ github.event.repository.default_branch }}',
    );
    expect(workflow).not.toMatch(
      /head\.sha|head\.ref|github\.event\.pull_request/,
    );
  });

  it('runs on a schedule and by hand, in the environment that holds the App key', () => {
    expect(workflow).toMatch(/^on:\n {2}schedule:\n {4}- cron: /m);
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain('environment: release');
  });

  // 2026-12-05: GitHub restricts pull_request_target on public repositories,
  // every run of this workflow ended in startup_failure. No workflow may
  // use it again, so a restricted trigger cannot switch a check off unseen.
  it('lets no workflow use the restricted trigger pull_request_target', () => {
    const dir = '.github/workflows';
    const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files)
      expect(
        readFileSync(`${dir}/${f}`, 'utf8').replace(/^\s*#.*$/gm, ''),
        f,
      ).not.toContain('pull_request_target');
  });
});

describe('the sweep of the open pull requests', () => {
  const repo = 'o/r';
  const pr = (over: Record<string, unknown> = {}) => ({
    number: 9,
    node_id: 'PR_9',
    body: BODY,
    user: { login: 'renovate[bot]' },
    head: { repo: { full_name: repo } },
    labels: [{ name: SECURITY_LABEL }],
    auto_merge: null,
    ...over,
  });
  type Listed = Parameters<typeof eligible>[0];

  it('handles only Renovate pull requests of this repository with the label that are not on auto-merge yet', () => {
    expect(eligible(pr() as Listed, repo)).toBe(true);
    for (const over of [
      { user: { login: 'someone' } },
      { user: null },
      { head: { repo: { full_name: 'fork/r' } } },
      { head: { repo: null } },
      { labels: [{ name: 'other' }] },
      { labels: [] },
      { auto_merge: { merge_method: 'squash' } },
    ])
      expect(eligible(pr(over) as Listed, repo), JSON.stringify(over)).toBe(
        false,
      );
  });

  it('runs each eligible pull request, reports failures and goes on', async () => {
    const list = [
      pr(),
      pr({ number: 10, user: { login: 'x' } }),
      pr({ number: 11 }),
    ];
    const calls: string[] = [];
    const fetcher: Fetch = async (url) => {
      calls.push(url);
      if (url.includes('/pulls?'))
        return new Response(JSON.stringify(list), { status: 200 });
      if (url.includes('/pulls/11/files'))
        return new Response('{}', { status: 403 });
      if (url.includes('/files'))
        return new Response(JSON.stringify(FILES), { status: 200 });
      if (url.endsWith('/graphql')) return new Response('{}', { status: 200 });
      return new Response(JSON.stringify([row(5, 'high', '8.3.8')]), {
        status: 200,
      });
    };
    const out = await sweep(fetcher, repo, 't');
    expect(out.done).toEqual(['#9: Auto-merge on: fixes #5.']);
    expect(out.failed).toEqual(['#11: GitHub: files of #11: 403']);
    expect(calls.some((u) => u.includes('/pulls/10/'))).toBe(false);
  });

  it('reads every page of the list and stops at an error', async () => {
    const urls: string[] = [];
    const paged: Fetch = async (url) => {
      urls.push(url);
      const full = Array.from({ length: 100 }, (_, i) =>
        pr({ number: i + 1, labels: [] }),
      );
      return new Response(JSON.stringify(url.includes('page=1') ? full : []), {
        status: 200,
      });
    };
    expect(await sweep(paged, repo, 't')).toEqual({ done: [], failed: [] });
    expect(urls).toHaveLength(2);
    await expect(
      sweep(async () => new Response('{}', { status: 500 }), repo, 't'),
    ).rejects.toThrow('GitHub: open pull requests: 500');
  });
});
