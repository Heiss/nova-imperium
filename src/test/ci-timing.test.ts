// The time of the pull request CI (#655): the numbers of a run from its jobs,
// the median of the last runs and the budget.
import { describe, expect, it } from 'vitest';
import { readBudgets } from '../../scripts/budgets.ts';
import {
  type JobTimes,
  median,
  measured,
  QUEUE_MINUTES,
  RELEASE_BRANCH,
  runNumbers,
  type RunNumbers,
  withinBudget,
} from '../../scripts/ci-timing.ts';

const moment = (minute: number): string =>
  new Date(Date.UTC(2026, 11, 2, 12, minute)).toISOString();
const jobRow = (
  name: string,
  created: number,
  started: number | null,
  completed: number | null,
  conclusion: string | null = 'success',
): JobTimes => ({
  name,
  created_at: moment(created),
  started_at: started === null ? null : moment(started),
  completed_at: completed === null ? null : moment(completed),
  conclusion,
});

describe('the numbers of a run', () => {
  it('reads the wall time, the longest wait and the runner minutes, skipped jobs left out', () => {
    const numbers = runNumbers([
      jobRow('Detect changes', 0, 1, 2),
      jobRow('Lint', 0, 3, 7),
      jobRow('E2E', 0, 2, 6),
      jobRow('Image', 0, null, null, 'skipped'),
    ]);
    expect(numbers).toEqual({
      wallMinutes: 6,
      waitingMinutes: 3,
      runnerMinutes: 1 + 4 + 4,
      jobs: 3,
      slowest: 'Lint',
    });
    expect(runNumbers([])).toBeNull();
    expect(runNumbers([jobRow('x', 0, null, null, 'skipped')])).toBeNull();
  });
});

describe('the budget', () => {
  it('compares the median of the runs, not the worst one', () => {
    expect(median([7, 3, 5])).toBe(5);
    expect(median([4, 8])).toBe(6);
    expect(median([])).toBeNaN();
    expect(withinBudget([5, 5.5, 20], 6).within).toBe(true);
    expect(withinBudget([7, 8, 1], 6).within).toBe(false);
    // Nothing measured yet: nothing to judge.
    expect(withinBudget([], 6).within).toBe(true);
  });

  it('is six minutes for a pull request [V]; only the owner raises it', () => {
    expect(readBudgets().ciTime.prMinutes).toBe(6);
  });
});

describe('the sample of the budget (#788)', () => {
  const figures = (wall: number, waiting: number): RunNumbers => ({
    wallMinutes: wall,
    waitingMinutes: waiting,
    runnerMinutes: wall,
    jobs: 3,
    slowest: 'Lint',
  });

  it('leaves out the release pull request and a run that waited for runners', () => {
    const result = measured([
      { branch: 'claude/one', numbers: figures(5, 0.5) },
      { branch: RELEASE_BRANCH, numbers: figures(217, 4.5) },
      { branch: 'claude/two', numbers: figures(20, 89.6) },
      { branch: 'claude/three', numbers: figures(7, 0) },
    ]);
    expect(result).toEqual({ walls: [5, 7], release: 1, queued: 1 });
  });

  it('keeps a run that waited exactly the limit and counts nothing for a run without jobs', () => {
    const result = measured([
      { branch: 'claude/one', numbers: figures(9, QUEUE_MINUTES) },
      { branch: 'claude/two', numbers: null },
      { branch: RELEASE_BRANCH, numbers: null },
    ]);
    expect(result).toEqual({ walls: [9], release: 0, queued: 0 });
  });

  it('leaves nothing to judge when every run is left out', () => {
    const result = measured([
      { branch: RELEASE_BRANCH, numbers: figures(217, 1) },
      { branch: 'claude/one', numbers: figures(30, 50) },
    ]);
    expect(result.walls).toEqual([]);
    expect(withinBudget(result.walls, 6).within).toBe(true);
  });
});
