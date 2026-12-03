// The order of the work of the release loop as a script (#697; owner,
// 2026-12-03): the core is a pure function from the data of GitHub to the
// list, so every stage, the tie-break, the reasons for „not buildable“, the
// bundles and the other sections are tested with fixtures. Rules that were
// prose in .claude/loop.md are named here by the test that covers them.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildQueue,
  renderMarkdown,
  updateKind,
} from '../../scripts/loop-queue.ts';
import { issue, MOMENT, pull, ready, snapshot } from './loop-fixtures.ts';
import {
  fetchSnapshot,
  repoOf,
  type RestApi,
} from '../../scripts/loop-github.ts';
import {
  IDLE_TOPICS,
  OWN_PULL_LIMIT,
  type Pull,
  type Snapshot,
} from '../../scripts/loop-model.ts';

const order = (data: Snapshot): number[] =>
  buildQueue(data).buildable.map((entry) => entry.number as number);

describe('the stages of the order', () => {
  const issues = [
    ready(30, '20', ['domain:ui']),
    issue(31, ['prio:niedrig', 'ready'], { geklaert: '2026-11-01T00:00:00Z' }),
    issue(32, ['prio:hoch', 'ready'], { geklaert: '2026-11-25T00:00:00Z' }),
    issue(33, ['bug', 'domain:security'], {
      createdAt: '2026-12-02T00:00:00Z',
    }),
    issue(34, ['blocks-ci'], { createdAt: '2026-12-03T00:00:00Z' }),
    ready(35, '10'),
  ];

  it('puts blocks-ci first, then security bugs, prio:hoch, ready by the date of „Geklärt“, prio:niedrig last', () => {
    expect(order(snapshot({ issues }))).toEqual([34, 33, 32, 35, 30, 31]);
  });

  it('gives each entry its stage and the reason for it', () => {
    const entries = buildQueue(snapshot({ issues })).buildable;
    expect(
      entries.map((entry) => [entry.number, entry.stage, entry.reason]),
    ).toEqual([
      [34, 1, 'blocks-ci'],
      [33, 1, 'security bug'],
      [32, 2, 'prio:hoch'],
      [35, 3, 'ready, Geklärt'],
      [30, 3, 'ready, Geklärt'],
      [31, 4, 'prio:niedrig'],
    ]);
  });

  it('is the same for any order of the input', () => {
    const forward = order(snapshot({ issues }));
    expect(order(snapshot({ issues: [...issues].reverse() }))).toEqual(forward);
    expect(
      order(
        snapshot({
          issues: [
            issues[3]!,
            issues[0]!,
            issues[5]!,
            issues[1]!,
            issues[4]!,
            issues[2]!,
          ],
        }),
      ),
    ).toEqual(forward);
  });

  it('breaks a tie of the date by the issue number, the lowest first', () => {
    const same = [ready(52, '20'), ready(51, '20'), ready(53, '20')];
    expect(order(snapshot({ issues: same }))).toEqual([51, 52, 53]);
    const hoch = [
      issue(62, ['prio:hoch', 'ready'], { geklaert: '2026-11-20T10:00:00Z' }),
      issue(61, ['prio:hoch', 'ready'], { geklaert: '2026-11-20T10:00:00Z' }),
    ];
    expect(order(snapshot({ issues: hoch }))).toEqual([61, 62]);
  });

  it('puts prio:hoch ahead of an older ready issue and of the Renovate updates (#480 of 2026-12-03)', () => {
    const data = snapshot({
      issues: [
        ready(481, '27', ['domain:architecture']),
        issue(480, ['prio:hoch', 'ready', 'domain:delivery'], {
          geklaert: '2026-11-28T10:00:00Z',
        }),
      ],
      pulls: [
        pull(693, {
          author: 'renovate[bot]',
          branch: 'renovate/nodemailer-10.x',
          update: { from: '10.6.1', to: '10.6.2' },
        }),
      ],
    });
    const queue = buildQueue(data);
    expect(queue.next?.number).toBe(480);
    expect(queue.buildable.map((entry) => entry.number)).toEqual([
      480, 481, 693,
    ]);
    expect(queue.buildable.at(-1)).toMatchObject({
      kind: 'renovate',
      stage: 4,
    });
  });

  it('keeps an issue without any stage label out of the order', () => {
    const data = snapshot({
      issues: [
        issue(70, []),
        issue(71, ['idea']),
        issue(72, ['in discussion']),
      ],
    });
    expect(order(data)).toEqual([]);
    expect(buildQueue(data).blocked).toEqual([]);
  });

  it('takes a red nightly run as an entry of the first stage when no blocks-ci issue names it', () => {
    const nightly = [
      {
        workflow: 'mutation.yml',
        conclusion: 'failure' as const,
        url: 'https://x/run/1',
      },
      {
        workflow: 'ci.yml',
        conclusion: 'success' as const,
        url: 'https://x/run/2',
      },
    ];
    const queue = buildQueue(snapshot({ issues: [ready(90, '20')], nightly }));
    expect(queue.buildable[0]).toMatchObject({
      kind: 'nightly',
      stage: 1,
      number: null,
      reason: 'nightly failure',
    });
    expect(queue.buildable[0]!.title).toContain('mutation.yml');
    // An open blocks-ci issue already stands for it.
    const named = buildQueue(
      snapshot({
        issues: [issue(91, ['blocks-ci']), ready(90, '20')],
        nightly,
      }),
    );
    expect(named.buildable.map((entry) => entry.number)).toEqual([91, 90]);
  });

  it('takes a red security pull request of Renovate as an entry of the first stage', () => {
    const security = pull(700, {
      author: 'renovate[bot]',
      branch: 'renovate/x',
      title: 'Update dependency x to v1.2.4 [SECURITY]',
      security: true,
      ciGate: 'failure',
      update: { from: '1.2.3', to: '1.2.4' },
    });
    const queue = buildQueue(
      snapshot({ issues: [ready(90, '20')], pulls: [security] }),
    );
    expect(queue.buildable[0]).toMatchObject({
      kind: 'security-pull',
      number: 700,
      stage: 1,
    });
    const green = buildQueue(
      snapshot({ pulls: [{ ...security, ciGate: 'success' }] }),
    );
    expect(green.buildable).toEqual([]);
  });
});

