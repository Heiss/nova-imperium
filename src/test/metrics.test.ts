// The DORA and loop metrics and the merge conflicts of the last pull requests
// (#612): the pure model of scripts/metrics-model.ts.
import { describe, expect, it } from 'vitest';
import {
  conflictReport,
  conflictVerdict,
  doraReport,
  failedReleases,
  namesTag,
  ownCommits,
  restoreTimes,
  slope,
  type MergedPull,
} from '../../scripts/metrics-model.ts';

const pull = (
  number: number,
  conflicts: string[][] = [],
  extra: Partial<MergedPull> = {},
): MergedPull => ({
  number,
  title: `pull ${number}`,
  author: 'a',
  base: 'main',
  createdAt: `2026-12-01T0${number % 10}:00:00Z`,
  mergedAt: new Date(Date.UTC(2026, 11, 1, number)).toISOString(),
  mergeSha: `sha${number}`,
  firstCommitAt: `2026-12-01T0${number % 10}:00:00Z`,
  syncs: conflicts.length,
  conflicts,
  forcePushes: 0,
  ...extra,
});

describe('the merge conflicts', () => {
  it('counts the share, the windows and the files that conflict again and again', () => {
    const pulls = [
      pull(1, [['a.ts']]),
      pull(2, [['a.ts', 'b.ts']]),
      pull(3),
      pull(4),
    ];
    const report = conflictReport(pulls, 2);
    expect(report.withConflict).toBe(2);
    expect(report.share).toBe(0.5);
    expect(report.windows.map((window) => window.share)).toEqual([1, 0]);
    expect(report.hotspots[0]).toEqual({
      file: 'a.ts',
      conflicts: 2,
      pulls: [1, 2],
    });
    expect(report.conflicted.map((entry) => entry.number)).toEqual([2, 1]);
  });

  it('calls a falling share falling, a flat one steady and says too few data for two windows', () => {
    const shares = (flags: boolean[]) =>
      conflictReport(
        flags.map((flag, index) => pull(index + 1, flag ? [['x']] : [])),
        1,
      );
    const sharesOf2 = (flags: boolean[]) =>
      conflictReport(
        flags.map((flag, index) => pull(index + 1, flag ? [['x']] : [])),
        2,
      );
    expect(conflictReport([pull(1), pull(2)], 1).trend).toBe('too few data');
    expect(shares([true, true, false, false, false]).trend).toBe('falling');
    expect(sharesOf2([true, false, true, false, true, false]).trend).toBe(
      'steady',
    );
    expect(shares([false, false, true, true, true]).trend).toBe('rising');
    expect(slope([1, 0.5, 0])).toBeCloseTo(-0.5);
  });

  it('reaches the minimum only when the newest two windows are clean, not by one lucky window', () => {
    const clean = conflictReport(
      [
        pull(1, [['x']]),
        pull(2, [['x']]),
        ...[
          3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
          22,
        ].map((count) => pull(count)),
      ],
      10,
    );
    expect(clean.atMinimum).toBe(true);
    expect(conflictVerdict(clean)).toContain('At the minimum');
    const lucky = conflictReport(
      [
        ...[1, 2, 3, 4, 5].map((count) => pull(count)),
        ...[6, 7, 8, 9, 10].map((count) => pull(count, [['x']])),
        ...[11, 12, 13, 14, 15].map((count) => pull(count)),
      ],
      5,
    );
    expect(lucky.atMinimum).toBe(false);
  });
});

describe('the commits of stacked branches', () => {
  it('counts a commit for the pull request that was merged first', () => {
    const commit = (hash: string) => ({
      hash,
      authoredAt: '2026-12-01T00:00:00Z',
      parents: ['p'],
    });
    const mine = ownCommits([
      {
        number: 2,
        mergedAt: '2026-12-02T00:00:00Z',
        commits: [commit('a'), commit('b')],
      },
      { number: 1, mergedAt: '2026-12-01T00:00:00Z', commits: [commit('a')] },
    ]);
    expect(mine.get(1)?.map((entry) => entry.hash)).toEqual(['a']);
    expect(mine.get(2)?.map((entry) => entry.hash)).toEqual(['b']);
  });
});

