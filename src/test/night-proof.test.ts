// The proof of a complete night run for a commit of main (#655): the release
// pull request reuses the three night workflows only when every one of them
// succeeded on exactly that commit.
import { describe, expect, it } from 'vitest';
import {
  type Api,
  NIGHT_WORKFLOWS,
  nightProof,
  proofRun,
} from '../../scripts/night-proof.ts';

const SHA = 'a'.repeat(40);
const REPO = 'Heiss/nova-imperium';

const run = (over: Record<string, unknown> = {}) => ({
  id: 7,
  event: 'schedule',
  status: 'completed',
  conclusion: 'success',
  head_sha: SHA,
  head_branch: 'main',
  html_url: 'https://github.com/x/runs/7',
  head_repository: { full_name: REPO },
  ...over,
});

/** An API that answers each workflow with the runs given. */
const api =
  (byWorkflow: Record<string, unknown[]>): Api =>
  (path) => {
    const name = /workflows\/([\w.-]+)\/runs/.exec(path)![1]!;
    return { workflow_runs: byWorkflow[name] ?? [] };
  };
const all = (r: unknown[]) =>
  Object.fromEntries(NIGHT_WORKFLOWS.map((w) => [w, r]));

describe('the proof of a night run (#655)', () => {
  it('names the three runs when each night workflow succeeded on the commit', () => {
    const proof = nightProof(api(all([run()])), SHA, REPO);
    expect(proof).toContain(`the complete night run of main ${SHA}`);
    for (const workflow of NIGHT_WORKFLOWS) expect(proof).toContain(workflow);
  });

  it('proves nothing when one workflow has no good run, whatever the others did', () => {
    for (const missing of NIGHT_WORKFLOWS)
      expect(
        nightProof(api({ ...all([run()]), [missing]: [] }), SHA, REPO),
      ).toBe('');
  });

  it('counts only a completed successful schedule run of main of this repository on exactly that commit', () => {
    for (const bad of [
      { conclusion: 'failure' },
      { conclusion: 'cancelled' },
      { conclusion: null, status: 'in_progress' },
      { event: 'workflow_dispatch' },
      { event: 'push' },
      { head_sha: 'b'.repeat(40) },
      { head_branch: 'other' },
      { head_repository: { full_name: 'fork/nova-imperium' } },
      { head_repository: null },
    ])
      expect(
        proofRun({ workflow_runs: [run(bad)] }, SHA, REPO),
        JSON.stringify(bad),
      ).toBeNull();
    // A later red run does not take away an earlier green one of the same commit.
    expect(
      proofRun(
        { workflow_runs: [run({ id: 9, conclusion: 'failure' }), run()] },
        SHA,
        REPO,
      )?.id,
    ).toBe(7);
  });

  it('fails closed on a wrong answer, a broken API and a wrong commit or repository', () => {
    expect(proofRun({}, SHA, REPO)).toBeNull();
    expect(proofRun({ workflow_runs: 'x' }, SHA, REPO)).toBeNull();
    expect(proofRun(null, SHA, REPO)).toBeNull();
    const broken: Api = () => {
      throw new Error('HTTP 502');
    };
    expect(nightProof(broken, SHA, REPO)).toBe('');
    expect(nightProof(api(all([run()])), 'main', REPO)).toBe('');
    expect(nightProof(api(all([run()])), SHA, 'not a repo')).toBe('');
  });
});