describe('what is not buildable, with the reason', () => {
  const reasons = (data: Snapshot) =>
    Object.fromEntries(
      buildQueue(data).blocked.map((item) => [item.number, item.reasons]),
    );

  it('names frage-owner, an open blocker, a missing „Geklärt“ and an open pull request', () => {
    const data = snapshot({
      issues: [
        ready(101, '20', ['frage-owner']),
        ready(102, '20', [], { blockedBy: [99, 98] }),
        issue(103, ['ready']),
        ready(104, '20'),
        ready(105, '20'),
      ],
      pulls: [
        pull(500, { closes: [104] }),
        pull(501, { closes: [], branch: 'claude/thing-105' }),
      ],
    });
    expect(reasons(data)).toEqual({
      101: ['frage-owner'],
      102: ['blocked by #98', 'blocked by #99'],
      103: ['no Geklärt'],
      104: ['pull request #500'],
      105: ['pull request #501'],
    });
    expect(order(data)).toEqual([]);
  });

  it('names an issue of a status label as already taken', () => {
    const data = snapshot({
      issues: [
        issue(110, ['prio:hoch', 'in progress'], {
          geklaert: '2026-11-20T00:00:00Z',
        }),
        issue(111, ['prio:hoch', 'in review'], {
          geklaert: '2026-11-20T00:00:00Z',
        }),
      ],
    });
    expect(reasons(data)).toEqual({ 110: ['in progress'], 111: ['in review'] });
  });

  it('lists every reason of an issue, in a fixed order', () => {
    const data = snapshot({
      issues: [issue(120, ['ready', 'frage-owner'], { blockedBy: [7] })],
      pulls: [pull(9, { closes: [120] })],
    });
    expect(reasons(data)[120]).toEqual([
      'frage-owner',
      'blocked by #7',
      'no Geklärt',
      'pull request #9',
    ]);
  });

  it('lets a blocks-ci issue and a security bug start without „Geklärt“ [V], but not past the other reasons', () => {
    const data = snapshot({
      issues: [
        issue(130, ['blocks-ci']),
        issue(131, ['bug', 'domain:security']),
        issue(132, ['blocks-ci', 'frage-owner']),
      ],
    });
    expect(order(data)).toEqual([130, 131]);
    expect(reasons(data)).toEqual({ 132: ['frage-owner'] });
  });

  it('counts a pull request that names the issue by its branch, title or body, drafts too', () => {
    const data = snapshot({
      issues: [ready(140, '20'), ready(141, '20'), ready(142, '20')],
      pulls: [
        pull(600, { draft: true, closes: [140] }),
        pull(601, { branch: 'claude/image-smoke-141' }),
        pull(602, { title: 'Something (#142)' }),
      ],
    });
    expect(reasons(data)).toEqual({
      140: ['pull request #600'],
      141: ['pull request #601'],
      142: ['pull request #602'],
    });
  });
});

