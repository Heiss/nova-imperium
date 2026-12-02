// The client's SDK (#560; owner, 2026-12-01): every file of
// src/server/http/contracts that exports `contracts` is a group of routes,
// and src/client/sdk.gen.ts (not checked in, .gitignore) holds one function
// per route, `sdk(endpoints(api)).<group>.<route>(input)` over the transport
// it is handed (src/client/logic/sdk.ts). The
// file imports the contracts with `import type` only, so the client gets
// their types and none of zod; the method and the path of each route are
// read here, by importing the contracts, and written into the file.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { HEADER, write } from './gen-write.ts';

/** Where the contracts are, and the SDK made of them. */
export const CONTRACTS_DIR = 'src/server/http/contracts';
export const SDK_FILE = 'src/client/sdk.gen.ts';

/** The fixed name under which a file exports its group of contracts. */
const CONTRACTS_EXPORT = /^export const contracts\b/m;

/** One route of a group, as the SDK names and calls it. */
export interface SdkRoute {
  name: string;
  method: string;
  path: string;
}

/** The contracts of one file: the group of the SDK. */
export interface SdkGroup {
  /** The file in the folder of the contracts. */
  file: string;
  routes: SdkRoute[];
}

/** The name of a group in the SDK: the file's name in camel case. */
export const groupName = (file: string): string =>
  file
    .replace(/\.ts$/, '')
    .replace(/[-/]([a-z0-9])/g, (_, c: string) => c.toUpperCase());

/** The files of the folder that export `contracts`, sorted. */
export function scanContracts(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .filter((f) => CONTRACTS_EXPORT.test(readFileSync(join(dir, f), 'utf8')))
    .sort();
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

/** The method and the path of a contract; an error for anything else. */
export function routeOf(file: string, name: string, value: unknown): SdkRoute {
  const method = isRecord(value) ? value.method : undefined;
  const path = isRecord(value) ? value.path : undefined;
  if (
    (method !== 'GET' && method !== 'POST') ||
    typeof path !== 'string' ||
    !path.startsWith('/api/')
  )
    throw new Error(`${file}: contracts.${name} is no contract.`);
  return { name, method, path };
}

/** The routes of the module of one file, sorted by name. */
export function routesOf(file: string, module: unknown): SdkRoute[] {
  const contracts = isRecord(module) ? module.contracts : undefined;
  if (!isRecord(contracts))
    throw new Error(`${file}: \`contracts\` is no object.`);
  return Object.keys(contracts)
    .sort()
    .map((name) => routeOf(file, name, contracts[name]));
}

/** The groups of the folder, each with its routes, read from the contracts. */
export async function loadGroups(dir: string): Promise<SdkGroup[]> {
  const groups: SdkGroup[] = [];
  for (const file of scanContracts(dir)) {
    const module: unknown = await import(
      pathToFileURL(resolve(dir, file)).href
    );
    groups.push({ file, routes: routesOf(file, module) });
  }
  return groups;
}

/** The source of the SDK: the imports of the contracts, one function per route. */
export function renderSdk(groups: SdkGroup[], from: string): string {
  const imports = groups
    .map(
      (g) =>
        `import type { contracts as ${groupName(g.file)} } from '${from}/${g.file}';\n`,
    )
    .join('');
  const rows = groups
    .map((g) => {
      const fns = g.routes
        .map(
          (r) =>
            `      ${r.name}: endpoint<(typeof ${groupName(g.file)})['${r.name}']>(\n        '${r.method}',\n        '${r.path}',\n      ),\n`,
        )
        .join('');
      return `    ${groupName(g.file)}: {\n${fns}    },\n`;
    })
    .join('');
  return [
    HEADER,
    `${imports}import type { EndpointMaker } from './logic/sdk.ts';\n`,
    `/** The functions of the routes over a transport (endpoints of logic/sdk.ts). */\nexport const sdk = (endpoint: EndpointMaker) =>\n  ({\n${rows}  }) as const;\n`,
  ].join('\n');
}

/** The import path of the folder of the contracts from the SDK's folder. */
export const importPath = (dir: string, out: string): string =>
  relative(dirname(out), dir).split(sep).join('/');

/** Writes the SDK when it changed; true if it did. */
export async function generateSdk(dir: string, out: string): Promise<boolean> {
  return write(out, renderSdk(await loadGroups(dir), importPath(dir, out)));
}
