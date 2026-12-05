// The layers of the runtime image and what an update pulls (#484, owner,
// 2026-12-03): the check of scripts/image-layers.ts, the order of the layers in
// the Dockerfile that it relies on, and the fixed time of the files in every
// build of the image (the build is reproducible, so an unchanged layer has the
// digest of the last release and is not pulled again).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readBudgets } from '../../scripts/budgets.ts';
import {
  bytesOf,
  isMissingImage,
  type Layer,
  layersOf,
  problemsOf,
  pulled,
  ROLES,
  roleAt,
  summaryOf,
  UPDATE_LIMIT,
} from '../../scripts/image-layers.ts';

const read = (file: string): string => readFileSync(file, 'utf8');

/** A layer by a number: its digest, and the size in bytes. */
const layer = (number: number, size: number): Layer => ({
  digest: `sha256:${String(number).padStart(64, '0')}`,
  size,
});

const BUDGET = { fullBytes: 1000, updateBytes: 100 };

/** Node, libraries, node_modules, application and the empty layer of WORKDIR. */
const release = (...sizes: number[]): Layer[] => [
  layer(1, sizes[0] ?? 800),
  layer(2, sizes[1] ?? 40),
  layer(3, sizes[2] ?? 80),
  layer(4, sizes[3] ?? 30),
  layer(5, 1),
];

describe('the layers of an image', () => {
  it('names the layers by their place, the way the Dockerfile makes them', () => {
    expect(ROLES).toEqual(['node', 'libs', 'node_modules', 'app']);
    expect(ROLES.map((_name, index) => roleAt(index))).toEqual([...ROLES]);
    expect(roleAt(4)).toBe('other');
  });

  it('reads the digest and the compressed size of the layers of a manifest', () => {
    const manifest = {
      layers: [
        { digest: 'sha256:aa', size: 5, mediaType: 'x' },
        { digest: 'sha256:bb', size: 7 },
      ],
    };
    expect(layersOf(manifest)).toEqual([
      { digest: 'sha256:aa', size: 5 },
      { digest: 'sha256:bb', size: 7 },
    ]);
    expect(layersOf({})).toEqual([]);
  });

  it('pulls the layers whose digest the last release does not have, and their bytes', () => {
    const last = release();
    const built = [...last.slice(0, 3), layer(9, 33), last[4]!];
    expect(pulled(last, built)).toEqual([layer(9, 33)]);
    expect(bytesOf(pulled(last, built))).toBe(33);
    expect(pulled([], built)).toEqual(built);
    expect(bytesOf(built)).toBe(800 + 40 + 80 + 33 + 1);
  });

  it('writes down what each layer holds and what an update pulls', () => {
    const last = release();
    const built = [...last.slice(0, 3), layer(9, 33), last[4]!];
    const lines = summaryOf(last, built);
    expect(lines.map((line) => line.replace(/ sha256:\d+/, ''))).toEqual([
      'node: 800 bytes as in the last release',
      'libs: 40 bytes as in the last release',
      'node_modules: 80 bytes as in the last release',
      'app: 33 bytes changed',
      'other: 1 bytes as in the last release',
      'image: 954 bytes compressed',
      'pull of an update: 33 bytes (the last release has 5 layers, this image 5)',
    ]);
    expect(summaryOf([], built).at(-1)).toBe('no last release to compare with');
  });
});

describe('the check of an image against the last release', () => {
  const last = release();
  const code = (size: number): Layer[] => [
    ...last.slice(0, 3),
    layer(9, size),
    last[4]!,
  ];

  it('passes an update of the code that is small', () => {
    expect(problemsOf(last, code(40), false, BUDGET)).toEqual([]);
  });

  it('allows 10 % over the measured value of the update, and no more', () => {
    expect(problemsOf(last, code(110), false, BUDGET)).toEqual([]);
    expect(problemsOf(last, code(111), false, BUDGET)).toEqual([
      'An update without a change of a dependency or of Node pulls 111 bytes, more than 10 % above the measured 100 (image.updateBytes in budgets.json).',
    ]);
    // The libraries of Debian change as well: the measured update is both.
    const both = [
      layer(1, 800),
      layer(8, 40),
      last[2]!,
      layer(9, 60),
      last[4]!,
    ];
    expect(problemsOf(last, both, false, BUDGET)).toEqual([]);
  });

  it('allows 10 % over the measured value of the whole image, and no more', () => {
    expect(problemsOf([], release(949, 40, 80, 30), false, BUDGET)).toEqual([]);
    expect(problemsOf([], release(950, 40, 80, 30), false, BUDGET)).toEqual([
      'The image is 1101 bytes compressed, more than 10 % above the measured 1000 (image.fullBytes in budgets.json).',
    ]);
  });

  it('fails a node_modules layer that is not the last release one when no lock file changed: the build is not reproducible', () => {
    const built = [last[0]!, last[1]!, layer(8, 80), last[3]!, last[4]!];
    const problems = problemsOf(last, built, false, BUDGET);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(
      /^The node_modules layer sha256:0+8 is not in the last release although pnpm-lock\.yaml and pnpm-workspace\.yaml are the same: the build is not reproducible\.$/,
    );
    // With a changed lock file the new layer is expected.
    expect(problemsOf(last, built, true, BUDGET)).toEqual([]);
  });

  it('limits the pull of such an update to 15 MB, whatever the budget says', () => {
    expect(UPDATE_LIMIT).toBe(15_000_000);
    const large = { fullBytes: 40_000_000, updateBytes: 20_000_000 };
    const before = release(20_000_000, 40, 80, 30);
    const built = [...before.slice(0, 3), layer(9, 15_000_001), before[4]!];
    expect(problemsOf(before, built, false, large)).toEqual([
      'An update without a change of a dependency or of Node pulls 15000001 bytes, more than 15000000.',
    ]);
  });

  it('limits nothing for a new Node or a new dependency: it pulls them', () => {
    const node = [layer(7, 800), ...last.slice(1)];
    expect(problemsOf(last, node, false, BUDGET)).toEqual([]);
    const deps = [...last.slice(0, 2), layer(8, 5000), ...last.slice(3)];
    expect(
      problemsOf(last, deps, true, { ...BUDGET, fullBytes: 9000 }),
    ).toEqual([]);
  });

  it('compares nothing with a last release of another layout, and checks the size only', () => {
    expect(problemsOf(last.slice(0, 3), release(), false, BUDGET)).toEqual([]);
    expect(problemsOf([], release(), false, BUDGET)).toEqual([]);
  });

  it('fails an image with fewer layers than the Dockerfile makes', () => {
    expect(problemsOf([], release().slice(0, 3), false, BUDGET)).toEqual([
      'The image has 3 layers, fewer than the 4 of the Dockerfile: node, libs, node_modules, app.',
    ]);
  });
});

