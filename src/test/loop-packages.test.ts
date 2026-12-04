// The work packages of the release loop (#697, Geklärt rounds 2 and 3; owner,
// 2026-12-03): at most three, existing own pull requests first, at most four
// own open, Renovate as packages, sub-issues (a parent is its own last
// package, children inherit the priority, what was started comes first),
// bundling by domain label only. Each rule of the prose that moved into the
// script is named here by its test.
import { describe, expect, it } from 'vitest';
import { buildQueue, terseOf } from '../../scripts/loop-queue.ts';
import { slugOf } from '../../scripts/loop-packages.ts';
import { BUNDLE_LIMIT, PACKAGE_LIMIT } from '../../scripts/loop-model.ts';
import type { Pull } from '../../scripts/loop-model.ts';
import { issue, pull, ready, snapshot } from './loop-fixtures.ts';

const packagesOf = (data: ReturnType<typeof snapshot>) =>
  buildQueue(data).packages;

const issuesOf = (data: ReturnType<typeof snapshot>): number[][] =>
  packagesOf(data).map((item) => item.issues);

describe('at most three packages, in the order of the stages', () => {
  const data = snapshot({
    issues: [
      ready(31, '10', ['domain:ui']),
      ready(32, '11', ['domain:gameplay']),
      ready(33, '12', ['domain:social']),
      ready(34, '13', ['domain:delivery']),
      issue(35, ['blocks-ci'], { createdAt: '2026-12-02T00:00:00Z' }),
    ],
  });

  it('names no more than PACKAGE_LIMIT packages, the blocks-ci one first', () => {
    expect(PACKAGE_LIMIT).toBe(3);
    expect(issuesOf(data)).toEqual([[35], [31], [32]]);
  });

  it('gives each package its stage, the reason of its rank, why it is bundled and the path of its pack', () => {
    const [first, second] = packagesOf(data);
    expect(first).toMatchObject({
      name: 'issue-35',
      kind: 'new',
      pull: null,
      stage: 1,
      reason: 'blocks-ci',
      pack: '.loop/context/issue-35.md',
    });
    expect(first!.branch).toBe('claude/issue-35-35');
    expect(second).toMatchObject({
      stage: 3,
      reason: 'ready, Geklärt',
      note: 'one issue: no other buildable issue of its domain on this stage',
    });
  });

  it('proposes a branch that ends in the number of its first issue, so the pull request names it', () => {
    const named = snapshot({
      issues: [
        ready(41, '10', ['domain:ui'], {
          title: 'Fix the Sternenkarte: zoom!',
        }),
      ],
    });
    expect(packagesOf(named)[0]!.branch).toBe(
      'claude/fix-the-sternenkarte-zoom-41',
    );
    expect(
      slugOf('Ünïcode  — Titel (#12), lang genug für mehr als vier Wörter'),
    ).toBe('unicode-titel-12-lang');
  });

  it('is the same for any order of the input', () => {
    const reversed = snapshot({ issues: [...data.issues].reverse() });
    expect(issuesOf(reversed)).toEqual(issuesOf(data));
  });

  it('names no package while a release is tagged, and a nightly failure and a retrospective are packages without an issue', () => {
    const tagging = snapshot({
      issues: data.issues,
      release: { version: '26.12.1', tags: [], retroFiles: [] },
    });
    expect(packagesOf(tagging)).toEqual([]);
    const work = snapshot({
      nightly: [
        { workflow: 'ci.yml', conclusion: 'failure', url: 'https://x/1' },
      ],
      release: { version: '26.11.25', tags: ['26.11.25'], retroFiles: [] },
    });
    expect(
      packagesOf(work).map((item) => [item.name, item.branch, item.issues]),
    ).toEqual([
      ['retro-26-11-25', 'claude/retro-26-11-25', []],
      ['nightly-ci-yml', 'claude/nightly-ci-yml', []],
    ]);
  });
});

