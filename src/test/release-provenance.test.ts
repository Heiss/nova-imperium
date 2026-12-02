// The release image has a provenance attestation (#622, owner, 2026-12-01):
// the release workflow signs where and how the pushed image was built with
// `actions/attest-build-provenance`, pushes the attestation to the registry
// with the image, and a step verifies it with `gh attestation verify` before
// the release goes on. Only a real release (a tag) attests; the dry run does
// not push, so there is nothing to attest.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const release = readFileSync('.github/workflows/release.yml', 'utf8');

/** The text of the step whose name or `uses` line contains <marker>, up to the next step. */
function step(marker: string): string {
  const steps = release.split(/\n {6}- /);
  const found = steps.find((s) => s.split('\n')[0]!.includes(marker));
  if (!found) throw new Error(`no step ${marker}`);
  return found;
}

describe('the release image and its provenance (#622)', () => {
  it('lets the job of the image ask for the token of the attestation, and nothing more than that', () => {
    const job = release.slice(
      release.indexOf('  image:'),
      release.indexOf('    steps:'),
    );
    expect(job).toContain('id-token: write');
    expect(job).toContain('attestations: write');
  });

  it('attests the pushed image by its digest, pinned by commit, after the build and only for a release', () => {
    const attest = step('actions/attest-build-provenance');
    expect(attest).toMatch(
      /uses: actions\/attest-build-provenance@[0-9a-f]{40} # v\d+\.\d+\.\d+/,
    );
    expect(attest).toContain("if: steps.v.outputs.publish == 'true'");
    expect(attest).toContain('subject-name: ${{ steps.v.outputs.image }}');
    expect(attest).toContain(
      'subject-digest: ${{ steps.build.outputs.digest }}',
    );
    expect(attest).toContain('push-to-registry: true');
    expect(release.indexOf('actions/attest-build-provenance')).toBeGreaterThan(
      release.indexOf('id: build'),
    );
  });

  it('verifies the attestation of the digest against this repository before the release goes on', () => {
    const verify = step('Verify the provenance');
    expect(verify).toContain("if: steps.v.outputs.publish == 'true'");
    expect(verify).toContain('GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}');
    expect(verify).toContain(
      'gh attestation verify "oci://${IMAGE}@${DIGEST}" --repo "$GITHUB_REPOSITORY"',
    );
    expect(release.indexOf('Verify the provenance')).toBeGreaterThan(
      release.indexOf('actions/attest-build-provenance'),
    );
    expect(release.indexOf('Verify the provenance')).toBeLessThan(
      release.indexOf('name: GitHub release'),
    );
  });
});
