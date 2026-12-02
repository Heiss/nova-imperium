// The time of the pull request CI (#655): the numbers of a run from its jobs,
// the median of the last runs and the budget.
import { describe, expect, it } from 'vitest';
import { readBudgets } from '../../scripts/budgets.ts';
import {
  type JobTimes,
  median,
  runNumbers,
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