describe('existing own pull requests come first, at most four own', () => {
  it('lists the own pull requests that need work, the oldest first, before every new package', () => {
    const data = snapshot({
      issues: [ready(1, '10', ['domain:ui'])],
      pulls: [
        pull(12, {
          draft: true,
          branch: 'claude/second-work',
          createdAt: '2026-12-02T00:00:00Z',
          closes: [5],
        }),
        pull(11, {
          ciGate: 'failure',
          branch: 'claude/first-work',
          createdAt: '2026-12-01T00:00:00Z',
        }),
      ],
    });
    const [first, second, third] = packagesOf(data);
    expect(first).toMatchObject({
      name: 'pr-11',
      kind: 'pull',
      pull: 11,
      branch: 'claude/first-work',
      stage: null,
      reason: 'open pull request: ci red',
      note: 'repair the red CI',
    });
    expect(second).toMatchObject({ name: 'pr-12', issues: [5] });
    expect(second!.note).toBe('finish it and mark it ready for review');
    expect(third).toMatchObject({ kind: 'new', issues: [1] });
  });

  it('names what each status needs, and none for a pull request that only waits', () => {
    const statuses: [Partial<Pull>, string | null][] = [
      [{ state: 'dirty' }, 'resolve the conflict with main'],
      [{ state: 'behind' }, 'bring it up to date with main'],
      [{ ciGate: 'none' }, 'start its CI'],
      [{ ciGate: 'pending' }, null],
      [{ ciGate: 'success' }, null],
    ];
    for (const [extra, action] of statuses) {
      const found = packagesOf(snapshot({ pulls: [pull(7, extra)] }));
      expect(found[0]?.note ?? null, JSON.stringify(extra)).toBe(action);
    }
  });

  it('proposes no new package of a later stage with four own pull requests open, only the finishing of the existing ones', () => {
    const data = snapshot({
      issues: [ready(91, '10', ['domain:ui'])],
      pulls: [1, 2, 3, 4].map((number) => pull(number, { draft: true })),
    });
    expect(buildQueue(data).pulls.owned).toBe(4);
    expect(packagesOf(data).map((item) => item.name)).toEqual([
      'pr-1',
      'pr-2',
      'pr-3',
    ]);
    expect(packagesOf(data).every((item) => item.kind === 'pull')).toBe(true);
  });

  it('proposes one new package with three open, and counts neither Renovate nor design studies', () => {
    const data = snapshot({
      issues: [ready(91, '10', ['domain:ui']), ready(92, '11', ['domain:ui'])],
      pulls: [
        pull(1, { ciGate: 'success' }),
        pull(2, { ciGate: 'success' }),
        pull(3, { ciGate: 'success' }),
        pull(4, { title: 'docs: design study of the map', draft: true }),
        pull(5, {
          author: 'renovate[bot]',
          branch: 'renovate/pkg',
          ciGate: 'success',
        }),
      ],
    });
    expect(buildQueue(data).pulls.owned).toBe(3);
    expect(packagesOf(data).map((item) => item.name)).toEqual([
      'issue-91-92',
      'renovate-updates',
    ]);
    const full = snapshot({ ...data, pulls: [...data.pulls, pull(6)] });
    expect(packagesOf(full).map((item) => item.name)).toEqual([
      'renovate-updates',
    ]);
  });

  it('leaves an issue that an open pull request names to that pull request', () => {
    const data = snapshot({
      issues: [ready(21, '10', ['domain:ui'])],
      pulls: [
        pull(8, { closes: [21], draft: true, branch: 'claude/work-on-it' }),
      ],
    });
    expect(issuesOf(data)).toEqual([[21]]);
    expect(packagesOf(data)[0]!.kind).toBe('pull');
  });

  it('is idle when every own pull request only waits and no new package fits', () => {
    const data = snapshot({
      issues: [ready(1, '10', ['domain:ui'])],
      pulls: [1, 2, 3, 4].map((number) => pull(number, { ciGate: 'success' })),
    });
    const queue = buildQueue(data);
    expect(queue.packages).toEqual([]);
    expect(queue.phase).toBe('idle');
  });
});

