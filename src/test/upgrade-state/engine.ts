// One copy of the game's server code, loaded from a folder (#653, layer 2):
// the checkout under test or the unpacked tag of the last release. Both have
// the same names for what the compare needs; each side keeps its own modules.
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Json } from './diff.ts';

/** What a part of the seed or the state needs of a database or a store. */
export interface Closable {
  close(): void;
}
/** The unit of work of one side; its shape is the one of `Ctx` in context.ts. */
export type Context = Record<string, unknown>;

/** What the context takes over: the clock, chance and the ids. */
type Over = Record<string, () => unknown>;

interface Modules {
  database: { openDatabase(file: string): Closable };
  store: { Store: new (database: Closable) => Closable };
  context: { createCtx(store: Closable, over: Over): Context };
  state: {
    stateFor(context: Context, user: unknown): Record<string, unknown>;
  };
  auth: {
    createInvitation(
      context: Context,
      config: { publicUrl: string; inviteDays: number },
      by: string | null,
      email: string,
    ): { link: string };
    register(
      context: Context,
      data: { token: string; name: string; password: string; gal: number },
    ): unknown;
  };
  scores: { SCORES_REVISION: string };
}

/** What a part gets (`e2e/seed/lib/types.ts`): the call is in its field `d`. */
export interface Seed {
  store: Closable & Record<string, unknown>;
  user: unknown;
  planet: Record<string, unknown>;
  home: Record<string, unknown>;
  [field: string]: unknown;
}
interface SeedPart {
  order: number;
  fields: readonly string[];
  apply: (seed: Seed) => void;
  prepare?: (data: Record<string, unknown>) => Promise<void>;
}

export interface Engine {
  root: string;
  modules: Modules;
  parts: SeedPart[];
}

const load = async <T>(root: string, file: string): Promise<T> =>
  (await import(pathToFileURL(path.join(root, file)).href)) as T;

/** The seed parts of `e2e/seed/` (#324) of a copy of the code, by `order`. */
async function seedParts(root: string): Promise<SeedPart[]> {
  const folder = path.join(root, 'e2e', 'seed');
  const parts: SeedPart[] = [];
  for (const file of readdirSync(folder).filter((name) => name.endsWith('.ts')))
    parts.push((await load<{ part: SeedPart }>(root, `e2e/seed/${file}`)).part);
  return parts.sort((first, second) => first.order - second.order);
}

/** The server code of the folder, ready to open a database with it. */
export async function loadEngine(root: string): Promise<Engine> {
  const server = (name: string): string => `src/server/${name}.ts`;
  return {
    root,
    modules: {
      database: await load(root, server('db/database')),
      store: await load(root, server('db/store')),
      context: await load(root, server('game/context')),
      state: await load(root, server('game/state')),
      auth: await load(root, server('auth')),
      scores: await load(root, server('game/scores')),
    },
    parts: await seedParts(root),
  };
}

/** The store of the database in `file`, which the engine migrates when it opens it. */
export function openStore(
  engine: Engine,
  file: string,
): Closable & Record<string, unknown> {
  const { database, store } = engine.modules;
  return new store.Store(database.openDatabase(file)) as Closable &
    Record<string, unknown>;
}

/** A context of the engine at a fixed time, with the ids and chance counted up. */
export function contextOf(
  engine: Engine,
  store: Closable,
  moment: number,
): Context {
  let counter = 0;
  return engine.modules.context.createCtx(
    store,
    Object.fromEntries([
      ['now', () => moment],
      ['rng', () => 0.5],
      ['id', () => `fixed${(counter++).toString().padStart(6, '0')}`],
    ]),
  );
}

/** The state of a player as the browser gets it, as plain JSON. */
export function stateOf(engine: Engine, context: Context, name: string): Json {
  const players = context.players as { byName(name: string): unknown };
  const user = players.byName(name);
  if (!user) throw new Error(`No player ${name}.`);
  return JSON.parse(
    JSON.stringify(engine.modules.state.stateFor(context, user)),
  ) as Json;
}
