// What the loop queue reads from GitHub (#697, Geklärt rounds 2 to 4 and the
// review of #701): REST only, by a fake of the API. Only the decisions of the
// owner (the repository is public), the native sub-issues, the nightly runs
// that count, and for a pull request its diff, its open review threads and the
// log of its first red job. Every list is read page by page.
import { describe, expect, it } from 'vitest';
import {
  ciGateOf,
  excerptOf,
  EXCERPT_LINES,
  fetchSnapshot,
  type RestApi,
} from '../../scripts/loop-github.ts';
import { isDesignStudy } from '../../scripts/loop-model.ts';
import { MOMENT } from './loop-fixtures.ts';

const repo = 'heiss/nova-imperium';
const base = `repos/${repo}`;

const OWNER = { user: { login: 'Heiss' }, author_association: 'OWNER' };
const STRANGER = { user: { login: 'someone' }, author_association: 'NONE' };

const issueRow = (
  number: number,
  labels: string[],
  extra: Record<string, unknown> = {},
) => ({
  number,
  title: `Issue ${number}`,
  labels: labels.map((name) => ({ name })),
  created_at: '2026-11-01T00:00:00Z',
  comments: 0,
  body: '',
  ...OWNER,
  ...extra,
});

const comment = (body: string, date: string, author = OWNER) => ({
  body,
  created_at: date,
  ...author,
});

const pullRow = (number: number, branch: string, extra = {}) => ({
  number,
  title: `Pull ${number}`,
  body: '',
  draft: false,
  created_at: '2026-12-01T00:00:00Z',
  user: { login: 'Heiss' },
  head: { ['ref']: branch, ['sha']: `sha${number}` },
  mergeable_state: 'clean',
  ...extra,
});

/** The routes of a list read page by page: the items, then an empty page. */
const listed = (path: string, items: unknown[]): Record<string, unknown> => ({
  [`${path}&page=1`]: items,
  [`${path}&page=2`]: [],
});

/** The check runs of a head, in one page. */
const checks = (commit: string, runs: unknown[]): Record<string, unknown> =>
  listedRuns(commit, [runs]);

/** The check runs of a head, one array per page. */
function listedRuns(
  commit: string,
  pages: unknown[][],
): Record<string, unknown> {
  const routes: Record<string, unknown> = {};
  [...pages, []].forEach((runs, index) => {
    routes[
      `${base}/commits/${commit}/check-runs?per_page=100&page=${index + 1}`
    ] = { check_runs: runs };
  });
  return routes;
}

const nightlyPath = (workflow: string): string =>
  `${base}/actions/workflows/${workflow}/runs?branch=main&event=schedule&status=completed&per_page=10`;

const NIGHTLY_ROUTES = Object.fromEntries(
  ['ci.yml', 'mutation.yml', 'migrations-nightly.yml', 'unit-nightly.yml'].map(
    (workflow) => [nightlyPath(workflow), { workflow_runs: [] }],
  ),
);

/** The routes every snapshot needs, plus the ones of a test; a function as a route answers anew each time. */
function fake(
  routes: Record<string, unknown>,
  issues: unknown[],
  pulls: { number: number }[],
): { github: RestApi; calls: string[] } {
  const served: Record<string, unknown> = {
    ...listed(`${base}/issues?state=open&per_page=100`, issues),
    ...listed(`${base}/pulls?state=open&per_page=100`, pulls),
    [`${base}/contents/VERSION?ref=main`]: {
      content: Buffer.from('26.12.1\n').toString('base64'),
    },
    [`${base}/tags?per_page=100&page=1`]: [],
    [`${base}/git/trees/main:okf/log`]: { truncated: false, tree: [] },
    [`${base}/git/matching-refs/heads/claude`]: [
      { ['ref']: 'refs/heads/claude/work-on-it-105' },
    ],
    ...NIGHTLY_ROUTES,
    ...routes,
  };
  const calls: string[] = [];
  const github: RestApi = async (path) => {
    calls.push(path);
    if (!(path in served)) throw new Error(`unexpected call ${path}`);
    const answer = served[path];
    return typeof answer === 'function' ? answer() : answer;
  };
  return { github, calls };
}

/** The reads of an issue that may be built: its blockers and its sub-issues. */
const quiet = (number: number): Record<string, unknown> => ({
  [`${base}/issues/${number}/dependencies/blocked_by`]: [],
  [`${base}/issues/${number}/sub_issues?per_page=100`]: [],
});

