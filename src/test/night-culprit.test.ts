// The search for the pull request that broke a night run (#655): the failed
// tests are read from the log, the range of merges is halved, and the issue
// names the pull request. The search tests a commit once and only reports.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  bisect,
  failedTests,
  issueText,
  MARKER,
  type Result,
} from '../../scripts/night-culprit.ts';

describe('the failed tests of a log', () => {
  it('reads the files of the failed unit tests and E2E specs, each once', () => {
    const logText = [
      ' ✓ src/a.test.ts (3 tests)',
      ' FAIL  src/server/x.test.ts > a > b',
      ' FAIL  src/server/x.test.ts > a > c',
      ' FAIL  src/core/y.test.ts [ src/core/y.test.ts ]',
      '  1) [desktop] › e2e/fleet-send.spec.ts:12:5 › sends a fleet',
      '  2) [phone] › e2e/header.spec.ts:3:1 › opens',
      '  3) [desktop] › e2e/fleet-send.spec.ts:40:5 › again',
      '  ✘  4 [desktop] › e2e/ignored.spec.ts:1:1 › not the summary form',
    ].join('\n');
    expect(failedTests(logText)).toEqual({
      unit: ['src/core/y.test.ts', 'src/server/x.test.ts'],
      browser: ['e2e/fleet-send.spec.ts', 'e2e/header.spec.ts'],
    });
    expect(failedTests('all green')).toEqual({ unit: [], browser: [] });
  });
});

describe('the halving of the merges of the day', () => {
  const commits = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'];

  it('finds the first failing commit with few tests, whichever it is', () => {
    for (let first = 0; first < commits.length; first++) {
      const failing = new Set(commits.slice(first));
      const { culprit, steps } = bisect(commits, (item) => failing.has(item));
      expect(culprit).toBe(commits[first]);
      // The last commit once, then at most log2 of the range.
      expect(steps.length).toBeLessThanOrEqual(1 + 3);
      // A commit is tested once.
      expect(new Set(steps.map((entry) => entry.commit)).size).toBe(
        steps.length,
      );
    }
  });

  it('names no culprit when the last commit passes again or there is none', () => {
    expect(bisect(commits, () => false)).toEqual({
      culprit: null,
      steps: [{ commit: 'c8', failing: false }],
    });
    expect(bisect([], () => true)).toEqual({ culprit: null, steps: [] });
    expect(bisect(['only'], () => true).culprit).toBe('only');
  });
});

describe('the issue', () => {
  const plan = {
    good: 'a'.repeat(40),
    failing: 'b'.repeat(40),
    commits: ['x', 'y'],
    unit: ['src/a.test.ts'],
    browser: ['e2e/b.spec.ts'],
    workflowRun: 'https://github.com/o/r/actions/runs/1',
  };

  it('names the pull request, the failed tests and the steps, and carries the marker', () => {
    const result: Result = {
      plan,
      culprit: 'y'.repeat(40),
      steps: [
        { commit: 'b'.repeat(40), failing: true },
        { commit: 'x'.repeat(40), failing: false },
      ],
      pull: {
        number: 321,
        title: 'Fleets',
        address: 'https://github.com/o/r/pull/321',
      },
    };
    const { title, body } = issueText(result);
    expect(title).toBe('Night run red: #321 Fleets');
    expect(body).toContain(MARKER);
    expect(body).toContain('pull request #321 „Fleets“');
    expect(body).toContain('* unit: src/a.test.ts');
    expect(body).toContain('* E2E: e2e/b.spec.ts');
    expect(body).toContain('nightly failures first');
  });

  it('says so when there is no culprit, and that nothing in the repository changes', () => {
    const { title, body } = issueText({
      plan,
      culprit: null,
      steps: [{ commit: plan.failing, failing: false }],
      pull: null,
    });
    expect(title).toBe(`Night run red on ${plan.failing.slice(0, 10)}`);
    expect(body).toContain('flaky test or a night-only cause');
    expect(body).toContain('it changes nothing in the repository');
  });
});

describe('the workflow and the script only report (#655)', () => {
  const workflow = readFileSync('.github/workflows/night-culprit.yml', 'utf8');
  const script = readFileSync('scripts/night-culprit.ts', 'utf8');

  it('may write an issue and nothing else: no contents write, no push, revert, reset or label of a quarantine', () => {
    expect(workflow).not.toMatch(/contents:\s*write|pull-requests:\s*write/);
    expect(workflow).toContain('issues: write');
    expect(workflow).not.toMatch(
      /git (push|revert|commit|reset --hard|branch -D)/,
    );
    // The script moves only the checkout of the runner, never a remote.
    expect(script).not.toMatch(/'(push|revert|commit|reset|branch|tag)'/);
    expect(script).toContain("'checkout', '--quiet', '--detach'");
  });

  it('runs only after a red scheduled run on main of this repository', () => {
    expect(workflow).toContain(
      "github.event.workflow_run.conclusion == 'failure'",
    );
    expect(workflow).toContain("github.event.workflow_run.event == 'schedule'");
    expect(workflow).toContain(
      "github.event.workflow_run.head_branch == 'main'",
    );
    expect(workflow).toContain(
      'github.event.workflow_run.head_repository.full_name == github.repository',
    );
  });
});
