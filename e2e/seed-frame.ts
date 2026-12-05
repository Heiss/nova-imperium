// The frame of the seed command (#324, #483): loads every file of `e2e/seed/`,
// runs the parts by `order` in one transaction and refuses a field that no
// part lists. `e2e/seed.ts` runs it in a process of its own for the mail
// server; the E2E helpers run it in the process of the Playwright worker
// (e2e/in-process.ts), which saves the process start of every `seed()`.
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Store } from '../src/server/db/store.ts';
import { SCORES_REVISION } from '../src/server/game/scores.ts';
import { AREA_SYSTEMS, inArea, readLedger } from './ledger.ts';
import {
  HOME_SAVED_AT,
  type SeedData,
  type SeedPart,
} from './seed/lib/types.ts';

/** The parts of `e2e/seed/`, sorted by `order`. */
export async function loadParts(): Promise<SeedPart[]> {
  const folder = path.join(import.meta.dirname, 'seed');
  const parts: SeedPart[] = [];
  for (const file of readdirSync(folder)
    .filter((file) => file.endsWith('.ts'))
    .sort()) {
    const loaded = (await import(
      pathToFileURL(path.join(folder, file)).href
    )) as {
      part?: SeedPart;
    };
    if (!loaded.part) throw new Error(`e2e/seed/${file} exports no \`part\``);
    parts.push(loaded.part);
  }
  return parts.sort((left, right) => left.order - right.order);
}

/**
 * Loads what the parts need for the call <call>, before it is applied (the
 * module of a part that only some calls use, `prepare` of `lib/types.ts`).
 */
export async function prepareParts(
  parts: readonly SeedPart[],
  call: SeedData,
): Promise<void> {
  for (const part of parts)
    if (part.fields.some((field) => field in call)) await part.prepare?.(call);
}

/** Runs the seed call <call> on <store> with the <parts> (prepared). */
export function applySeed(
  store: Store,
  call: SeedData,
  parts: readonly SeedPart[],
): void {
  const known = new Set([
    'name',
    'area',
    ...parts.flatMap((part) => part.fields),
  ]);
  for (const field of Object.keys(call))
    if (!known.has(field))
      throw new Error(
        `no part of e2e/seed/ handles the field "${field}" (known: ${[...known].sort().join(', ')})`,
      );

  // What the helpers handed out (e2e/own-data.ts, #302): the player must be
  // one of theirs, and the planets of the player must lie in the area of the
  // test, which the helper `seed` names in `area`.
  const ledger = readLedger();
  if (
    !ledger.some((entry) => entry.kind === 'name' && entry.name === call.name)
  )
    throw new Error(
      `The player "${call.name}" was not handed out by uniqueName() (e2e/own-data.ts): every test makes its own players.`,
    );
  const area = call.area
    ? ledger.find(
        (entry) =>
          entry.kind === 'area' &&
          entry.n === call.area.n &&
          entry.g === call.area.g &&
          entry.s === call.area.s,
      )
    : undefined;
  if (call.area && !area)
    throw new Error(
      `The area ${JSON.stringify(call.area)} was not handed out by ownArea() (e2e/own-data.ts).`,
    );

  const user = store.userByName(call.name);
  if (!user) throw new Error(`no player ${call.name}`);
  const planet = store.planetOfUser(user.id)!;
  const seed = { store, d: call, user, planet, home: { ...planet } };

  /** The running server computes the points again at its next reader (#405). */
  function staleScores(): void {
    const revision = store.repos.admin.setting(SCORES_REVISION) ?? 0;
    store.repos.admin.putSettings([[SCORES_REVISION, revision + 1]]);
  }

  store.tx(() => {
    let saved = false;
    for (const part of parts) {
      if (!saved && part.order >= HOME_SAVED_AT) {
        store.savePlanet(seed.home);
        saved = true;
      }
      part.apply(seed);
    }
    if (!saved) store.savePlanet(seed.home);
    staleScores();
    for (const owned of area ? store.repos.planets.ofOwner(user.id) : [])
      if (area?.kind === 'area' && !inArea(area, owned))
        throw new Error(
          `The ${owned.kind} "${owned.name}" of ${call.name} lies at [${owned.g}:${owned.s}:${owned.p}], outside the area of this test, the systems ${area.s} to ${area.s + AREA_SYSTEMS - 1} of galaxy ${area.g}: take positions from ownArea() (e2e/own-data.ts), and register players with register() so that they start in it.`,
        );
  });
}