describe('the owner of an organization repository (#764)', () => {
  const orgRepo = 'nova-imperium-game/nova-imperium';
  const viewedAs = (association: string) => ({
    user: { login: 'Heiss' },
    author_association: association,
  });
  const decisions = async (association: string) => {
    const { github } = fake(
      {
        ...listed(`${base}/issues/10/comments?per_page=100`, [
          comment(
            'Geklärt: do it.',
            '2026-12-04T09:00:00Z',
            viewedAs(association),
          ),
        ]),
        [`${base}/issues/10/dependencies/blocked_by`]: [],
        [`${base}/issues/10/sub_issues?per_page=100`]: [],
      },
      [issueRow(10, ['ready'], { comments: 1, ...viewedAs(association) })],
      [],
    );
    // The routes of the fake are those of `repo`; the organization's own are mapped onto them.
    const snapshot = await fetchSnapshot(
      (path) => github(path.replace(`repos/${orgRepo}/`, `${base}/`)),
      orgRepo,
      MOMENT,
    );
    const [first] = snapshot.issues;
    return first!.geklaert;
  };

  it('counts a member of the organization like the owner', async () => {
    expect(await decisions('MEMBER')).toBe('2026-12-04T09:00:00Z');
    expect(await decisions('OWNER')).toBe('2026-12-04T09:00:00Z');
  });

  it('still refuses collaborators, contributors and strangers', async () => {
    for (const association of ['COLLABORATOR', 'CONTRIBUTOR', 'NONE'])
      expect(await decisions(association), association).toBeNull();
  });
});

describe('the decisions: only the owner, in three forms, on every page', () => {
  const { github, calls } = fake(
    {
      ...listed(`${base}/issues/10/comments?per_page=100`, [
        comment('Discussion: what about X?', '2026-11-19T00:00:00Z'),
        comment(
          'Geklärt (owner): from a stranger.',
          '2026-11-20T00:00:00Z',
          STRANGER,
        ),
        comment(
          'Clarified (owner, 2026-11-21): A.\n\n---\n_Generated by [Claude Code](x)_',
          '2026-11-21T09:00:00Z',
        ),
        comment('Bot: coverage 90 %', '2026-11-21T10:00:00Z'),
        comment('Owner decision (2026-11-22): B.', '2026-11-22T09:00:00Z'),
      ]),
      ...quiet(10),
      ...quiet(11),
    },
    [
      issueRow(10, ['ready'], { comments: 5, body: 'Body of the owner' }),
      issueRow(11, ['ready'], { body: 'Text of a stranger', ...STRANGER }),
    ],
    [],
  );

  it('keeps „Geklärt“, „Clarified“ and „Owner decision“ of the owner, and no other comment', async () => {
    const [first] = (await fetchSnapshot(github, repo, MOMENT)).issues;
    expect(first!.geklaert).toBe('2026-11-21T09:00:00Z');
    expect(first!.decisions).toEqual([
      'Clarified (owner, 2026-11-21): A.\n\n---\n_Generated by [Claude Code](x)_',
      'Owner decision (2026-11-22): B.',
    ]);
  });

  it('takes the text of the body only from the owner, because the repository is public', async () => {
    const data = await fetchSnapshot(github, repo, MOMENT);
    expect(data.issues.map((item) => item.body)).toEqual([
      'Body of the owner',
      '',
    ]);
    expect(calls.every((call) => call.startsWith('repos/'))).toBe(true);
  });

  it('reads the comments page by page', async () => {
    const paged = fake(
      {
        [`${base}/issues/20/comments?per_page=100&page=1`]: [
          comment('Talk', '2026-11-01T00:00:00Z'),
        ],
        [`${base}/issues/20/comments?per_page=100&page=2`]: [
          comment('Geklärt: on the second page.', '2026-11-05T00:00:00Z'),
        ],
        [`${base}/issues/20/comments?per_page=100&page=3`]: [],
        ...quiet(20),
      },
      [issueRow(20, ['ready'], { comments: 2 })],
      [],
    );
    const [only] = (await fetchSnapshot(paged.github, repo, MOMENT)).issues;
    expect(only!.geklaert).toBe('2026-11-05T00:00:00Z');
  });
});

