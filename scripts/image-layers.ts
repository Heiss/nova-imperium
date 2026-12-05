// The layers of the runtime image (#484, owner, 2026-12-03; the ratchet of
// #587): what an update of the image pulls. The image has four layers, from
// the one that changes least: the Node binary alone, the libraries of Node and
// of the addon with the loader, the production node_modules, the application.
// The build is reproducible (the Dockerfile, SOURCE_DATE_EPOCH and
// `rewrite-timestamp`), so a layer whose files did not change has the same
// digest as in the last release and a client that has that release does not
// pull it again. This script reads the layers and checks that:
//
//   - the whole image is no more than 10 % above the measured value
//     (`image.fullBytes` in budgets.json, the compressed bytes of its layers);
//   - an update that changes neither a dependency nor Node pulls no more than
//     15 MB, and no more than 10 % above the measured value (`image.updateBytes`);
//   - the node_modules layer of such an update has the digest of the last
//     release: a different one means the build is not reproducible.
//
// A last release of another layout (another number of layers), or none in
// the registry (the first release under a new image path, #790), is no
// baseline: then only the size of the whole image is checked, and the numbers are
// written down.
//
//   node scripts/image-layers.ts archive <image.tar>        the layers of an image
//        built with `--output type=oci,dest=<image.tar>` as JSON
//   node scripts/image-layers.ts fetch <image>          the layers of the
//        linux/amd64 image in a registry as JSON (digest and size)
//   node scripts/image-layers.ts check <last.json> <now.json> <deps>   the
//        check; <deps> is `changed` or `same`: whether pnpm-lock.yaml or
//        pnpm-workspace.yaml differ from the last release
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readBudgets } from './budgets.ts';
import { runCli } from './cli.ts';

/**
 * What the layers hold, in the order of the `COPY` instructions of the
 * Dockerfile (src/test/image-layers.test.ts pins that order): a registry knows
 * a layer by its digest and size only.
 */
export const ROLES = ['node', 'libs', 'node_modules', 'app'] as const;

export interface Layer {
  /** The digest of the compressed layer: what a registry stores and a pull fetches. */
  digest: string;
  /** The compressed size in bytes: what a pull of this layer costs. */
  size: number;
}

/** What the layer at `index` holds; `WORKDIR` makes one more, empty one. */
export const roleAt = (index: number): string => ROLES[index] ?? 'other';

/** How much more than the measured value the image and an update may pull (owner, 2026-12-03). */
export const TOLERANCE = 0.1;

/** No update without a dependency or Node change pulls more than this (owner, 2026-12-03). */
export const UPDATE_LIMIT = 15_000_000;

interface Descriptor {
  digest: string;
  size: number;
  mediaType?: string;
  platform?: { architecture?: string; os?: string };
  annotations?: Record<string, string>;
}

interface Manifest {
  layers?: Descriptor[];
  manifests?: Descriptor[];
}

/** The layers of a manifest. */
export function layersOf(manifest: Manifest): Layer[] {
  return (manifest.layers ?? []).map(({ digest, size }) => ({ digest, size }));
}

/** The compressed bytes of layers. */
export const bytesOf = (layers: readonly Layer[]): number =>
  layers.reduce((total, layer) => total + layer.size, 0);

/** The layers of `built` that a client with `last` pulls. */
export function pulled(
  last: readonly Layer[],
  built: readonly Layer[],
): Layer[] {
  const known = new Set(last.map((layer) => layer.digest));
  return built.filter((layer) => !known.has(layer.digest));
}

export interface Measured {
  /** The compressed bytes of the whole image. */
  fullBytes: number;
  /** The compressed bytes of the layers a release changes against the last one. */
  updateBytes: number;
}

const above = (value: number, budget: number): boolean =>
  value > Math.floor(budget * (1 + TOLERANCE));

/** The size of the whole image against its budget. */
function sizeProblems(built: readonly Layer[], budget: Measured): string[] {
  const problems: string[] = [];
  const full = bytesOf(built);
  if (above(full, budget.fullBytes))
    problems.push(
      `The image is ${full} bytes compressed, more than 10 % above the measured ${budget.fullBytes} (image.fullBytes in budgets.json).`,
    );
  if (built.length < ROLES.length)
    problems.push(
      `The image has ${built.length} layers, fewer than the ${ROLES.length} of the Dockerfile: ${ROLES.join(', ')}.`,
    );
  return problems;
}

/** An update of the code: the node_modules layer is the last release's, and the pull is small. */
function updateProblems(
  last: readonly Layer[],
  built: readonly Layer[],
  budget: Measured,
): string[] {
  const problems: string[] = [];
  const kept = new Set(last.map((layer) => layer.digest));
  const modules = built[ROLES.indexOf('node_modules')];
  if (modules && !kept.has(modules.digest))
    problems.push(
      `The node_modules layer ${modules.digest} is not in the last release although pnpm-lock.yaml and pnpm-workspace.yaml are the same: the build is not reproducible.`,
    );
  const update = bytesOf(pulled(last, built));
  if (update > UPDATE_LIMIT)
    problems.push(
      `An update without a change of a dependency or of Node pulls ${update} bytes, more than ${UPDATE_LIMIT}.`,
    );
  if (above(update, budget.updateBytes))
    problems.push(
      `An update without a change of a dependency or of Node pulls ${update} bytes, more than 10 % above the measured ${budget.updateBytes} (image.updateBytes in budgets.json).`,
    );
  return problems;
}

/**
 * The problems of an image against the last release. `last` is empty when
 * there is none to compare with; `depsChanged` says whether a lock file
 * differs from the last release's.
 */