describe('the DORA metrics', () => {
  it('names a tag only as a whole version', () => {
    expect(namesTag('broken in 26.11.3', '26.11.3')).toBe(true);
    expect(namesTag('broken in 26.11.30', '26.11.3')).toBe(false);
    expect(namesTag('since 26.11.3.', '26.11.3')).toBe(true);
    expect(namesTag('x126.11.3', '26.11.3')).toBe(false);
  });

  it('counts the hotfixes, the reverts and the bugs that name the release as its failures', () => {
    const releases = [
      { version: '26.11.1', when: '2026-11-01T00:00:00Z' },
      { version: '26.11.2', when: '2026-11-05T00:00:00Z' },
      { version: '26.11.3', when: '2026-11-09T00:00:00Z' },
    ];
    const failed = failedReleases(
      releases,
      [
        {
          kind: 'revert',
          label: 'abc',
          when: '2026-11-02T00:00:00Z',
          text: 'Revert x',
        },
        {
          kind: 'bug',
          label: '9',
          when: '2026-11-06T00:00:00Z',
          text: 'crash in 26.11.2',
        },
        {
          kind: 'bug',
          label: '8',
          when: '2026-11-06T00:00:00Z',
          text: 'crash in 26.11.20',
        },
      ],
      [],
    );
    expect(failed).toEqual([
      { version: '26.11.1', signs: ['revert abc'] },
      { version: '26.11.2', signs: ['bug #9'] },
    ]);
  });

  it('counts a bug issue that names several releases for the first of them only', () => {
    const releases = [
      { version: '26.11.1', when: '2026-11-01T00:00:00Z' },
      { version: '26.11.2', when: '2026-11-05T00:00:00Z' },
    ];
    expect(
      failedReleases(
        releases,
        [
          {
            kind: 'bug',
            label: '9',
            when: '2026-11-06T00:00:00Z',
            text: 'crash in 26.11.1 and 26.11.2',
          },
        ],
        [],
      ),
    ).toEqual([{ version: '26.11.1', signs: ['bug #9'] }]);
  });

  it('measures the time a red main stays red and whether it is red now', () => {
    const ciRun = (runId: number, hour: number, conclusion: string) => ({
      runId,
      createdAt: new Date(Date.UTC(2026, 11, 1, hour)).toISOString(),
      updatedAt: new Date(Date.UTC(2026, 11, 1, hour, 30)).toISOString(),
      conclusion,
    });
    expect(
      restoreTimes([
        ciRun(1, 0, 'success'),
        ciRun(2, 1, 'failure'),
        ciRun(3, 2, 'failure'),
        ciRun(4, 4, 'success'),
      ]),
    ).toEqual({
      hours: [3],
      redNow: false,
    });
    expect(restoreTimes([ciRun(1, 0, 'failure')]).redNow).toBe(true);
    expect(restoreTimes([ciRun(1, 0, 'cancelled')])).toEqual({
      hours: [],
      redNow: false,
    });
  });

  it('computes frequency, lead time and failure rate from the data', () => {
    const release = { version: '26.12.1', when: '2026-12-02T00:00:00Z' };
    const report = doraReport({
      today: '2026-12-08T00:00:00Z',
      weeks: 1,
      pulls: [
        pull(1, [], {
          mergedAt: '2026-12-01T12:00:00Z',
          firstCommitAt: '2026-11-30T12:00:00Z',
        }),
        pull(2, [], {
          mergedAt: '2026-12-05T00:00:00Z',
          firstCommitAt: '2026-12-05T00:00:00Z',
        }),
      ],
      hotfixPulls: [],
      releases: [release],
      releaseOf: (entry) => (entry.number === 1 ? release : undefined),
      signs: [],
      runs: [],
    });
    expect(report.releasesPerWeek).toBe(1);
    expect(report.leadTime.medianHours).toBe(36);
    expect(report.leadTime.unreleased).toBe(1);
    expect(report.changeFailure.rate).toBe(0);
    expect(report.loop.mergesPerDay).toBeCloseTo(2 / 7);
  });
});