describe('sub-issues: children, the parent, the inherited priority', () => {
  const rows = [
    issueRow(30, ['prio:hoch'], { comments: 1 }),
    issueRow(31, [], {
      comments: 1,
      parent_issue_url: `https://api.github.com/${base}/issues/30`,
    }),
    issueRow(32, ['idea'], { comments: 3 }),
    // A child the list does not name a parent of: its parent's sub-issues do.
    issueRow(34, ['ready']),
  ];
  const routes = {
    [`${base}/issues/30/sub_issues?per_page=100`]: [
      { number: 31, state: 'open' },
      { number: 33, state: 'closed' },
      { number: 34, state: 'open' },
    ],
    [`${base}/issues/30/dependencies/blocked_by`]: [],
    ...listed(`${base}/issues/30/comments?per_page=100`, [
      comment('Geklärt: the parent.', '2026-11-02T00:00:00Z'),
    ]),
    // The child has no label of its own: it is read because of the priority of its parent.
    ...quiet(31),
    ...quiet(34),
    ...listed(`${base}/issues/31/comments?per_page=100`, [
      comment('Geklärt: the child.', '2026-11-03T00:00:00Z'),
    ]),
  };

  it('reads the sub-issues of every issue that may be built, open and closed, though the list holds no count', async () => {
    const { github } = fake(routes, rows, []);
    const data = await fetchSnapshot(github, repo, MOMENT);
    expect(data.issues[0]).toMatchObject({
      parent: null,
      children: [
        { number: 31, closed: false },
        { number: 33, closed: true },
        { number: 34, closed: false },
      ],
    });
    expect(data.issues[1]).toMatchObject({ parent: 30, children: [] });
    expect(data.issues[3]).toMatchObject({ number: 34, parent: 30 });
  });

  it('inherits the priority before it decides what to read: comments and blockers of the child are read', async () => {
    const { github, calls } = fake(routes, rows, []);
    const data = await fetchSnapshot(github, repo, MOMENT);
    expect(data.issues[1]!.geklaert).toBe('2026-11-03T00:00:00Z');
    expect(
      calls.some((call) => call.startsWith(`${base}/issues/31/dependencies`)),
    ).toBe(true);
  });

  it('asks for nothing of an issue that is no candidate and not taken', async () => {
    const { github, calls } = fake(routes, rows, []);
    await fetchSnapshot(github, repo, MOMENT);
    expect(calls.some((call) => call.includes('/issues/32/'))).toBe(false);
  });
});

describe('the other reads: blockers, questions, tags, the version', () => {
  it('finds the open blockers, the last question of a frage-owner issue, the tags and VERSION', async () => {
    const { github } = fake(
      {
        ...quiet(50),
        ...quiet(51),
        [`${base}/issues/50/dependencies/blocked_by`]: [
          { number: 7, state: 'open' },
          { number: 8, state: 'closed' },
        ],
        [`${base}/tags?per_page=100&page=1`]: [{ name: '26.12.1' }],
        [`${base}/tags?per_page=100&page=2`]: [],
      },
      [
        issueRow(50, ['ready']),
        issueRow(51, ['frage-owner'], {
          body: 'Intro\n\n## Offene Fragen\n\n1. First?\n2. Second question about the lock?\n\n## Other',
        }),
      ],
      [],
    );
    const data = await fetchSnapshot(github, repo, MOMENT);
    expect(data.issues[0]!.blockedBy).toEqual([7]);
    expect(data.issues[1]!.question).toBe('2. Second question about the lock?');
    expect(data.release).toMatchObject({
      version: '26.12.1',
      tags: ['26.12.1'],
    });
  });
});

describe('in progress since, and the branches', () => {
  const { github, calls } = fake(
    {
      ...listed(`${base}/issues/40/events?per_page=100`, [
        {
          event: 'labeled',
          created_at: '2026-11-20T00:00:00Z',
          label: { name: 'in progress' },
        },
        {
          event: 'unlabeled',
          created_at: '2026-11-21T00:00:00Z',
          label: { name: 'in progress' },
        },
        {
          event: 'labeled',
          created_at: '2026-11-22T00:00:00Z',
          label: { name: 'ready' },
        },
        {
          event: 'labeled',
          created_at: '2026-11-25T00:00:00Z',
          label: { name: 'in progress' },
        },
      ]),
      ...quiet(41),
      [`${base}/issues/40/sub_issues?per_page=100`]: [],
    },
    [issueRow(40, ['in progress']), issueRow(41, ['ready'])],
    [],
  );

  it('takes the time of the last time the label was put on, and asks for no events of an issue without it', async () => {
    const data = await fetchSnapshot(github, repo, MOMENT);
    expect(data.issues.map((item) => item.progressSince)).toEqual([
      '2026-11-25T00:00:00Z',
      null,
    ]);
    expect(calls.some((call) => call.includes('/issues/41/events'))).toBe(
      false,
    );
  });

  it('reads the branches of the loop in one call, without the prefix of the ref', async () => {
    const data = await fetchSnapshot(github, repo, MOMENT);
    expect(data.branches).toEqual(['claude/work-on-it-105']);
    // The endpoint ignores `page`: without a page parameter, or the loop of `pages` never ends.
    const refCalls = calls.filter((call) => call.includes('matching-refs'));
    expect(refCalls.length).toBeGreaterThan(0);
    expect(refCalls.every((call) => !call.includes('page'))).toBe(true);
  });
});