describe('the state of the releases', () => {
  const release = (
    version: string | null,
    tags: string[],
    retroFiles: string[] = [],
  ) => ({ version, tags, retroFiles });
  const retro = (version: string) =>
    `2026-12-01-retro-${version.replaceAll('.', '-')}.md`;

  it('waits for the tag when VERSION on main has none yet, before anything else', () => {
    const data = snapshot({
      issues: [issue(1, ['blocks-ci'])],
      release: release('26.12.1', ['26.11.32']),
    });
    const queue = buildQueue(data);
    expect(queue.phase).toBe('tag');
    expect(queue.next).toBeNull();
    expect(renderMarkdown(queue)).toContain(
      'Next: wait for the tag of 26.12.1',
    );
    const tagged = buildQueue(
      snapshot({
        issues: [issue(1, ['blocks-ci'])],
        release: release(
          '26.12.1',
          ['26.11.32', '26.12.1'],
          [retro('26.12.1'), retro('26.11.32')],
        ),
      }),
    );
    expect(tagged.phase).toBe('build');
  });

  it('writes the missing retrospectives first, oldest first, from 26.11.25 on', () => {
    const data = snapshot({
      issues: [issue(1, ['blocks-ci']), ready(2, '20')],
      release: release(
        '26.11.32',
        ['26.11.24', '26.11.25', '26.11.28', '26.11.32'],
        [retro('26.11.28'), 'unrelated-retro-26-11-24.md'],
      ),
      nightly: [
        { workflow: 'ci.yml', conclusion: 'failure', url: 'https://x/1' },
      ],
    });
    const queue = buildQueue(data);
    expect(
      queue.buildable
        .slice(0, 2)
        .map((entry) => [entry.kind, entry.stage, entry.title]),
    ).toEqual([
      [
        'retro',
        0,
        'Write the retrospective of 26.11.25 (okf/log/<date>-retro-26-11-25.md)',
      ],
      [
        'retro',
        0,
        'Write the retrospective of 26.11.32 (okf/log/<date>-retro-26-11-32.md)',
      ],
    ]);
    expect(queue.next?.kind).toBe('retro');
    // The other work follows.
    expect(queue.buildable.slice(2).map((entry) => entry.number)).toEqual([
      1, 2,
    ]);
  });

  it('counts a retrospective in an open pull request as written', () => {
    const data = snapshot({
      release: release('26.11.32', ['26.11.32']),
      pulls: [
        pull(40, {
          branch: 'claude/retro-26-11-32',
          title: 'Retrospective of 26.11.32',
        }),
      ],
    });
    expect(buildQueue(data).buildable).toEqual([]);
    const other = snapshot({
      release: release('26.11.32', ['26.11.32']),
      pulls: [
        pull(41, {
          branch: 'claude/other',
          title: 'Something about 26.11.32',
        }),
      ],
    });
    expect(buildQueue(other).buildable.map((entry) => entry.kind)).toEqual([
      'retro',
    ]);
  });

  it('knows nothing of a release before the data is there', () => {
    expect(buildQueue(snapshot()).buildable).toEqual([]);
  });
});