export function problemsOf(
  last: readonly Layer[],
  built: readonly Layer[],
  depsChanged: boolean,
  budget: Measured,
): string[] {
  const problems = sizeProblems(built, budget);
  // Another layout (or none): nothing to compare with.
  if (last.length !== built.length || depsChanged) return problems;
  // A new Node: the update pulls it, and no limit applies.
  const node = built[ROLES.indexOf('node')];
  const sameNode = last.some((layer) => layer.digest === node?.digest);
  return sameNode
    ? [...problems, ...updateProblems(last, built, budget)]
    : problems;
}

/** The text for the summary of a run: the layers, and what an update pulls. */
export function summaryOf(
  last: readonly Layer[],
  built: readonly Layer[],
): string[] {
  const kept = new Set(last.map((layer) => layer.digest));
  const lines = built.map(
    (layer, index) =>
      `${roleAt(index)}: ${layer.size} bytes ${layer.digest.slice(0, 19)} ${kept.has(layer.digest) ? 'as in the last release' : 'changed'}`,
  );
  lines.push(
    `image: ${bytesOf(built)} bytes compressed`,
    last.length
      ? `pull of an update: ${bytesOf(pulled(last, built))} bytes (the last release has ${last.length} layers, this image ${built.length})`
      : 'no last release to compare with',
  );
  return lines;
}

// ----- reading images -----

function readJson<Value>(file: string): Value {
  return JSON.parse(readFileSync(file, 'utf8')) as Value;
}

/** The manifest of linux/amd64 of an image or of an index of platforms, read by `read`. */
function amd64Manifest(
  manifest: Manifest,
  read: (digest: string) => Manifest,
  name: string,
): Manifest {
  if (!manifest.manifests) return manifest;
  const found = manifest.manifests.find(
    (entry) => entry.platform?.architecture === 'amd64',
  );
  if (!found) throw new Error(`${name} has no linux/amd64 image.`);
  return read(found.digest);
}

/** The layers of an OCI archive made by `docker buildx build --output type=oci`. */
function layersOfArchive(archive: string): Layer[] {
  const folder = mkdtempSync(path.join(tmpdir(), 'image-layers-'));
  try {
    execFileSync('tar', ['-xf', archive, '-C', folder]);
    const blob = (digest: string): Manifest =>
      readJson<Manifest>(path.join(folder, 'blobs', ...digest.split(':')));
    const index = readJson<{ manifests: Descriptor[] }>(
      path.join(folder, 'index.json'),
    );
    return layersOf(
      amd64Manifest(blob(index.manifests[0]!.digest), blob, archive),
    );
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const inspect = (reference: string): Manifest =>
  JSON.parse(
    execFileSync(
      'docker',
      ['buildx', 'imagetools', 'inspect', '--raw', reference],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    ),
  ) as Manifest;

/** The layers of the linux/amd64 image of a reference in a registry. */
function layersOfRegistry(image: string): Layer[] {
  // The name ends at the first ':' or '@' after the last '/' (a tag or a digest).
  const tail = image.lastIndexOf('/') + 1;
  const mark = image.slice(tail).search(/[:@]/);
  const name = mark === -1 ? image : image.slice(0, tail + mark);
  return layersOf(
    amd64Manifest(
      inspect(image),
      (digest) => inspect(`${name}@${digest}`),
      image,
    ),
  );
}

/** The check of two images read by `archive` or `fetch`, as the CI runs it. */
function checkCommand(lastFile: string, nowFile: string, deps: string): number {
  const last = readJson<Layer[]>(lastFile);
  const built = readJson<Layer[]>(nowFile);
  for (const line of summaryOf(last, built)) console.log(line);
  const problems = problemsOf(
    last,
    built,
    deps === 'changed',
    readBudgets().image,
  );
  for (const problem of problems) console.error(`- ${problem}`);
  return problems.length ? 1 : 0;
}

/** Whether the registry says the image does not exist (a name or a tag it never had), not that it could not be reached. */
export function isMissingImage(error: unknown): boolean {
  const text =
    typeof error === 'object' && error !== null && 'stderr' in error
      ? String(error.stderr)
      : String(error);
  return /not found|manifest unknown|name unknown/i.test(text);
}

/**
 * The layers of an image for a baseline: none when the registry has no such
 * image (the first release under a new image path has no earlier one there,
 * #790), which `check` treats as no baseline; any other failure still fails.
 */
export function baselineLayers(image: string): Layer[] {
  try {
    return layersOfRegistry(image);
  } catch (error) {
    if (!isMissingImage(error)) throw error;
    console.error(`${image} is not in the registry: no baseline.`);
    return [];
  }
}

const COMMANDS: Record<string, (args: string[]) => number> = {
  archive: ([file]) => {
    console.log(JSON.stringify(layersOfArchive(file!)));
    return 0;
  },
  fetch: ([image]) => {
    console.log(JSON.stringify(baselineLayers(image!)));
    return 0;
  },
  check: ([last, built, deps]) => checkCommand(last!, built!, deps!),
};

const ARGUMENTS: Record<string, number> = { archive: 1, fetch: 1, check: 3 };

function main(): number {
  const [command, ...args] = process.argv.slice(2);
  const handler = command ? COMMANDS[command] : undefined;
  const deps = command === 'check' ? args[2] : 'same';
  if (
    !handler ||
    args.length !== ARGUMENTS[command!] ||
    (deps !== 'same' && deps !== 'changed')
  ) {
    console.error(
      'usage: image-layers.ts archive <image.tar> | fetch <image> | check <last.json> <now.json> same|changed',
    );
    return 2;
  }
  return handler(args);
}

if (import.meta.main) runCli(main);
