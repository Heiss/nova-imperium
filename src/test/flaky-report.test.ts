// The weekly report of the flaky tests (#610): a test that failed in an
// earlier attempt of a run that then succeeded.
import { describe, expect, it } from 'vitest';
import {
  flakes,
  MARKER,
  reportText,
  type Retried,
} from '../../scripts/flaky-report.ts';

const logText = (...files: string[]): string =>
  files.map((file) => ` FAIL  ${file} > a > b`).join('\n');

describe('the flaky tests of the retried runs', () => {
  const retried: Retried[] = [
    {
      workflowRun: 10,
      failedJobs: [
        { jobRow: 1, logText: logText('src/a.test.ts') },
        { jobRow: 2, logText: '  1) [desktop] › e2e/b.spec.ts:3:1 › x' },
      ],
    },
    {
      workflowRun: 12,
      failedJobs: [{ jobRow: 3, logText: logText('src/a.test.ts') }],
    },
    {
      workflowRun: 15,
      failedJobs: [{ jobRow: 4, logText: 'no test named in this log' }],
    },
  ];

  it('counts the runs each test failed in and passed again, the most often first', () => {
    expect(flakes(retried)).toEqual([
      { file: 'src/a.test.ts', runs: [10, 12] },
      { file: 'e2e/b.spec.ts', runs: [10] },
    ]);
    expect(flakes([])).toEqual([]);
  });

  it('writes a table with the runs, or says that there is none, with the marker of its issue', () => {
    const text = reportText(flakes(retried), 'o/r');
    expect(text).toContain(MARKER);
    expect(text).toContain(
      '| src/a.test.ts | 2 | [10](https://github.com/o/r/actions/runs/10), [12](https://github.com/o/r/actions/runs/12) |',
    );
    expect(reportText([], 'o/r')).toContain('No flaky test found');
  });
});