describe('an own pull request: diff, review threads, red job', () => {
  const routes = {
    [`${base}/pulls/5`]: pullRow(5, 'claude/work-105', {
      mergeable_state: 'dirty',
    }),
    ...listedRuns('sha5', [
      [
        { id: 1, name: 'lint', status: 'completed', conclusion: 'success' },
        {
          id: 2,
          name: 'unit tests',
          status: 'completed',
          conclusion: 'failure',
        },
      ],
      [
        { id: 3, name: 'e2e', status: 'completed', conclusion: 'failure' },
        { id: 4, name: 'CI Gate', status: 'completed', conclusion: 'failure' },
      ],
    ]),
    ...listed(`${base}/pulls/5/files?per_page=100`, [
      { filename: 'src/a.ts' },
      { filename: 'scripts/b.ts' },
    ]),
    [`${base}/pulls/5/ccr/review_threads`]: [
      { resolved: true, path: 'src/a.ts', line: 3, comment_ids: [71] },
      { resolved: false, path: 'src/a.ts', line: 9, comment_ids: [72, 73] },
      { resolved: false, path: 'scripts/b.ts', line: null, comment_ids: [74] },
    ],
    [`${base}/pulls/comments/72`]: {
      body: 'Please rename this.\nSecond line.',
    },
    [`${base}/pulls/comments/74`]: { body: 'Why?' },
    [`${base}/actions/jobs/2/logs`]: [
      '2026-12-03T10:00:00.1234567Z ##[group]Run tests',
      '2026-12-03T10:00:01.0000000Z  ✓ fine.test.ts',
      '2026-12-03T10:00:02.0000000Z  FAIL players.test.ts > names',
      '2026-12-03T10:00:03.0000000Z AssertionError: expected 3 to be 4',
      '2026-12-03T10:00:04.0000000Z Test Files  1 failed',
    ].join('\n'),
  };

  it('reads the files and the check runs page by page, the open review threads with the start of their first comment, and the first red job besides the gate', async () => {
    const { github } = fake(routes, [], [{ number: 5 }]);
    const found = (await fetchSnapshot(github, repo, MOMENT)).pulls[0]!;
    expect(found.files).toEqual(['src/a.ts', 'scripts/b.ts']);
    expect(found.ciGate).toBe('failure');
    expect(found.reviews).toEqual([
      'src/a.ts:9 Please rename this.',
      'scripts/b.ts:? Why?',
    ]);
    expect(found.failure).toEqual({
      jobName: 'unit tests',
      excerpt: [
        'FAIL players.test.ts > names',
        'AssertionError: expected 3 to be 4',
        'Test Files  1 failed',
      ].join('\n'),
    });
    expect(found.state).toBe('dirty');
  });

  it('says so when the threads or the log cannot be read, and does not fail', async () => {
    const broken: Record<string, unknown> = { ...routes };
    delete broken[`${base}/pulls/5/ccr/review_threads`];
    delete broken[`${base}/actions/jobs/2/logs`];
    const { github } = fake(broken, [], [{ number: 5 }]);
    const found = (await fetchSnapshot(github, repo, MOMENT)).pulls[0]!;
    expect(found.reviews).toEqual([
      '(review threads not readable: unexpected call repos/heiss/nova-imperium/pulls/5/ccr/review_threads)',
    ]);
    expect(found.failure!.excerpt).toContain(
      '(log not readable: unexpected call',
    );
  });

  it('asks for the merge state once more when GitHub has not worked it out yet, and reports unknown if it still has not', async () => {
    let answers = 0;
    const lazy = fake(
      {
        ...routes,
        [`${base}/pulls/5`]: () => {
          answers += 1;
          return pullRow(5, 'claude/work-105', {
            mergeable_state: answers === 1 ? 'unknown' : 'clean',
          });
        },
      },
      [],
      [{ number: 5 }],
    );
    expect(
      (await fetchSnapshot(lazy.github, repo, MOMENT)).pulls[0]!.state,
    ).toBe('clean');
    expect(answers).toBe(2);
    const stuck = fake(
      {
        ...routes,
        [`${base}/pulls/5`]: pullRow(5, 'claude/work-105', {
          mergeable_state: 'unknown',
        }),
      },
      [],
      [{ number: 5 }],
    );
    expect(
      (await fetchSnapshot(stuck.github, repo, MOMENT)).pulls[0]!.state,
    ).toBe('unknown');
  });
});

