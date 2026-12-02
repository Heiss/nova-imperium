// The time of the pull request CI (#655): the numbers of a run from its jobs,
// the median of the last runs and the budget.
import { describe, expect, it } from 'vitest';
import {
  type JobTimes,
  median,
  PR_BUDGET_MINUTES,
  runNumbers,
  withinBudget,
} from '../../scripts/ci-timing.ts';

const at = (minute: number): string =>
  new Date(Date.UTC(2026, 11, 2, 12, minute)).toISOString();
const job = (
  name: string,
  created: number,
  started: number | null,
  completed: number | null,
  conclusion: string | null = 'success',
): JobTimes => ({
  name,
  created_at: at(created),
  started_at: started === null ? null : at(started),
  completed_at: completed === null ? null : at(completed),
  conclusion,
});

describe('the numbers of a run', () => {
  it('reads the wall time, the longest wait and the runner minutes, skipped jobs left out', () => {
    const numbers = runNumbers([
      job('Detect changes', 0, 1, 2),
      job('Lint', 0, 3, 7),
      job('E2E', 0, 2, 6),
      job('Image', 0, null, null, 'skipped'),
    ]);
    expect(numbers).toEqual({
      wallMinutes: 6,
      waitingMinutes: 3,
      runnerMinutes: 1 + 4 + 4,
      jobs: 3,
      slowest: 'Lint',
    });
    expect(runNumbers([])).toBeNull();
    expect(runNumbers([job('x', 0, null, null, 'skipped')])).toBeNull();
  });
});

describe('the budget', () => {
  it('compares the median of the runs, not the worst one', () => {
    expect(median([7, 3, 5])).toBe(5);
    expect(median([4, 8])).toBe(6);
    expect(median([])).toBeNaN();
    expect(withinBudget([5, 5.5, 20]).ok).toBe(true);
    expect(withinBudget([7, 8, 1]).ok).toBe(false);
    // Nothing measured yet: nothing to judge.
    expect(withinBudget([]).ok).toBe(true);
  });

  it('is six minutes for a pull request [V]; only the owner raises it', () => {
    expect(PR_BUDGET_MINUTES).toBe(6);
  });
});
