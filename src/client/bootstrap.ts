// Starts the page (#614): walks the generated list of the start parts by
// their order (parts.gen.ts), each module declaring its own as `clientPart`
// (part.ts). The order of today, kept: 10 ui, 20 errors, 30 session, 40
// maintenance, 50 dispatch, 60 routing, 70 links, 80 clock, 90 boot (last).
import type { ClientPart, ClientParts } from './part.ts';
import { CLIENT_PARTS } from './parts.gen.ts';

/** The modules as the generated list gives them: `[path in src/client, clientPart]`. */
type Listed = readonly (readonly [string, ClientParts])[];

const fileOf = (name: string): string => `src/client/${name}.ts`;

/**
 * The parts of all `modules` by ascending order. A name or an order number
 * used twice stops the start with both files named, so no part silently
 * takes the place of another.
 */
export function assembleParts(modules: Listed): readonly ClientPart[] {
  const orders = new Map<number, string>();
  const names = new Map<string, string>();
  const parts: ClientPart[] = [];
  for (const [module, declared] of modules)
    for (const part of Array.isArray(declared) ? declared : [declared]) {
      claimPart('order', orders, part.order, module);
      claimPart('name', names, part.name, module);
      parts.push(part);
    }
  return parts.toSorted((first, second) => first.order - second.order);
}

function claimPart<Value>(
  what: string,
  owners: Map<Value, string>,
  value: Value,
  module: string,
): void {
  const owner = owners.get(value);
  if (owner !== undefined)
    throw new Error(
      `The start part ${what} ${String(value)} is used by ${fileOf(owner)} and ${fileOf(module)}.`,
    );
  owners.set(value, module);
}

/** The start parts of the page, in order. */
export const PARTS = assembleParts(CLIENT_PARTS);

/** Starts every part in order. */
export function startClient(parts: readonly ClientPart[] = PARTS): void {
  for (const part of parts) part.start();
}