describe('design studies, Renovate and the logs of red pull requests', () => {
  const study = fake(
    {
      [`${base}/pulls/6`]: pullRow(6, 'claude/map-study'),
      ...checks('sha6', []),
      ...listed(`${base}/pulls/6/files?per_page=100`, [
        { filename: 'docs/design/map/README.md' },
        { filename: 'docs/design/map/map.png' },
      ]),
    },
    [],
    [{ number: 6 }],
  );

  it('knows a design study by its files, not only by its title, and reads no threads or logs of it', async () => {
    const found = (await fetchSnapshot(study.github, repo, MOMENT)).pulls[0]!;
    expect(found.title).toBe('Pull 6');
    expect(isDesignStudy(found)).toBe(true);
    expect(found.reviews).toEqual([]);
    expect(study.calls.some((call) => call.includes('ccr'))).toBe(false);
  });

  const renovate = (number: number, ciGate: string, title: string) => ({
    [`${base}/pulls/${number}`]: pullRow(number, `renovate/pkg-${number}`, {
      title,
      user: { login: 'renovate[bot]' },
    }),
    ...checks(`sha${number}`, [
      {
        id: 90 + number,
        name: 'CI Gate',
        status: 'completed',
        conclusion: ciGate,
      },
      {
        id: 80 + number,
        name: 'audit',
        status: 'completed',
        conclusion: ciGate,
      },
    ]),
  });

  it('reads no diff and no threads of a Renovate pull request, but the red job of a red one', async () => {
    const { github, calls } = fake(
      {
        ...renovate(7, 'success', 'Update dependency a'),
        ...renovate(8, 'failure', 'Update dependency b [SECURITY]'),
        [`${base}/actions/jobs/88/logs`]: 'audit failed: 3 vulnerabilities',
      },
      [],
      [{ number: 7 }, { number: 8 }],
    );
    const found = (await fetchSnapshot(github, repo, MOMENT)).pulls;
    expect(found.map((item) => [item.files, item.reviews])).toEqual([
      [[], []],
      [[], []],
    ]);
    expect(found[0]!.failure).toBeNull();
    expect(found[1]!.failure).toEqual({
      jobName: 'audit',
      excerpt: 'audit failed: 3 vulnerabilities',
    });
    expect(
      calls.some((call) => call.includes('/files') || call.includes('ccr')),
    ).toBe(false);
  });
});

