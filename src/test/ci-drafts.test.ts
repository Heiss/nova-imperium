// A draft pull request runs no CI (#606; owner, 2026-12-01): only the pull
// request that is next to merge runs CI, the loop keeps every other one a
// draft. Every job that does not wait for another one skips a draft, so no
// job of a draft takes a runner, and „ready for review“ starts the run.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const CI = readFileSync('.github/workflows/ci.yml', 'utf8');
const NOT_DRAFT = '!github.event.pull_request.draft';

/** The jobs of a workflow by name, each with its text up to the next job. */
function jobsOf(workflow: string): Map<string, string> {
  const body = workflow.slice(workflow.indexOf('\njobs:\n'));
  const jobs = new Map<string, string>();
  const heads = [...body.matchAll(/^ {2}([\w-]+):\n/gm)];
  heads.forEach((head, i) => {
    const end = heads[i + 1]?.index ?? body.length;
    jobs.set(head[1]!, body.slice(head.index, end));
  });
  return jobs;
}

/** The text of the job before its steps: its name, needs and condition. */
const headOf = (job: string): string => job.split(/^ {4}steps:/m)[0]!;

/** The jobs that wait for no other job, and the gate, without a draft check. */
function draftRunners(workflow: string): string[] {
  return [...jobsOf(workflow)]
    .filter(([name, job]) => name === 'gate' || !/^ {4}needs:/m.test(job))
    .filter(([, job]) => !headOf(job).includes(NOT_DRAFT))
    .map(([name]) => name);
}

describe('a draft pull request runs no CI (#606)', () => {
  it('starts the run when a pull request is marked ready for review', () => {
    expect(CI).toMatch(/^ {4}types: \[[^\]]*\bready_for_review\b[^\]]*\]$/m);
  });

  it('skips a draft in every job that waits for no other one, and in the gate', () => {
    expect(draftRunners(CI)).toEqual([]);
  });

  it('finds a job without the draft check', () => {
    const workflow = [
      'on: push',
      'jobs:',
      '  a:',
      '    name: A',
      `    if: ${NOT_DRAFT}`,
      '    runs-on: ubuntu-latest',
      '    steps: []',
      '  b:',
      '    name: B',
      '    runs-on: ubuntu-latest',
      '    steps: []',
      '  c:',
      '    needs: a',
      '    runs-on: ubuntu-latest',
      '    steps: []',
      '  gate:',
      '    needs: [a, b, c]',
      '    if: always()',
      '    steps: []',
      '',
    ].join('\n');
    expect(draftRunners(workflow)).toEqual(['b', 'gate']);
  });
});
