// The refused starts of docker/smoke.sh (#657, review of #702): a broken image
// that starts anyway must end as a failure of the check, not hold the job
// until the limit of GitHub (6 hours). `start_refused` of docker/lib.sh runs
// the app with a time limit; here a `docker` of this test stands for the image.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** A `docker` that behaves as the test says; it records what it was asked. */
function fakeDocker(behaviour: string): { folder: string; record: string } {
  const folder = mkdtempSync(join(tmpdir(), 'fake-docker-'));
  const record = join(folder, 'calls.record');
  writeFileSync(
    join(folder, 'docker'),
    `#!/bin/sh\necho "$*" >> '${record}'\ncase "$1 $2" in\n  "compose run") ${behaviour} ;;\n  "ps -q") echo container1 ;;\nesac\n`,
  );
  chmodSync(join(folder, 'docker'), 0o755);
  return { folder, record };
}

/** Sources lib.sh, calls start_refused and prints what it left behind. */
function refused(behaviour: string, limit: string) {
  const { folder, record } = fakeDocker(behaviour);
  // The path and the limit are set in the script, not in an option of the call.
  const script = `PATH='${folder}':"$PATH"; SMOKE_RUN_LIMIT=${limit}; export SMOKE_RUN_LIMIT; . docker/lib.sh; start_refused -e A=b; echo "code=$refused_code"; echo "out=$refused_out"; cat '${record}'`;
  return spawnSync('sh', ['-c', script], {
    encoding: 'utf8',
    timeout: 20_000,
  }).stdout;
}

describe('the refused starts of the smoke test have a time limit', () => {
  it('stops an image that starts anyway after the limit, reports code 124 and kills the container it left', () => {
    const output = refused('sleep 15', '1');
    expect(output).toContain('code=124');
    expect(output).toContain('compose run --rm --no-deps -T -e A=b app');
    expect(output).toContain(
      'ps -q --filter label=com.docker.compose.oneoff=True',
    );
    expect(output).toContain('kill container1');
  });

  it('hands back the code and the text of a start that is refused in time, and kills nothing', () => {
    const output = refused(
      'echo "refused: wrong or a new key file"; exit 3',
      '5',
    );
    expect(output).toContain('code=3');
    expect(output).toContain('out=refused: wrong or a new key file');
    expect(output).not.toContain('kill');
  });

  it('reports code 0 for a start that went through, so the check names it', () => {
    expect(refused('exit 0', '5')).toContain('code=0');
  });

  it('the script of the smoke test names a timeout as a failure and carries the warning of its use', async () => {
    const { readFileSync } = await import('node:fs');
    const text = readFileSync('docker/smoke.sh', 'utf8');
    expect(text).toContain(
      '124) bad "the start without a key file did not end within',
    );
    expect(text).toContain(
      '124) bad "the start with a wrong key did not end within',
    );
    expect(text).toContain('DESTRUCTIVE');
    expect(text).toContain('never to a stack that holds real data');
  });
});
