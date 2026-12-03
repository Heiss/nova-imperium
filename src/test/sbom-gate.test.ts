// #594 part 4b2: the Trivy gate on the SBOM of the OS libraries of the
// scratch image. The files are read as text: the build itself runs in CI only
// (no Docker daemon where this was written).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const DOCKERFILE = readFileSync('Dockerfile', 'utf8');
const CI = readFileSync('.github/workflows/ci.yml', 'utf8');
const RELEASE = readFileSync('.github/workflows/release.yml', 'utf8');
const TRIVY = /aquasec\/trivy:0\.76\.2@sha256:[0-9a-f]{64}/;

const stage = (name: string): string => {
  const start = DOCKERFILE.indexOf(` AS ${name}\n`);
  expect(start, `stage ${name}`).toBeGreaterThan(-1);
  const next = DOCKERFILE.slice(start + 1).search(/\nFROM /);
  return next < 0
    ? DOCKERFILE.slice(start)
    : DOCKERFILE.slice(start, start + 1 + next);
};

const job = (text: string, name: string): string => {
  const start = text.indexOf(`\n  ${name}:\n`);
  expect(start, `job ${name}`).toBeGreaterThan(-1);
  const next = text.slice(start + 1).search(/\n {2}[a-z-]+:\n/);
  return next < 0 ? text.slice(start) : text.slice(start, start + 1 + next);
};

describe('the sbom stage of the Dockerfile', () => {
  it('records the owners of the libraries it copies, in the stage that copies them', () => {
    const files = stage('node-files');
    expect(files).toContain('source=docker/os-owners.sh');
    // One list of libraries feeds the copy and the owner records.
    expect(files).toContain('sort -u > /tmp/libs.txt');
    expect(files).toContain(
      'cp --parents -L "$lib" /out/libs; done < /tmp/libs.txt',
    );
    expect(files).toContain('sh /os-owners.sh /tmp/libs.txt /sbom');
  });

  it('is a scratch stage with the records alone', () => {
    expect(DOCKERFILE).toContain('\nFROM scratch AS sbom\n');
    expect(stage('sbom')).toContain(
      ' AS sbom\nCOPY --from=node-files /sbom/ /\n',
    );
  });

  it('adds nothing of it to the image', () => {
    const app = stage('app');
    expect(app).not.toContain('sbom');
    expect(app).not.toContain('os-owners');
    // The copies into the image still come from /out, not from /sbom.
    expect(app).toContain('COPY --from=node-files /out/node/ /');
    expect(app).toContain('COPY --from=node-files /out/libs/ /');
  });
});

describe('the gate on the SBOM in the CI job of the image', () => {
  const compose = job(CI, 'compose');

  it('builds the target, makes the SBOM with Trivy and scans the SBOM', () => {
    expect(compose).toContain(
      'docker build --target sbom --output type=local,dest=sbom-rootfs .',
    );
    expect(compose).toContain(
      'trivy rootfs --format cyclonedx --output /out/sbom.cdx.json',
    );
    expect(compose).toContain(
      'trivy sbom --scanners vuln --severity "$SEVERITY" --ignore-unfixed',
    );
    expect(compose).toContain('node scripts/trivy-gate.ts trivy-os.json\n');
    // The same severity as the gate of the image.
    expect(compose).toContain('SEVERITY: ${{ steps.gate.outputs.severity }}');
    // The Trivy of every scan is the one pinned version.
    const pins = new Set(compose.match(new RegExp(TRIVY, 'g')));
    expect(pins.size).toBe(1);
  });

  it('checks the SBOM against the files of the image before it is scanned', () => {
    const run = compose.slice(compose.indexOf('SBOM of the OS libraries'));
    const check = run.indexOf(
      'node scripts/os-coverage.ts sbom-rootfs/shipped-files.txt image-files.txt sbom.cdx.json',
    );
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(run.indexOf('trivy sbom'));
    // image-files.txt is written by the step that lists the image from outside.
    expect(
      compose.indexOf(
        'docker export "$(docker compose ps -q app)" | tar -t > image-files.txt',
      ),
    ).toBeLessThan(compose.indexOf('SBOM of the OS libraries'));
  });

  it('writes the measurements down and ratchets nothing yet', () => {
    expect(compose).toContain('image-measures.txt');
    expect(compose).toContain("docker image inspect --format '{{.Size}}'");
    expect(compose).toContain('name: image-sbom');
    expect(compose).not.toContain('ratchets.json');
  });
});

describe('the gate on the SBOM of a release', () => {
  const image = job(RELEASE, 'image');
  const scan = job(RELEASE, 'scan');

  it('builds the sbom stage with the build arguments and the cache of the image', () => {
    const at = image.indexOf('Build the packages of the OS libraries');
    expect(at).toBeGreaterThan(-1);
    const step = image.slice(at, image.indexOf('actions/upload-artifact', at));
    expect(step).toContain('target: sbom');
    expect(step).toContain(
      'OS_UPDATES=${{ github.run_id }}-${{ github.run_attempt }}',
    );
    expect(step).toContain('cache-from: type=gha');
    expect(step).toContain('push: false');
    expect(step).toContain('outputs: type=local,dest=sbom-rootfs');
    // The image itself is built with the same arguments.
    expect(image).toContain('target: app');
    expect(image).toContain('name: sbom-rootfs');
  });

  it('scans the SBOM for High and Critical holes with a fix, and refuses an empty one', () => {
    expect(scan).toContain('actions/download-artifact');
    expect(scan).toContain(
      'node scripts/os-coverage.ts --sbom-only sbom.cdx.json',
    );
    expect(scan).toContain(
      'trivy sbom --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed',
    );
    expect(scan).toContain('node scripts/trivy-gate.ts trivy-os.json\n');
    expect(scan.indexOf('--sbom-only')).toBeLessThan(
      scan.indexOf('trivy sbom'),
    );
    expect(new Set(scan.match(new RegExp(TRIVY, 'g'))).size).toBe(1);
  });
});
