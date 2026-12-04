// The states of the players of the compare before and after the upgrade
// (#653, layer 2): the last release writes a database, a copy of it is opened
// by the code under test, which migrates it; both read every player's state at
// the same fixed time.
import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { vi } from 'vitest';
import type { Json } from './diff.ts';
import { contextOf, stateOf, type Closable, type Engine } from './engine.ts';
import { SCENARIOS, seedPlayers } from './seeds.ts';

/** The fixed time of the compare: 2026-12-01 12:00 UTC. */
const FIXED_TIME = Date.UTC(2026, 11, 1, 12, 0, 0);

/** The state of every player, by name. */
type States = Record<string, Json>;

function open(
  engine: Engine,
  file: string,
): Closable & Record<string, unknown> {
  const { database, store } = engine.modules;
  return new store.Store(database.openDatabase(file)) as Closable &
    Record<string, unknown>;
}

function read(engine: Engine, file: string): States {
  const store = open(engine, file);
  try {
    const context = contextOf(engine, store, FIXED_TIME);
    return Object.fromEntries(
      SCENARIOS.map((scenario) => [
        scenario.name,
        stateOf(engine, context, scenario.name),
      ]),
    );
  } finally {
    (store.db as Closable).close();
  }
}

export interface Upgrade {
  before: States;
  after: States;
}

/**
 * The old release writes the players into a database in `folder`; the state is
 * read by the old code, then by the new code on a copy that it migrates.
 */
export async function upgradeStates(
  older: Engine,
  newer: Engine,
  folder: string,
): Promise<Upgrade> {
  mkdirSync(folder, { recursive: true });
  const oldFile = path.join(folder, 'old.sqlite');
  const newFile = path.join(folder, 'new.sqlite');
  // The seed parts read the real clock; fixed, the two reads see the same time.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(FIXED_TIME);
  try {
    const store = open(older, oldFile);
    try {
      await seedPlayers(older, store, FIXED_TIME);
    } finally {
      (store.db as Closable).close();
    }
    const before = read(older, oldFile);
    copyFileSync(oldFile, newFile);
    return { before, after: read(newer, newFile) };
  } finally {
    vi.useRealTimers();
  }
}
