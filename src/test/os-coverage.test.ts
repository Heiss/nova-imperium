// #594 part 4b2: the runtime image is `scratch`, so Trivy finds no package
// database in it. The Debian packages that own its libraries are recorded in
// the `sbom` stage of the Dockerfile; this gate fails when a library of the
// image has no owner, when an owner is missing from the SBOM, or when the
// SBOM is empty, so the coverage of the OS libraries cannot drop unseen.
import { describe, expect, it } from 'vitest';
import {
  coverageProblems,
  imageLibraries,
  parseShipped,
  sbomPackages,
  sbomProblems,
} from '../../scripts/os-coverage.ts';

const SHIPPED = [
  '/lib/x86_64-linux-gnu/libc.so.6\tlibc6\t2.41-12',
  '/lib64/ld-linux-x86-64.so.2\tlibc6\t2.41-12',
  '/lib/x86_64-linux-gnu/libstdc++.so.6\tlibstdc++6\t14.2.0-19',
].join('\n');

const IMAGE = [
  'app/',
  'app/package.json',
  'lib/',
  'lib/x86_64-linux-gnu/',
  'lib/x86_64-linux-gnu/libc.so.6',
  'lib/x86_64-linux-gnu/libstdc++.so.6',
  'lib64/',
  'lib64/ld-linux-x86-64.so.2',
  'usr/local/bin/node',
].join('\n');

const component = (name: string, version: string, type = 'library') => ({
  type,
  name,
  version,
});
const SBOM = {
  components: [
    component('debian', '13.2', 'operating-system'),
    component('libc6', '2.41-12'),
    component('libstdc++6', '14.2.0-19'),
    component('left-pad', '1.0.0'),
  ],
};

describe('os coverage of the scratch image', () => {
  it('reads the owner records, the libraries of the image and the packages of the SBOM', () => {
    expect(parseShipped(SHIPPED + '\n')).toEqual([
      {
        file: 'lib/x86_64-linux-gnu/libc.so.6',
        pkg: 'libc6',
        version: '2.41-12',
      },
      { file: 'lib64/ld-linux-x86-64.so.2', pkg: 'libc6', version: '2.41-12' },
      {
        file: 'lib/x86_64-linux-gnu/libstdc++.so.6',
        pkg: 'libstdc++6',
        version: '14.2.0-19',
      },
    ]);
    expect(imageLibraries(IMAGE)).toEqual([
      'lib/x86_64-linux-gnu/libc.so.6',
      'lib/x86_64-linux-gnu/libstdc++.so.6',
      'lib64/ld-linux-x86-64.so.2',
    ]);
    expect(sbomPackages(SBOM).os).toBe(true);
    expect(sbomPackages(SBOM).packages).toContain('libc6 2.41-12');
  });

  it('passes when every library has an owner and every owner is in the SBOM', () => {
    expect(coverageProblems(SHIPPED, IMAGE, SBOM)).toEqual([]);
  });

  it('names a library of the image that has no owner', () => {
    const image = IMAGE + '\nlib/x86_64-linux-gnu/libz.so.1';
    expect(coverageProblems(SHIPPED, image, SBOM)).toEqual([
      'The library lib/x86_64-linux-gnu/libz.so.1 of the image has no Debian package as owner.',
    ]);
  });

  it('names an owner record whose file is not in the image', () => {
    const shipped =
      SHIPPED + '\n/lib/x86_64-linux-gnu/libm.so.6\tlibc6\t2.41-12';
    expect(coverageProblems(shipped, IMAGE, SBOM)).toEqual([
      'The owner record for lib/x86_64-linux-gnu/libm.so.6 names a file that is not in the image.',
    ]);
  });

  it('names an owner that the SBOM does not hold, a different version too', () => {
    const sbom = {
      components: [
        component('debian', '13.2', 'operating-system'),
        component('libc6', '2.41-11'),
      ],
    };
    expect(coverageProblems(SHIPPED, IMAGE, sbom)).toEqual([
      'The SBOM does not hold libc6 2.41-12 (owner of lib/x86_64-linux-gnu/libc.so.6).',
      'The SBOM does not hold libc6 2.41-12 (owner of lib64/ld-linux-x86-64.so.2).',
      'The SBOM does not hold libstdc++6 14.2.0-19 (owner of lib/x86_64-linux-gnu/libstdc++.so.6).',
    ]);
  });

  it('compares versions without the epoch', () => {
    const shipped = '/lib/x86_64-linux-gnu/libc.so.6\tlibc6\t1:2.41-12';
    const sbom = {
      components: [
        component('libc6', '2.41-12'),
        component('d', '1', 'operating-system'),
      ],
    };
    const image = 'lib/x86_64-linux-gnu/libc.so.6';
    expect(coverageProblems(shipped, image, sbom)).toEqual([]);
  });

  it('fails an SBOM without the operating system, and an empty one', () => {
    const noOs = {
      components: [
        component('libc6', '2.41-12'),
        component('libstdc++6', '14.2.0-19'),
      ],
    };
    expect(coverageProblems(SHIPPED, IMAGE, noOs)).toEqual([
      'The SBOM names no operating system, so Trivy would find no hole in the Debian packages.',
    ]);
    expect(coverageProblems(SHIPPED, IMAGE, {})).toContain(
      'The SBOM names no operating system, so Trivy would find no hole in the Debian packages.',
    );
  });

  it('fails when the image has no library at all, which would let an empty list pass', () => {
    expect(coverageProblems('', 'app/\nusr/local/bin/node', SBOM)).toEqual([
      'The image holds no library: the list of its files is wrong or the build changed.',
    ]);
  });

  it('refuses a broken owner record', () => {
    expect(() => parseShipped('libc.so.6 libc6')).toThrow(
      'Owner record 1 has no file, package and version separated by tabs',
    );
  });

  it('checks an SBOM alone: an operating system and at least one package', () => {
    expect(sbomProblems(SBOM)).toEqual([]);
    expect(
      sbomProblems({
        components: [component('debian', '13', 'operating-system')],
      }),
    ).toEqual(['The SBOM holds no package.']);
    expect(
      sbomProblems({ components: [component('libc6', '2.41-12')] }),
    ).toEqual([
      'The SBOM names no operating system, so Trivy would find no hole in the Debian packages.',
    ]);
    expect(sbomProblems({})).toEqual([
      'The SBOM holds no package.',
      'The SBOM names no operating system, so Trivy would find no hole in the Debian packages.',
    ]);
  });
});