describe('the issues to clarify and the phase', () => {
  it('orders ready issues without „Geklärt“ with infrastructure first, then the lowest number', () => {
    const data = snapshot({
      issues: [
        issue(301, ['ready', 'domain:ui']),
        issue(302, ['ready', 'domain:security']),
        issue(303, ['ready', 'domain:delivery']),
        issue(300, ['ready', 'domain:gameplay']),
        ready(304, '10'),
      ],
    });
    expect(buildQueue(data).toClarify).toEqual([302, 303, 300, 301]);
  });

  it('is „build“ with a buildable entry, „idle“ when issues wait and nothing may be built, „release“ when no issue is ready or taken', () => {
    expect(buildQueue(snapshot({ issues: [ready(1, '10')] })).phase).toBe(
      'build',
    );
    expect(
      buildQueue(snapshot({ issues: [ready(2, '10', ['frage-owner'])] })).phase,
    ).toBe('idle');
    expect(
      buildQueue(snapshot({ issues: [issue(3, ['in progress'])] })).phase,
    ).toBe('idle');
    expect(buildQueue(snapshot({ issues: [issue(4, ['idea'])] })).phase).toBe(
      'release',
    );
    expect(buildQueue(snapshot()).phase).toBe('release');
  });

  it('tells in the release phase whether a release pull request is open', () => {
    expect(buildQueue(snapshot()).releasePull).toBe(false);
    expect(buildQueue(snapshot({ releasePull: true })).releasePull).toBe(true);
  });
});

describe('the pull request queue', () => {
  it('counts the own pull requests against the limit and names the next one to merge', () => {
    const data = snapshot({
      pulls: [
        pull(10, { draft: true }),
        pull(11, { ciGate: 'pending' }),
        pull(12, { ciGate: 'success' }),
        pull(13, { ciGate: 'success', state: 'dirty' }),
        pull(14, { ciGate: 'success' }),
        pull(15, { author: 'renovate[bot]', branch: 'renovate/x' }),
        pull(16, { branch: 'claude/renovate-vite', draft: true }),
      ],
    });
    const { pulls } = buildQueue(data);
    expect(pulls.owned).toBe(6);
    expect(pulls.room).toBe(false);
    expect(pulls.next).toBe(12);
    expect(pulls.lines.map((line) => [line.number, line.status])).toEqual([
      [10, 'draft'],
      [11, 'ci pending'],
      [12, 'ready to merge'],
      [13, 'conflict'],
      [14, 'ready to merge'],
      [16, 'draft'],
    ]);
  });

  it('has room under the limit of four own pull requests', () => {
    expect(OWN_PULL_LIMIT).toBe(4);
    const three = snapshot({ pulls: [pull(1), pull(2), pull(3)] });
    expect(buildQueue(three).pulls.room).toBe(true);
    const four = snapshot({ pulls: [pull(1), pull(2), pull(3), pull(4)] });
    expect(buildQueue(four).pulls.room).toBe(false);
    expect(buildQueue(snapshot()).pulls.next).toBeNull();
  });

  it('does not count a design study toward the limit (owner, 2026-11-16)', () => {
    const data = snapshot({
      pulls: [
        pull(20, {
          title: 'docs: design study for the Börse (#382)',
          draft: true,
        }),
        pull(21, { title: 'Design studies for the idea issues #154 to #160' }),
        pull(22),
      ],
    });
    const { pulls } = buildQueue(data);
    expect(pulls.owned).toBe(1);
    expect(pulls.lines.map((line) => [line.number, line.status])).toEqual([
      [20, 'design study'],
      [21, 'design study'],
      [22, 'ready to merge'],
    ]);
  });

  it('counts the issues in progress against the two builders', () => {
    const none = buildQueue(snapshot()).builders;
    expect(none).toEqual({ active: 0, limit: 2, free: 2 });
    const single = buildQueue(
      snapshot({ issues: [issue(1, ['in progress'])] }),
    ).builders;
    expect(single).toEqual({ active: 1, limit: 2, free: 1 });
    const many = buildQueue(
      snapshot({
        issues: [
          issue(1, ['in progress']),
          issue(2, ['in progress']),
          issue(3, ['in progress']),
        ],
      }),
    ).builders;
    expect(many).toEqual({ active: 3, limit: 2, free: 0 });
  });

  it('names a red CI and a head behind main', () => {
    const data = snapshot({
      pulls: [pull(1, { ciGate: 'failure' }), pull(2, { state: 'behind' })],
    });
    expect(buildQueue(data).pulls.lines.map((line) => line.status)).toEqual([
      'ci red',
      'behind main',
    ]);
  });
});