describe('Renovate as packages', () => {
  const renovate = (
    number: number,
    from: string,
    target: string,
    extra: Partial<Pull> = {},
  ): Pull =>
    pull(number, {
      author: 'renovate[bot]',
      branch: `renovate/pkg-${number}`,
      title: `Update dependency pkg${number}`,
      update: { from, to: target },
      ...extra,
    });

  const data = snapshot({
    issues: [
      ready(61, '10', ['domain:ui']),
      issue(62, ['prio:niedrig', 'ready'], {
        geklaert: '2026-11-01T00:00:00Z',
      }),
    ],
    pulls: [
      renovate(1, '1.0.0', '1.0.1'),
      renovate(2, '2.0.0', '2.1.0'),
      renovate(3, '1.0.0', '1.0.1', { ciGate: 'failure', security: true }),
      renovate(15, '6.0.3', '7.0.2', {
        title: 'Update dependency typescript to v7',
      }),
    ],
  });

  it('puts a red security update on stage 1 and the ordinary updates in one package on the last stage', () => {
    const found = packagesOf(data);
    expect(
      found.map((item) => [item.name, item.kind, item.stage, item.pulls]),
    ).toEqual([
      ['pr-3', 'pull', 1, []],
      ['issue-61', 'new', 3, []],
      ['issue-62', 'new', 4, []],
    ]);
    const alone = packagesOf(snapshot({ ...data, issues: [] }));
    expect(
      alone.map((item) => [item.name, item.kind, item.stage, item.pulls]),
    ).toEqual([
      ['pr-3', 'pull', 1, []],
      ['renovate-updates', 'renovate', 4, [1, 2]],
    ]);
    expect(alone[0]!.reason).toBe('red security update');
    expect(alone[1]!.pack).toBe('.loop/context/renovate-updates.md');
  });

  it('skips TypeScript 7 (#15) while #686 defers it: a major update waits for the owner', () => {
    const deferred = snapshot({
      issues: [issue(686, [], { title: 'TypeScript 7 (#15): defer' })],
      pulls: [renovate(15, '6.0.3', '7.0.2')],
    });
    expect(packagesOf(deferred)).toEqual([]);
    expect(buildQueue(deferred).renovate[0]).toMatchObject({
      number: 15,
      kind: 'major',
      action: 'owner',
    });
  });

  it('adds no Renovate package when no update may be brought on', () => {
    const waiting = snapshot({
      pulls: [renovate(1, '1.0.0', '1.0.1', { ciGate: 'pending' })],
    });
    expect(packagesOf(waiting)).toEqual([]);
  });
});

describe('bundling by domain label only', () => {
  it('bundles the issues of the first entry that share a domain label and stage, at most four', () => {
    const data = snapshot({
      issues: [
        ready(201, '10', ['domain:delivery']),
        ready(202, '11', ['domain:delivery', 'domain:security']),
        ready(203, '12', ['domain:security']),
        ready(204, '13', ['domain:ui']),
        issue(205, ['prio:niedrig', 'ready', 'domain:delivery'], {
          geklaert: '2026-11-01T00:00:00Z',
        }),
      ],
    });
    const found = packagesOf(data);
    expect(found.map((item) => item.issues)).toEqual([
      [201, 202],
      [203],
      [204],
    ]);
    expect(found[0]!.note).toBe('bundled by domain:delivery');
  });

  it('puts at most BUNDLE_LIMIT issues into a package', () => {
    const crowded = snapshot({
      issues: [1, 2, 3, 4, 5, 6, 7].map((offset) =>
        ready(240 + offset, String(10 + offset), ['domain:ui']),
      ),
    });
    expect(BUNDLE_LIMIT).toBe(4);
    expect(issuesOf(crowded)).toEqual([
      [241, 242, 243, 244],
      [245, 246, 247],
    ]);
  });

  it('looks at the same stage only', () => {
    const data = snapshot({
      issues: [
        issue(211, ['prio:hoch', 'ready', 'domain:ui'], {
          geklaert: '2026-11-20T00:00:00Z',
        }),
        ready(213, '10', ['domain:ui']),
      ],
    });
    expect(issuesOf(data)).toEqual([[211], [213]]);
  });

  it('bundles a migration like any other issue (the migration rules of #606 are dropped)', () => {
    const data = snapshot({
      issues: [
        ready(221, '10', ['domain:architecture'], {
          title: 'Schema: a new migration',
        }),
        ready(222, '11', ['domain:architecture', 'migration']),
        ready(223, '12', ['domain:gameplay']),
      ],
    });
    expect(issuesOf(data)).toEqual([[221, 222], [223]]);
  });

  it('bundles an issue without a domain label with nothing', () => {
    const data = snapshot({
      issues: [ready(231, '10'), ready(232, '11', ['domain:ui'])],
    });
    expect(issuesOf(data)).toEqual([[231], [232]]);
    expect(packagesOf(data)[0]!.note).toBe('one issue: it has no domain label');
  });
});

