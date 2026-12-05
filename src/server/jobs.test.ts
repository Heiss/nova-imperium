// The background jobs and the start of the game from the lists the modules
// declare (#614): the order of today is pinned, a job that throws does not
// stop the others, and a part of the start can stop what it started.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { assembleJobs, assembleStarts } from './game/assemble.ts';
import type { ServerFeature, ServerJob } from './game/feature.ts';
import {
  BEAT_JOBS,
  clockBeat,
  HOURLY_JOBS,
  hourlySweep,
  STARTS,
  startParts,
} from './jobs.ts';
import { testConfig, testCtx } from './test-helpers.ts';

const declared = (every: ServerJob['every'], order: number, name: string) =>
  ({
    every,
    order,
    name,
    action: name,
    failure: `${name} failed`,
    perform: () => undefined,
  }) satisfies ServerJob;

describe('the jobs of the clock (#614)', () => {
  it('beat in the order of today: arrivals, highscore pass, daily reward', () => {
    expect(BEAT_JOBS.map((entry) => [entry.order, entry.name])).toEqual([
      [10, 'arrivals'],
      [20, 'highscore'],
      [30, 'daily reward'],
    ]);
  });

  it('sweep in the order of today: sessions, audit, surveys, attack unions, the limits of the app', () => {
    expect(HOURLY_JOBS.map((entry) => [entry.order, entry.name])).toEqual([
      [10, 'sessions'],
      [20, 'audit'],
      [30, 'surveys'],
      [40, 'attack unions'],
      [50, 'app limits'],
    ]);
  });

  it('start in the order of today: the update notice, the startup beat, the hold check, the push delivery', () => {
    expect(STARTS.map((entry) => [entry.order, entry.name])).toEqual([
      [10, 'update notice'],
      [20, 'startup beat'],
      [30, 'hold check'],
      [40, 'push delivery'],
    ]);
  });

  it('give every job an own name and an own order within its interval, and a name for the error log', () => {
    const every = [...BEAT_JOBS, ...HOURLY_JOBS];
    expect(new Set(every.map((entry) => entry.name)).size).toBe(every.length);
    for (const jobs of [BEAT_JOBS, HOURLY_JOBS])
      expect(new Set(jobs.map((entry) => entry.order)).size).toBe(jobs.length);
    for (const entry of every) {
      expect(entry.action).toMatch(/^[a-z]+$/);
      expect(entry.failure).toMatch(/ failed$/);
    }
  });

  it('assemble by order whatever the order of the modules, taking only the interval asked for', () => {
    const features: [string, ServerFeature][] = [
      [
        'alpha',
        {
          jobs: [
            declared('beat', 20, 'second'),
            declared('hourly', 5, 'other'),
          ],
        },
      ],
      ['gamma', { jobs: [declared('beat', 10, 'first')] }],
    ];
    expect(assembleJobs(features, 'beat').map((entry) => entry.name)).toEqual([
      'first',
      'second',
    ]);
    expect(assembleJobs(features, 'hourly').map((entry) => entry.name)).toEqual(
      ['other'],
    );
  });

  it('stop the start when a name, or an order of one interval, is used twice', () => {
    expect(() =>
      assembleJobs(
        [
          ['alpha', { jobs: [declared('beat', 1, 'same')] }],
          ['gamma', { jobs: [declared('hourly', 2, 'same')] }],
        ],
        'beat',
      ),
    ).toThrow(
      /job name "same" is defined in src\/server\/alpha\.ts and in src\/server\/gamma\.ts/,
    );
    expect(() =>
      assembleJobs(
        [
          ['alpha', { jobs: [declared('beat', 1, 'one')] }],
          ['gamma', { jobs: [declared('beat', 1, 'two')] }],
        ],
        'beat',
      ),
    ).toThrow(/job order "beat 1" is defined in/);
    // The same number in two intervals is no clash.
    expect(
      assembleJobs(
        [
          ['alpha', { jobs: [declared('beat', 1, 'one')] }],
          ['gamma', { jobs: [declared('hourly', 1, 'two')] }],
        ],
        'beat',
      ),
    ).toHaveLength(1);
  });
});

describe('the parts of the start (#614)', () => {
  afterEach(() => vi.restoreAllMocks());

  const environment = () => ({
    context: testCtx(),
    config: testConfig(),
    logger: () => undefined,
    news: { version: null, versions: [] },
    version: null,
  });

  it('assemble by order and stop the start when a name or an order is used twice', () => {
    const part = (order: number, name: string) => ({
      order,
      name,
      start: () => undefined,
    });
    expect(
      assembleStarts([
        ['alpha', { starts: [part(2, 'b')] }],
        ['gamma', { starts: [part(1, 'a')] }],
      ]).map((entry) => entry.name),
    ).toEqual(['a', 'b']);
    expect(() =>
      assembleStarts([
        ['alpha', { starts: [part(1, 'same')] }],
        ['gamma', { starts: [part(2, 'same')] }],
      ]),
    ).toThrow(/start name "same"/);
    expect(() =>
      assembleStarts([
        ['alpha', { starts: [part(1, 'one')] }],
        ['gamma', { starts: [part(1, 'two')] }],
      ]),
    ).toThrow(/start order "1"/);
  });

  it('runs the startup beat before the check of the holds, and the update notice before both', () => {
    const calls: string[] = [];
    const context = testCtx();
    vi.spyOn(context.admin, 'noticeOtherWriters').mockImplementation(
      () => void calls.push('beat'),
    );
    vi.spyOn(context, 'tx').mockImplementation((work) => {
      calls.push('hold check');
      return work();
    });
    const stop = startParts({ ...environment(), context });
    expect(calls.indexOf('beat')).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf('beat')).toBeLessThan(calls.indexOf('hold check'));
    return stop();
  });

  it('starts no push delivery without Web Push, and stops what it started when there is one', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const without = startParts(environment());
      expect(vi.getTimerCount()).toBe(0);
      await without();
      const config = testConfig({ webPush: true });
      const stop = startParts({ ...environment(), config });
      expect(vi.getTimerCount()).toBe(1);
      await stop();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the isolation of the jobs (#614)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('runs the other jobs of the sweep when one throws, and records each failure by its name', () => {
    const context = testCtx();
    const broken = new Error('sessions broke');
    vi.spyOn(context.players, 'purgeSessions').mockImplementation(() => {
      throw broken;
    });
    const unions = vi.spyOn(context.unions, 'purge');
    const sweepApp = vi.fn();
    const logger = vi.fn();
    hourlySweep(context, sweepApp, logger, '26.12.1');
    expect(logger.mock.calls).toEqual([['Sweep failed', broken]]);
    expect(unions).toHaveBeenCalledTimes(1);
    expect(sweepApp).toHaveBeenCalledTimes(1);
  });

  it('runs the jobs of the beat after a failed one, and calls no sweep of the app', () => {
    const context = testCtx();
    const broken = new Error('no fleets');
    vi.spyOn(context.fleets, 'nextDue').mockImplementation(() => {
      throw broken;
    });
    const daily = vi.spyOn(context.rewardDays, 'get');
    const logger = vi.fn();
    clockBeat(context, logger, null);
    expect(logger.mock.calls).toEqual([['Tick failed', broken]]);
    // The daily reward job after it still ran.
    expect(daily).toHaveBeenCalled();
  });
});