describe('the Renovate pull requests', () => {
  const renovate = (
    number: number,
    from: string,
    target: string,
    extra: Partial<Pull> = {},
  ): Pull =>
    pull(number, {
      author: 'renovate[bot]',
      branch: `renovate/pkg-${number}`,
      createdAt: `2026-12-0${number % 9}T00:00:00Z`,
      update: { from, to: target },
      ...extra,
    });

  it('tells patch, minor, major and digest updates apart', () => {
    expect(updateKind('10.15.0', '10.16.0')).toBe('minor');
    expect(updateKind('^10.1.8', '^10.1.9')).toBe('patch');
    expect(updateKind('^6.0.3', '^7.0.0')).toBe('major');
    expect(updateKind('v1.2.3', 'v1.2.4')).toBe('patch');
    expect(updateKind('sha256:abc', 'sha256:def')).toBe('digest');
    expect(updateKind('3.23', '3.24')).toBe('minor');
  });

  it('takes patch and minor updates from 1.0 on, the oldest first, and leaves major and 0.x minor to the owner', () => {
    const data = snapshot({
      pulls: [
        renovate(8, '1.0.0', '1.0.1'),
        renovate(7, '2.0.0', '3.0.0'),
        renovate(6, '0.4.0', '0.5.0'),
        renovate(5, '0.4.0', '0.4.1'),
        renovate(4, '3.1.0', '3.2.0'),
      ],
    });
    expect(
      buildQueue(data).renovate.map((line) => [
        line.number,
        line.kind,
        line.action,
      ]),
    ).toEqual([
      [4, 'minor', 'merge'],
      [5, 'patch', 'merge'],
      [8, 'patch', 'merge'],
      [6, 'minor', 'owner'],
      [7, 'major', 'owner'],
    ]);
  });

  it('asks for a rebase of a head behind main, skips a red one and waits for a running one', () => {
    const data = snapshot({
      pulls: [
        renovate(1, '1.0.0', '1.0.1', { state: 'behind' }),
        renovate(2, '1.0.0', '1.0.1', { ciGate: 'failure' }),
        renovate(3, '1.0.0', '1.0.1', { ciGate: 'pending' }),
      ],
    });
    expect(
      buildQueue(data).renovate.map((line) => [line.number, line.action]),
    ).toEqual([
      [1, 'rebase'],
      [3, 'wait'],
      [2, 'skip: red'],
    ]);
  });

  it('puts only the updates the loop may bring on into the last stage, behind prio:niedrig', () => {
    const data = snapshot({
      issues: [
        issue(900, ['prio:niedrig', 'ready'], {
          geklaert: '2026-11-01T00:00:00Z',
        }),
      ],
      pulls: [
        renovate(1, '1.0.0', '1.0.1'),
        renovate(2, '1.0.0', '2.0.0'),
        renovate(3, '1.0.0', '1.0.1', { ciGate: 'failure' }),
      ],
    });
    expect(buildQueue(data).buildable.map((entry) => entry.number)).toEqual([
      900, 1,
    ]);
  });
});

