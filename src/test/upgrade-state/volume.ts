// The database of the last release with its seeded players, written to a
// folder (#653, layer 3): the Compose job copies it into the volume of the old
// image, and the check of the views signs in as these players afterwards.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import {
  contextOf,
  loadEngine,
  openStore,
  stateOf,
  type Closable,
} from './engine.ts';
import { lastRelease, unpackRelease } from './release.ts';
import { SCENARIOS, SEED_PASSWORD, seedPlayers } from './seeds.ts';

/** What the check of the views needs to know of a seeded player. */
interface SeededPlayer {
  name: string;
  password: string;
  /** Home planet as the page shows it; null for a player whose state has none (on vacation). */
  planet: { name: string; position: string; resources: number[] } | null;
}

export interface Volume {
  release: string;
  /** The schema version of the database: the old image must be at it. */
  schema: number;
  players: SeededPlayer[];
}

/** The planet of a state as the page shows it: the coordinates are the keys g, s and p of the state. */
const planetOf = (state: unknown): SeededPlayer['planet'] => {
  const home = (state as { planet?: Record<string, unknown> }).planet;
  if (!home) return null;
  const read = (field: string): unknown => home[field];
  const place = ['g', 's', 'p'].map(read).join(':');
  return {
    name: String(home.name),
    position: `[${place}]`,
    resources: Object.values(read('res') as Record<string, number>),
  };
};

/**
 * Writes `nova.sqlite` of the release `version` (default: the last release)
 * with the players of the compare into `folder`, seeded at the time `moment`.
 */
export async function seedVolume(
  root: string,
  folder: string,
  version: string = lastRelease(root),
  moment: number = 0,
): Promise<Volume> {
  mkdirSync(folder, { recursive: true });
  const engine = await loadEngine(
    unpackRelease(root, version, path.join(folder, 'release')),
  );
  const store = openStore(engine, path.join(folder, 'nova.sqlite'));
  try {
    await seedPlayers(engine, store, moment);
    const context = contextOf(engine, store, moment);
    const database = store.db as Closable & {
      pragma(text: string, options: { simple: boolean }): number;
    };
    return {
      release: version,
      schema: database.pragma('user_version', { simple: true }),
      players: SCENARIOS.map((scenario) => ({
        name: scenario.name,
        password: SEED_PASSWORD,
        planet: planetOf(stateOf(engine, context, scenario.name)),
      })),
    };
  } finally {
    (store.db as Closable).close();
  }
}