describe('sub-issues: parent, children, priority', () => {
  /** A parent with three children: 101 merged (closed), 102 and 103 open. */
  const family = (extra: Partial<ReturnType<typeof issue>> = {}) =>
    ready(100, '15', ['domain:ui'], {
      title: 'Parent',
      children: [
        { number: 101, closed: true },
        { number: 102, closed: false },
        { number: 103, closed: false },
      ],
      ...extra,
    });

  const children = [
    ready(102, '16', ['domain:ui'], { parent: 100 }),
    ready(103, '17', ['domain:ui'], { parent: 100 }),
  ];

  it('shows the remaining children first and the parent last', () => {
    // 200 is older and of the same stage: without the started parent it comes first.
    const other = ready(200, '01', ['domain:gameplay']);
    const open = snapshot({ issues: [other, family(), ...children] });
    const queue = buildQueue(open);
    expect(queue.buildable.map((entry) => entry.number)).toEqual([
      102, 103, 200,
    ]);
    expect(queue.blocked).toEqual([
      { number: 100, title: 'Parent', reasons: ['children open: #102, #103'] },
    ]);
    expect(issuesOf(open)).toEqual([[102, 103], [200]]);
    // The children are merged: the parent is buildable and the closing package, alone.
    const done = family({
      children: [101, 102, 103].map((number) => ({ number, closed: true })),
    });
    const last = snapshot({
      issues: [other, done, ready(104, '18', ['domain:ui'])],
    });
    expect(issuesOf(last)).toEqual([[200], [100], [104]]);
    expect(packagesOf(last)[1]!.note).toBe(
      'closing package of its parent: acceptance, cleanup, OKF',
    );
  });

  it('puts the remaining children before the issues of a new parent when a child is in progress', () => {
    const data = snapshot({
      issues: [
        ready(300, '01', ['domain:gameplay'], {
          children: [
            { number: 301, closed: false },
            { number: 302, closed: false },
          ],
        }),
        ready(301, '02', ['domain:gameplay'], { parent: 300 }),
        ready(302, '03', ['domain:gameplay'], { parent: 300 }),
        ready(400, '04', ['domain:social'], {
          children: [
            { number: 401, closed: false },
            { number: 402, closed: false },
          ],
        }),
        ready(401, '05', ['domain:social'], { parent: 400 }),
        ready(402, '06', ['domain:social', 'in progress'], { parent: 400 }),
      ],
    });
    expect(buildQueue(data).buildable.map((entry) => entry.number)).toEqual([
      401, 301, 302,
    ]);
  });

  it('keeps blocks-ci and security first, whatever was started', () => {
    const data = snapshot({
      issues: [
        family(),
        ...children,
        issue(900, ['bug', 'domain:security'], {
          createdAt: '2026-12-02T00:00:00Z',
        }),
        issue(901, ['blocks-ci'], { createdAt: '2026-12-03T00:00:00Z' }),
      ],
    });
    expect(buildQueue(data).buildable.map((entry) => entry.number)).toEqual([
      901, 900, 102, 103,
    ]);
  });

  it('bundles the children of the same parent before other issues of the domain', () => {
    const data = snapshot({
      issues: [
        ready(500, '01', ['domain:ui']),
        ready(501, '02', ['domain:ui'], { parent: 520 }),
        ready(502, '03', ['domain:ui']),
        ready(503, '04', ['domain:ui'], { parent: 520 }),
        ready(504, '05', ['domain:ui'], { parent: 520 }),
        ready(505, '06', ['domain:ui'], { parent: 520 }),
        ready(520, '20', ['domain:ui'], {
          children: [501, 503, 504, 505].map((number) => ({
            number,
            closed: false,
          })),
        }),
      ],
    });
    // The first entry is 500 (no parent): its partners are the oldest of the domain.
    expect(issuesOf(data)[0]).toEqual([500, 501, 502, 503]);
    const started = snapshot({
      issues: data.issues.map((item) =>
        item.number === 520
          ? {
              ...item,
              children: [{ number: 499, closed: true }, ...item.children],
            }
          : item,
      ),
    });
    // 520 has a merged child: its children come first and take each other in.
    expect(issuesOf(started)[0]).toEqual([501, 503, 504, 505]);
    expect(packagesOf(started)[0]!.note).toBe(
      'bundled by domain:ui; children of #520 first',
    );
  });

  it('lets a child inherit the priority of its parent, unless it has its own', () => {
    const data = snapshot({
      issues: [
        issue(600, ['prio:hoch'], {
          children: [
            { number: 601, closed: false },
            { number: 602, closed: false },
          ],
        }),
        ready(601, '10', [], { parent: 600 }),
        ready(602, '11', ['prio:niedrig'], { parent: 600 }),
        ready(603, '12'),
      ],
    });
    expect(
      buildQueue(data).buildable.map((entry) => [entry.number, entry.stage]),
    ).toEqual([
      [601, 2],
      [603, 3],
      [602, 4],
    ]);
  });
});