describe('round 4: follow-up and a stale „in progress“', () => {
  it('puts a follow-up on the last stage without „Geklärt“, behind prio:niedrig by the date', () => {
    const data = snapshot({
      issues: [
        issue(701, ['follow-up'], { createdAt: '2026-11-02T00:00:00Z' }),
        issue(702, ['prio:niedrig', 'ready'], {
          geklaert: '2026-11-20T00:00:00Z',
        }),
        ready(703, '22'),
      ],
    });
    const entries = buildQueue(data).buildable;
    expect(
      entries.map((entry) => [entry.number, entry.stage, entry.reason]),
    ).toEqual([
      [703, 3, 'ready, Geklärt'],
      [701, 4, 'follow-up'],
      [702, 4, 'prio:niedrig'],
    ]);
    expect(buildQueue(data).blocked).toEqual([]);
  });

  it('lets prio:hoch win over a follow-up, and does not ask to clarify a follow-up', () => {
    const data = snapshot({
      issues: [
        issue(711, ['follow-up', 'prio:hoch'], {
          geklaert: '2026-11-20T00:00:00Z',
        }),
        issue(712, ['follow-up', 'ready']),
      ],
    });
    const queue = buildQueue(data);
    expect(queue.buildable.map((entry) => [entry.number, entry.stage])).toEqual(
      [
        [711, 2],
        [712, 4],
      ],
    );
    expect(queue.toClarify).toEqual([]);
  });

  const working = (number: number, since: string | null, extra = {}) =>
    issue(number, ['in progress'], { progressSince: since, ...extra });

  it('lists an in progress label of three days or more without a branch or a pull request as stale, and does not count it as a builder', () => {
    const data = snapshot({
      issues: [
        working(721, '2026-11-30T12:00:00Z'),
        working(722, '2026-12-01T12:00:00Z'),
        working(723, '2026-11-20T12:00:00Z'),
        working(724, '2026-11-20T12:00:00Z'),
        working(725, '2026-11-20T12:00:00Z'),
        working(726, null),
      ],
      pulls: [pull(9, { closes: [723] })],
      branches: ['claude/something-724'],
    });
    const queue = buildQueue(data);
    expect(queue.stale.progress).toEqual([
      { number: 721, days: 3 },
      { number: 725, days: 13 },
    ]);
    expect(queue.builders).toEqual({ active: 4, limit: 2, free: 0 });
  });

  it('names the stale label in the Markdown, and the issue stays not buildable', () => {
    const data = snapshot({
      issues: [
        working(731, '2026-11-01T00:00:00Z', {
          labels: ['in progress', 'ready'],
          geklaert: '2026-11-01T00:00:00Z',
        }),
      ],
    });
    const queue = buildQueue(data);
    expect(renderMarkdown(queue)).toContain(
      '- #731: `in progress` for 32 days, no branch and no pull request',
    );
    expect(queue.blocked.map((item) => item.reasons)).toEqual([
      ['in progress'],
    ]);
  });
});

describe('the open owner questions and the stale items', () => {
  it('lists every frage-owner issue with the start of its last question', () => {
    const data = snapshot({
      issues: [
        issue(401, ['frage-owner'], {
          question: '1. Which option for the lock?',
        }),
        issue(402, ['frage-owner', 'ready']),
        issue(403, ['ready']),
      ],
    });
    expect(buildQueue(data).questions).toEqual([
      {
        number: 401,
        title: 'Issue 401',
        start: '1. Which option for the lock?',
      },
      { number: 402, title: 'Issue 402', start: '' },
    ]);
  });

  it('calls a ready issue stale three days after „Geklärt“ without a pull request, and a pull request of closed issues', () => {
    const data = snapshot({
      issues: [
        ready(501, '30'), // 3 days and 2 hours before MOMENT: stale
        issue(502, ['ready'], { geklaert: '2026-12-01T13:00:00Z' }), // 2 days: not yet
        issue(503, ['ready'], { geklaert: '2026-11-25T00:00:00Z' }), // has a pull request
        issue(504, ['ready', 'frage-owner'], {
          geklaert: '2026-11-25T00:00:00Z',
        }),
      ],
      pulls: [
        pull(60, { closes: [503] }),
        pull(61, { closes: [700, 701] }),
        pull(62, { closes: [700, 502] }),
        pull(63, { closes: [] }),
      ],
      closed: [700, 701],
    });
    const { stale } = buildQueue(data);
    expect(stale.issues).toEqual([{ number: 501, days: 3 }]);
    expect(stale.pulls).toEqual([{ number: 61, closes: [700, 701] }]);
  });
});