describe('the nightly runs and the retrospectives', () => {
  const nightlyRun = (conclusion: string | null, address: string) => ({
    conclusion,
    html_url: address,
  });

  it('takes the latest finished run that counts: a cancelled run does not hide a red one, a run in progress is not asked for', async () => {
    const { github, calls } = fake(
      {
        [nightlyPath('ci.yml')]: {
          workflow_runs: [
            nightlyRun('cancelled', 'x/3'),
            nightlyRun('skipped', 'x/2'),
            nightlyRun('failure', 'x/1'),
            nightlyRun('success', 'x/0'),
          ],
        },
        [nightlyPath('mutation.yml')]: {
          workflow_runs: [
            nightlyRun('timed_out', 'y/2'),
            nightlyRun('success', 'y/1'),
          ],
        },
        [nightlyPath('migrations-nightly.yml')]: {
          workflow_runs: [nightlyRun('cancelled', 'z/1')],
        },
      },
      [],
      [],
    );
    expect((await fetchSnapshot(github, repo, MOMENT)).nightly).toEqual([
      { workflow: 'ci.yml', conclusion: 'failure', url: 'x/1' },
      { workflow: 'mutation.yml', conclusion: 'failure', url: 'y/2' },
      { workflow: 'migrations-nightly.yml', conclusion: 'none', url: '' },
      { workflow: 'unit-nightly.yml', conclusion: 'none', url: '' },
    ]);
    expect(
      calls
        .filter((call) => call.includes('/runs?'))
        .every((call) => call.includes('status=completed')),
    ).toBe(true);
  });

  it('finds the retrospectives in the tree of the folder, which holds more than the 1,000 files a listing shows', async () => {
    const { github } = fake(
      {
        [`${base}/git/trees/main:okf/log`]: {
          truncated: false,
          tree: [
            { path: '2026-11-30-retro-26-11-31.md' },
            { path: '2026-11-30-something.md' },
          ],
        },
      },
      [],
      [],
    );
    expect(
      (await fetchSnapshot(github, repo, MOMENT)).release.retroFiles,
    ).toEqual(['2026-11-30-retro-26-11-31.md']);
    const truncated = fake(
      { [`${base}/git/trees/main:okf/log`]: { truncated: true, tree: [] } },
      [],
      [],
    );
    await expect(fetchSnapshot(truncated.github, repo, MOMENT)).rejects.toThrow(
      'truncated',
    );
  });
});

describe('the excerpt of a job log', () => {
  it('keeps the last lines that name an error, without the time stamps, each at most 200 characters', () => {
    const lines = [...Array(30).keys()].map(
      (index) => `2026-12-03T10:00:00Z error number ${index}`,
    );
    const excerpt = excerptOf(
      ['ok', ...lines, 'x'.repeat(300)].join('\n'),
    ).split('\n');
    expect(excerpt).toHaveLength(EXCERPT_LINES);
    expect(excerpt.at(-1)).toBe('error number 29');
    expect(excerpt[0]).toBe('error number 18');
  });

  it('takes the last lines when none names an error, and leaves an empty log empty', () => {
    expect(excerptOf('a\n\nb\nc')).toBe('a\nb\nc');
    expect(excerptOf('')).toBe('');
    expect(excerptOf(`${'y'.repeat(300)} failed`).length).toBe(200);
  });
});

describe('the result of the CI Gate of a head (#701)', () => {
  const gate = (id: number, status: string, conclusion: string | null) => ({
    id,
    name: 'CI Gate',
    status,
    conclusion,
  });
  const other = {
    id: 99,
    name: 'lint',
    status: 'completed',
    conclusion: 'failure',
  };

  it.each([
    ['no gate', [other], 'none'],
    ['one that succeeded', [gate(1, 'completed', 'success')], 'success'],
    ['one that failed', [gate(1, 'completed', 'failure')], 'failure'],
    ['one that timed out', [gate(1, 'completed', 'timed_out')], 'failure'],
    [
      'the skipped gates of a draft before the real one (#705)',
      [
        gate(1, 'completed', 'skipped'),
        gate(2, 'completed', 'skipped'),
        gate(3, 'completed', 'success'),
      ],
      'success',
    ],
    [
      'the skipped gates of a draft and the real one still running (#705)',
      [gate(1, 'completed', 'skipped'), gate(2, 'in_progress', null)],
      'pending',
    ],
    [
      'skipped gates only',
      [gate(1, 'completed', 'skipped'), gate(2, 'completed', 'skipped')],
      'pending',
    ],
    ['a cancelled gate only', [gate(1, 'completed', 'cancelled')], 'pending'],
    [
      'a failure and the rerun that is running',
      [gate(1, 'completed', 'failure'), gate(2, 'queued', null)],
      'pending',
    ],
    [
      'a failure and the newer rerun that succeeded, in any order',
      [gate(7, 'completed', 'success'), gate(3, 'completed', 'failure')],
      'success',
    ],
    [
      'a success and the newer run that failed',
      [gate(3, 'completed', 'success'), gate(7, 'completed', 'failure')],
      'failure',
    ],
    [
      'a failure and a newer cancelled run',
      [gate(3, 'completed', 'failure'), gate(7, 'completed', 'cancelled')],
      'failure',
    ],
  ])('reads %s', (_name, runs, expected) => {
    expect(ciGateOf(runs)).toBe(expected);
  });

  it('does not take a red job besides the gate for the gate', () => {
    expect(ciGateOf([other, gate(1, 'completed', 'success')])).toBe('success');
  });
});