describe('the terse list for the loop', () => {
  it('holds the packages and the pull request queue, and no full list', () => {
    const data = snapshot({
      issues: [ready(71, '10', ['domain:ui'])],
      pulls: [pull(9, { ciGate: 'failure' })],
    });
    const terse = terseOf(buildQueue(data));
    expect(Object.keys(terse).sort()).toEqual(
      [
        'builders',
        'idle',
        'packages',
        'phase',
        'pulls',
        'questions',
        'release',
        'releasePull',
        'stale',
        'toClarify',
      ].sort(),
    );
    expect(terse.packages.map((item) => item.name)).toEqual([
      'pr-9',
      'issue-71',
    ]);
    expect(terse.pulls.lines.map((line) => line.number)).toEqual([9]);
    expect(terse.idle).toEqual([]);
    expect(JSON.stringify(terse)).not.toContain('contexts');
  });

  it('names the topics of idle work only while the phase is idle', () => {
    const idle = snapshot({ issues: [ready(1, '10', ['frage-owner'])] });
    expect(terseOf(buildQueue(idle)).idle.length).toBeGreaterThan(5);
  });
});

describe('stage 1 comes first, also at the limit of own pull requests (#710)', () => {
  const four = [1, 2, 3, 4].map((number) =>
    pull(number, { draft: true, createdAt: `2026-12-0${number}T00:00:00Z` }),
  );
  const names = (data: ReturnType<typeof snapshot>): string[] =>
    packagesOf(data).map((item) => item.name);

  it('proposes a blocks-ci package before the own pull requests with four open, and no package of a later stage after it', () => {
    const data = snapshot({
      issues: [issue(90, ['blocks-ci']), ready(91, '10', ['domain:ui'])],
      pulls: four,
    });
    expect(names(data)).toEqual(['issue-90', 'pr-1', 'pr-2']);
    expect(packagesOf(data)[0]).toMatchObject({
      kind: 'new',
      stage: 1,
      reason: 'blocks-ci',
    });
  });

  it('does the same for a security bug and for a red nightly run', () => {
    const security = snapshot({
      issues: [issue(92, ['bug', 'domain:security'])],
      pulls: four,
    });
    expect(names(security)).toEqual(['issue-92', 'pr-1', 'pr-2']);
    const nightly = snapshot({
      nightly: [
        { workflow: 'ci.yml', conclusion: 'failure', url: 'https://x/1' },
      ],
      pulls: four,
    });
    expect(names(nightly)).toEqual(['nightly-ci-yml', 'pr-1', 'pr-2']);
  });

  it('puts a stage-1 package before the own pull requests also below the limit, and keeps the limit of three packages', () => {
    const data = snapshot({
      issues: [issue(90, ['blocks-ci']), ready(91, '10', ['domain:ui'])],
      pulls: [pull(1, { draft: true }), pull(2, { draft: true })],
    });
    expect(names(data)).toEqual(['issue-90', 'pr-1', 'pr-2']);
    expect(PACKAGE_LIMIT).toBe(3);
  });

  it('proposes a package of a later stage with three open, after the stage-1 package and the pull requests that need work', () => {
    const data = snapshot({
      issues: [issue(90, ['blocks-ci']), ready(91, '10', ['domain:ui'])],
      pulls: [pull(1, { draft: true })],
    });
    expect(names(data)).toEqual(['issue-90', 'pr-1', 'issue-91']);
  });

  it('goes over the limit by one package, not two: with four open one blocks-ci package is proposed, not a second', () => {
    const data = snapshot({
      issues: [issue(90, ['blocks-ci']), issue(91, ['blocks-ci'])],
      pulls: four,
    });
    expect(names(data)).toEqual(['issue-90', 'pr-1', 'pr-2']);
  });

  it('fills the room with stage 1 and adds one over the limit: with three open, two of three blocks-ci issues', () => {
    const data = snapshot({
      issues: [
        issue(90, ['blocks-ci']),
        issue(91, ['blocks-ci']),
        issue(92, ['blocks-ci']),
      ],
      pulls: [1, 2, 3].map((number) => pull(number, { ciGate: 'pending' })),
    });
    expect(names(data)).toEqual(['issue-90', 'issue-91']);
  });

  it('proposes no package of stage 1 once the limit is exceeded already', () => {
    const data = snapshot({
      issues: [issue(90, ['blocks-ci'])],
      pulls: [1, 2, 3, 4, 5].map((number) =>
        pull(number, { ciGate: 'pending' }),
      ),
    });
    expect(names(data)).toEqual([]);
  });

  it('counts a package of stage 1 in the room: with three open it is the last new one', () => {
    const data = snapshot({
      issues: [
        issue(90, ['blocks-ci']),
        ready(91, '10', ['domain:ui']),
        ready(92, '11', ['domain:social']),
      ],
      pulls: [1, 2, 3].map((number) => pull(number, { ciGate: 'pending' })),
    });
    expect(names(data)).toEqual(['issue-90']);
  });
});