describe('the idle work', () => {
  it('names the topics of idle time in a fixed order [V]', () => {
    expect(IDLE_TOPICS.length).toBeGreaterThanOrEqual(10);
    expect(IDLE_TOPICS[0]).toMatch(/review/i);
    expect(new Set(IDLE_TOPICS).size).toBe(IDLE_TOPICS.length);
    expect(buildQueue(snapshot()).idle).toEqual([...IDLE_TOPICS]);
  });
});

describe('the Markdown', () => {
  const data = snapshot({
    issues: [
      issue(480, ['prio:hoch', 'ready', 'domain:delivery'], {
        geklaert: '2026-11-28T10:00:00Z',
      }),
      issue(401, ['frage-owner'], { question: 'Which option?' }),
    ],
    pulls: [pull(12)],
  });

  it('names the next entry and every section', () => {
    const text = renderMarkdown(buildQueue(data));
    expect(text).toContain('Next: package issue-480');
    for (const heading of [
      '## Packages (at most 3)',
      '## Not buildable',
      '## Pull requests',
      '## Renovate',
      '## Open owner questions',
      '## Stale',
      '## Nightly runs',
      '## Idle work',
    ])
      expect(text, heading).toContain(heading);
    expect(text).toContain('#401');
    expect(text).toContain('frage-owner');
  });

  it('says when nothing may be built', () => {
    expect(renderMarkdown(buildQueue(snapshot()))).toContain(
      'Next: nothing to build',
    );
  });
});

