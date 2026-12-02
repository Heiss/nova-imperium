// The coverage of the OS libraries of the runtime image (#594 part 4b2). The
// image is `scratch`: it has no dpkg database and no /etc/os-release, so
// Trivy finds no hole in the Debian packages whose libraries it carries. The
// `sbom` stage of the Dockerfile records which package owns each library
// (`shipped-files.txt`: file, package and version, separated by tabs) and
// holds a dpkg database of exactly these packages; Trivy makes the SBOM of
// it and the gate scans the SBOM. This script closes the gap between the
// three: it fails when
//   - a library of the image has no owner record (a new library came in that
//     the scan would not see),
//   - an owner record names a file that is not in the image,
//   - an owner is missing from the SBOM, or
//   - the SBOM names no operating system (Trivy then reports nothing).
//
//   node scripts/os-coverage.ts <shipped-files.txt> <image-files.txt> <sbom.cdx.json>
//   node scripts/os-coverage.ts --sbom-only <sbom.cdx.json>   the release scan,
//        which has no file list of the image: an OS and packages in the SBOM
//
// `image-files.txt` is `docker export <container> | tar -t`.
import { readFileSync } from 'node:fs';
import { runCli } from './cli.ts';

export interface Shipped {
  file: string;
  pkg: string;
  version: string;
}

const LIBRARY_DIRS = ['lib/', 'lib64/', 'usr/lib/', 'usr/lib64/'];

/** A path as `tar -t` lists it: no leading `./` or `/`. */
const plain = (path: string): string => path.replace(/^(\.?\/)+/, '');

/** The owner records: `file<TAB>package<TAB>version` per line. */
export function parseShipped(text: string): Shipped[] {
  const records: Shipped[] = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    const [file, pkg, version, ...rest] = line.split('\t');
    if (!file || !pkg || !version || rest.length > 0)
      throw new Error(
        `Owner record ${records.length + 1} has no file, package and version separated by tabs: ${line}`,
      );
    records.push({ file: plain(file), pkg, version });
  }
  return records;
}

/** The files of the image under a library folder, directories left out. */
export function imageLibraries(list: string): string[] {
  return list
    .split('\n')
    .map(plain)
    .filter(
      (path) =>
        path !== '' &&
        !path.endsWith('/') &&
        LIBRARY_DIRS.some((dir) => path.startsWith(dir)),
    );
}

interface Sbom {
  components?: { type?: string; name?: string; version?: string }[];
}

const withoutEpoch = (version: string): string => version.replace(/^\d+:/, '');
const key = (pkg: string, version: string): string =>
  `${pkg} ${withoutEpoch(version)}`;

/** The packages of a CycloneDX SBOM as `name version`, and whether it names an OS. */
export function sbomPackages(sbom: Sbom): { packages: string[]; os: boolean } {
  const components = sbom.components ?? [];
  return {
    packages: components
      .filter((c) => c.type !== 'operating-system' && c.name && c.version)
      .map((c) => key(c.name!, c.version!)),
    os: components.some((c) => c.type === 'operating-system'),
  };
}

const NO_OS =
  'The SBOM names no operating system, so Trivy would find no hole in the Debian packages.';

/** What an SBOM alone must hold, for a scan that has no image to compare with. */
export function sbomProblems(sbom: Sbom): string[] {
  const { packages, os } = sbomPackages(sbom);
  return [
    ...(packages.length === 0 ? ['The SBOM holds no package.'] : []),
    ...(os ? [] : [NO_OS]),
  ];
}

/** The libraries of the image without an owner record, and the records without a file. */
function ownerProblems(shipped: Shipped[], imageList: string): string[] {
  const libraries = imageLibraries(imageList);
  const owned = new Set(shipped.map((s) => s.file));
  const inImage = new Set(imageList.split('\n').map(plain));
  return [
    ...(libraries.length === 0
      ? [
          'The image holds no library: the list of its files is wrong or the build changed.',
        ]
      : []),
    ...libraries
      .filter((library) => !owned.has(library))
      .map(
        (library) =>
          `The library ${library} of the image has no Debian package as owner.`,
      ),
    ...shipped
      .filter((s) => !inImage.has(s.file))
      .map(
        (s) =>
          `The owner record for ${s.file} names a file that is not in the image.`,
      ),
  ];
}

/** Every gap between the owner records, the image and the SBOM. */
export function coverageProblems(
  shippedText: string,
  imageList: string,
  sbom: Sbom,
): string[] {
  const shipped = parseShipped(shippedText);
  const held = new Set(sbomPackages(sbom).packages);
  return [
    ...ownerProblems(shipped, imageList),
    ...shipped
      .filter((s) => !held.has(key(s.pkg, s.version)))
      .map(
        (s) =>
          `The SBOM does not hold ${s.pkg} ${s.version} (owner of ${s.file}).`,
      ),
    ...(sbomPackages(sbom).os ? [] : [NO_OS]),
  ];
}

const readSbom = (file: string): Sbom =>
  JSON.parse(readFileSync(file, 'utf8')) as Sbom;

/** Prints the problems; the exit code is 0 for none. */
function report(problems: string[], ok: string): number {
  for (const p of problems) console.error(`- ${p}`);
  if (problems.length === 0) console.log(ok);
  return problems.length === 0 ? 0 : 1;
}

function main(): number {
  const [first, second, third] = process.argv.slice(2);
  if (first === '--sbom-only' && second)
    return report(
      sbomProblems(readSbom(second)),
      'The SBOM names an OS and packages.',
    );
  if (first === '--sbom-only' || !first || !second || !third) {
    console.error(
      'Usage: os-coverage.ts <shipped-files.txt> <image-files.txt> <sbom.cdx.json>\n       os-coverage.ts --sbom-only <sbom.cdx.json>',
    );
    return 1;
  }
  return report(
    coverageProblems(
      readFileSync(first, 'utf8'),
      readFileSync(second, 'utf8'),
      readSbom(third),
    ),
    'Every library of the image has an owner in the SBOM.',
  );
}

if (import.meta.main) runCli(main);