describe('the budgets of the image (#484)', () => {
  it('are written down, and an update is smaller than the whole image', () => {
    const { image } = readBudgets();
    expect(image.updateBytes).toBeGreaterThan(0);
    expect(image.updateBytes).toBeLessThan(image.fullBytes);
    // Acceptance (owner, 2026-12-03): an update pulls at most 15 MB.
    expect(Math.floor(image.updateBytes * 1.1)).toBeLessThanOrEqual(
      UPDATE_LIMIT,
    );
  });
});

describe('the Dockerfile and the builds of the image (#484)', () => {
  const dockerfile = read('Dockerfile');
  const finalStage = dockerfile.slice(
    dockerfile.indexOf('FROM scratch AS app'),
  );

  it('makes the layers in the order the check names them: Node alone, the libraries, node_modules, the application', () => {
    const copies = [...finalStage.matchAll(/^COPY --from=(\S+) (\S+)/gm)].map(
      (found) => `${found[1]} ${found[2]}`,
    );
    expect(copies).toEqual([
      'node-files /out/node/',
      'node-files /out/libs/',
      'prod-deps /app/node_modules',
      'app-files /out/',
    ]);
    expect(finalStage.indexOf('WORKDIR /app')).toBeGreaterThan(
      finalStage.lastIndexOf('COPY --from='),
    );
  });

  it('keeps the node binary apart from the libraries, and takes the notes of the install of pnpm out of node_modules', () => {
    expect(dockerfile).toContain(
      'cp /usr/local/bin/node /out/node/usr/local/bin/node',
    );
    expect(dockerfile).toContain('cp --parents -L "$lib" /out/libs');
    expect(dockerfile).toContain(
      'rm -f node_modules/.modules.yaml node_modules/.pnpm-workspace-state-v1.json',
    );
  });

  it('has one fixed time of the files, a whole number of seconds', () => {
    expect(read('docker/source-date-epoch')).toMatch(/^[1-9][0-9]{9}\n$/);
  });

  it.each(['release.yml', 'next-image.yml'])(
    'builds the image of %s with that time and rewrites the time of the files',
    (name) => {
      const workflow = read(`.github/workflows/${name}`);
      expect(workflow).toContain('cat docker/source-date-epoch');
      expect(workflow).toContain(
        'SOURCE_DATE_EPOCH=${{ steps.epoch.outputs.value }}',
      );
      expect(workflow).toMatch(
        /outputs: type=image,push=[^\n]*,rewrite-timestamp=true/,
      );
    },
  );

  it('builds the image once more in CI as the release does, and checks its layers against the last release', () => {
    const workflow = read('.github/workflows/ci.yml');
    expect(workflow).toContain('cat docker/source-date-epoch');
    expect(workflow).toContain('rewrite-timestamp=true');
    expect(workflow).toContain(
      'node scripts/image-layers.ts fetch ghcr.io/nova-imperium-game/nova-imperium:latest',
    );
    expect(workflow).toContain(
      'node scripts/image-layers.ts check last-layers.json now-layers.json "$deps"',
    );
    const release = read('.github/workflows/release.yml');
    expect(release).toContain(
      'node scripts/image-layers.ts check last-layers.json now-layers.json "$deps"',
    );
  });
});

describe('a baseline image that the registry does not have (#790)', () => {
  it('is told from a registry that could not be reached', () => {
    const failed = (stderr: string) =>
      Object.assign(new Error('x'), { stderr });
    expect(
      isMissingImage(
        failed('ERROR: ghcr.io/o/nova-imperium:26.12.0: not found'),
      ),
    ).toBe(true);
    expect(
      isMissingImage(failed('Error response from daemon: manifest unknown')),
    ).toBe(true);
    expect(
      isMissingImage(failed('name unknown: repository name not known')),
    ).toBe(true);
    expect(isMissingImage(failed('dial tcp: i/o timeout'))).toBe(false);
    expect(isMissingImage(failed('401 Unauthorized'))).toBe(false);
    expect(isMissingImage('manifest unknown')).toBe(true);
    expect(isMissingImage(undefined)).toBe(false);
  });
});
