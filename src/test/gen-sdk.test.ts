// The generator of the client's SDK (#560): the groups of the contracts, the
// method and path of each route read from them, and the file written of them.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  CONTRACTS_DIR,
  generateSdk,
  groupName,
  importPath,
  loadGroups,
  renderSdk,
  routeOf,
  routesOf,
  scanContracts,
  SDK_FILE,
} from '../../scripts/gen-sdk.ts';
import { HEADER } from '../../scripts/gen-write.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

/** A folder of contracts, plain objects: the generator reads only method and path. */
function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'gen-sdk-'));
  made.push(dir);
  for (const [name, text] of Object.entries(files))
    writeFileSync(path.join(dir, name), text);
  return dir;
}

const CONTRACTS = (routes: string) =>
  `export const contracts = {\n${routes}\n};\n`;

describe('the generator of the SDK (#560)', () => {
  it('names a group after its file, in camel case', () => {
    expect(groupName('playtime.ts')).toBe('playtime');
    expect(groupName('error-reports.ts')).toBe('errorReports');
    expect(groupName('push-2fa.ts')).toBe('push2fa');
  });

  it('finds the files that export `contracts`, sorted, without tests', () => {
    const dir = folder({
      'b.ts': CONTRACTS(''),
      'a.ts': CONTRACTS(''),
      'contract.ts': 'export const contract = 1;\n',
      'c.test.ts': CONTRACTS(''),
      'd.md': CONTRACTS(''),
      'e.ts': `// export const contracts\nexport const x = 1;\n`,
    });
    expect(scanContracts(dir)).toEqual(['a.ts', 'b.ts']);
  });

  it('reads the method and the path of a contract', () => {
    expect(routeOf('f.ts', 'r', { method: 'GET', path: '/api/r' })).toEqual({
      name: 'r',
      method: 'GET',
      path: '/api/r',
    });
    expect(
      routeOf('f.ts', 'w', { method: 'POST', path: '/api/w' }).method,
    ).toBe('POST');
  });

  it('refuses what is no contract, naming the file and the route', () => {
    const bad = [
      null,
      'GET /api/r',
      { method: 'PUT', path: '/api/r' },
      { method: 'GET', path: '/healthz' },
      { method: 'GET', path: 7 },
      { path: '/api/r' },
    ];
    for (const value of bad)
      expect(() => routeOf('f.ts', 'r', value)).toThrow(
        'f.ts: contracts.r is no contract.',
      );
  });

  it('lists the routes of a module sorted by name, and refuses a module without contracts', () => {
    const contracts = {
      b: { method: 'POST', path: '/api/b' },
      a: { method: 'GET', path: '/api/a' },
    };
    expect(routesOf('f.ts', { contracts }).map((r) => r.name)).toEqual([
      'a',
      'b',
    ]);
    for (const module of [null, {}, { contracts: 'x' }])
      expect(() => routesOf('f.ts', module)).toThrow(
        'f.ts: `contracts` is no object.',
      );
  });

  it('renders one typed function per route over the transport', () => {
    const source = renderSdk(
      [
        {
          file: 'error-reports.ts',
          routes: [{ name: 'send', method: 'POST', path: '/api/report' }],
        },
        {
          file: 'playtime.ts',
          routes: [
            { name: 'ownActivity', method: 'GET', path: '/api/own-activity' },
          ],
        },
      ],
      '../server/http/contracts',
    );
    expect(source).toBe(
      [
        HEADER,
        "import type { contracts as errorReports } from '../server/http/contracts/error-reports.ts';\n" +
          "import type { contracts as playtime } from '../server/http/contracts/playtime.ts';\n" +
          "import type { EndpointMaker } from './logic/sdk.ts';\n",
        '/** The functions of the routes over a transport (endpoints of logic/sdk.ts). */\n' +
          'export const sdk = (endpoint: EndpointMaker) =>\n' +
          '  ({\n' +
          '    errorReports: {\n' +
          "      send: endpoint<(typeof errorReports)['send']>(\n" +
          "        'POST',\n" +
          "        '/api/report',\n" +
          '      ),\n' +
          '    },\n' +
          '    playtime: {\n' +
          "      ownActivity: endpoint<(typeof playtime)['ownActivity']>(\n" +
          "        'GET',\n" +
          "        '/api/own-activity',\n" +
          '      ),\n' +
          '    },\n' +
          '  }) as const;\n',
      ].join('\n'),
    );
  });

  it('imports the contracts relative to the SDK, with slashes', () => {
    expect(importPath(CONTRACTS_DIR, SDK_FILE)).toBe(
      '../server/http/contracts',
    );
    expect(importPath('a/b', 'a/c/sdk.ts')).toBe('../b');
  });

  it('loads the routes of the contracts and writes the SDK once', async () => {
    const dir = folder({
      'one.ts': CONTRACTS("  get: { method: 'GET', path: '/api/one' },"),
    });
    expect(await loadGroups(dir)).toEqual([
      {
        file: 'one.ts',
        routes: [{ name: 'get', method: 'GET', path: '/api/one' }],
      },
    ]);
    const out = path.join(
      mkdtempSync(path.join(tmpdir(), 'sdk-')),
      'x',
      'sdk.gen.ts',
    );
    made.push(path.dirname(path.dirname(out)));
    expect(await generateSdk(dir, out)).toBe(true);
    expect(readFileSync(out, 'utf8')).toContain("'/api/one'");
    expect(await generateSdk(dir, out)).toBe(false);
  });

  it('fails on a module whose contracts are broken', async () => {
    const dir = folder({
      'bad.ts': CONTRACTS("  r: { method: 'GET', path: 'api/r' },"),
    });
    await expect(loadGroups(dir)).rejects.toThrow(
      'bad.ts: contracts.r is no contract.',
    );
  });
});