describe('the data from GitHub', () => {
  const issueRow = (
    number: number,
    labels: string[],
    extra: Record<string, unknown> = {},
  ) => ({
    number,
    title: `Issue ${number}`,
    state: 'open',
    labels: labels.map((name) => ({ name })),
    created_at: '2026-11-01T00:00:00Z',
    comments: 0,
    body: '',
    user: { login: 'Heiss' },
    ...extra,
  });

  function fake(routes: Record<string, unknown>): {
    github: RestApi;
    calls: string[];
  } {
    const calls: string[] = [];
    const github: RestApi = async (path) => {
      calls.push(path);
      if (!(path in routes)) throw new Error(`unexpected call ${path}`);
      return routes[path];
    };
    return { github, calls };
  }

  const repo = 'heiss/nova-imperium';
  const base = `repos/${repo}`;

  it('reads REST only, finds the first „Geklärt“ comment and the open blockers', async () => {
    const { github, calls } = fake({
      [`${base}/issues?state=open&per_page=100&page=1`]: [
        issueRow(10, ['ready'], { comments: 2 }),
        issueRow(11, ['frage-owner'], {
          body: 'Intro\n\n## Offene Fragen\n\n1. First question?\n2. Second question about the lock?\n\n## Other',
        }),
        issueRow(12, ['idea']),
        issueRow(500, [], { pull_request: {} }),
      ],
      [`${base}/issues?state=open&per_page=100&page=2`]: [],
      [`${base}/issues/10/comments?per_page=100`]: [
        { body: 'Looks good', created_at: '2026-11-20T00:00:00Z' },
        {
          body: 'Geklärt (owner, 2026-11-21): all of it',
          created_at: '2026-11-21T09:00:00Z',
        },
        { body: 'Geklärt again', created_at: '2026-11-22T09:00:00Z' },
      ],
      [`${base}/issues/10/dependencies/blocked_by`]: [
        { number: 7, state: 'open' },
        { number: 8, state: 'closed' },
      ],
      [`${base}/pulls?state=open&per_page=100&page=1`]: [],
      [`${base}/pulls?state=open&per_page=100&page=2`]: [],
      [`${base}/actions/workflows/ci.yml/runs?branch=main&event=schedule&per_page=1`]:
        {
          workflow_runs: [
            {
              conclusion: 'failure',
              html_url: 'https://x/1',
              status: 'completed',
            },
          ],
        },
      [`${base}/actions/workflows/mutation.yml/runs?branch=main&event=schedule&per_page=1`]:
        {
          workflow_runs: [],
        },
      [`${base}/contents/VERSION?ref=main`]: {
        content: Buffer.from('26.11.32\n').toString('base64'),
      },
      [`${base}/tags?per_page=100&page=1`]: [
        { name: '26.11.32' },
        { name: '26.11.31' },
      ],
      [`${base}/tags?per_page=100&page=2`]: [],
      [`${base}/git/matching-refs/heads/claude?per_page=100&page=1`]: [],
      [`${base}/git/matching-refs/heads/claude?per_page=100&page=2`]: [],
      [`${base}/contents/okf/log?ref=main`]: [
        { name: '2026-11-30-retro-26-11-31.md' },
        { name: '2026-11-30-something.md' },
      ],
      [`${base}/actions/workflows/migrations-nightly.yml/runs?branch=main&event=schedule&per_page=1`]:
        {
          workflow_runs: [
            {
              conclusion: 'success',
              html_url: 'https://x/3',
              status: 'completed',
            },
          ],
        },
    });
    const data = await fetchSnapshot(github, repo, MOMENT);
    expect(data.issues.map((item) => item.number)).toEqual([10, 11, 12]);
    expect(data.issues[0]).toMatchObject({
      number: 10,
      geklaert: '2026-11-21T09:00:00Z',
      blockedBy: [7],
    });
    expect(data.issues[1]!.question).toBe('2. Second question about the lock?');
    expect(data.issues[2]).toMatchObject({ geklaert: null, blockedBy: [] });
    expect(data.release).toEqual({
      version: '26.11.32',
      tags: ['26.11.32', '26.11.31'],
      retroFiles: ['2026-11-30-retro-26-11-31.md'],
    });
    expect(data.nightly).toEqual([
      { workflow: 'ci.yml', conclusion: 'failure', url: 'https://x/1' },
      { workflow: 'mutation.yml', conclusion: 'none', url: '' },
      {
        workflow: 'migrations-nightly.yml',
        conclusion: 'success',
        url: 'https://x/3',
      },
    ]);
    for (const call of calls) {
      expect(call).toMatch(/^repos\//);
      expect(call).not.toMatch(/graphql/);
    }
  });

  it('knows the repository from a remote address', () => {
    expect(repoOf('https://github.com/Heiss/nova-imperium.git')).toBe(
      'Heiss/nova-imperium',
    );
    expect(
      repoOf('http://local_proxy@127.0.0.1:44307/git/heiss/nova-imperium'),
    ).toBe('heiss/nova-imperium');
    expect(repoOf('git@github.com:Heiss/nova-imperium.git')).toBe(
      'Heiss/nova-imperium',
    );
  });
});

describe('the loop prompt', () => {
  const prompt = readFileSync('.claude/loop.md', 'utf8');
  const okfText = readFileSync('okf/ops/loop.md', 'utf8');

  it('keeps no rule about the order, which only the script decides', () => {
    // Phrases of the rules that were prose before #697 and are tested above.
    for (const phrase of [
      'infrastructure first',
      'Nightly failures first',
      'Look the bundle up by the domain labels',
      'take the oldest',
      'Topics: a review',
      'a review with the code-review skill of code nobody touched',
      'then the lowest number',
      'when no open issue has the label `ready`',
      'next issue with `ready` and a `Geklärt` comment',
      // The bundling rules of the prose (#697, second round): the script cuts the packages.
      'Not bundled',
      'Take\nthe bundle',
      'bundles it suggests',
      'a migration',
      'at most 4 issues',
      'the entry of the stage that comes first',
    ])
      expect(prompt, phrase).not.toContain(phrase);
  });

  it('names the packages and the context pack', () => {
    expect(prompt).toContain('pnpm loop:queue --json');
    expect(prompt).toContain('.loop/context/<package>.md');
    expect(prompt).toContain('at most three **packages**');
    expect(okfText).toContain('.loop/context/<package>.md');
    expect(okfText).toContain('at most three work\n  packages');
  });

  it('names the script as the only source of the order, and the script is in package.json', () => {
    expect(prompt).toContain('pnpm loop:queue');
    expect(okfText).toContain('pnpm loop:queue');
    const scripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts;
    expect(scripts['loop:queue']).toBe('node scripts/loop-queue.ts');
  });
});
