// The players of the compare (#653, layer 2): registered by the code of the
// last release and changed by the parts of its `e2e/seed/` (#324), the way the
// E2E tests make their situations. The frame `e2e/seed.ts` is not used: it
// needs the ledger of names that the E2E helpers hand out.
import {
  contextOf,
  type Closable,
  type Context,
  type Engine,
  type Seed,
} from './engine.ts';

/** One player: the fields of the seed call, as the E2E tests pass them. */
export interface Scenario {
  name: string;
  data: Record<string, unknown>;
}

const MINUTE = 60_000;

/** The calls of the seed command as the E2E tests of the tag write them, in JSON. */
const CALLS: Record<string, string> = {
  builder: `{"b":{"metal":10,"crystal":8,"solar":12,"robot":2,"yard":8,"lab":7},
    "research":{"impulse":6,"plasma":5},
    "res":{"m":50000,"c":40000,"d":30000},"ships":{"probe":12}}`,
  settler: `{"b":{"robot":2},"colony":{"name":"Outpost"},"debris":{"m":900,"c":300}}`,
  moonlit: `{"moon":{"b":{"lab":1}},"activeAgo":${5 * MINUTE}}`,
  resting: `{"vacationAgo":${60 * MINUTE}}`,
  plain: '{}',
};

export const SCENARIOS: readonly Scenario[] = Object.entries(CALLS).map(
  ([name, call]) => ({
    name,
    data: JSON.parse(call) as Record<string, unknown>,
  }),
);

/** The password of every seeded player. */
export const SEED_PASSWORD = 'upgrade-state-passphrase';

/** A player with an invitation, as the registration of the server makes one. */
function registerPlayer(
  engine: Engine,
  context: Context,
  scenario: Scenario,
): void {
  const { auth } = engine.modules;
  const { link } = auth.createInvitation(
    context,
    { publicUrl: 'http://localhost', inviteDays: 7 },
    null,
    `${scenario.name}@example.org`,
  );
  auth.register(context, {
    token: link.slice(link.indexOf('#invite=') + '#invite='.length),
    name: scenario.name,
    password: SEED_PASSWORD,
    ['gal']: 1,
  });
}

/** What the frame of `e2e/seed.ts` does after the call is read: the parts by order, in one transaction. */
function applyParts(
  engine: Engine,
  store: Seed['store'],
  context: Context,
  scenario: Scenario,
): void {
  const players = context.players as { byName(name: string): unknown };
  const user = players.byName(scenario.name) as { id: string };
  const planets = store.planetOfUser as (id: string) => Record<string, unknown>;
  const planet = planets.call(store, user.id);
  const seed: Seed = {
    store,
    ['d']: scenario.data,
    user,
    planet,
    home: { ...planet },
  };
  const savePlanet = store.savePlanet as (home: unknown) => void;
  const SAVED_AT = 50;
  const transaction = store['tx'] as (work: () => void) => void;
  transaction.call(store, () => {
    let saved = false;
    for (const part of engine.parts) {
      if (!saved && part.order >= SAVED_AT) {
        savePlanet.call(store, seed.home);
        saved = true;
      }
      part.apply(seed);
    }
    if (!saved) savePlanet.call(store, seed.home);
  });
}

/** Registers and seeds every scenario in the database of `store`, at `moment`. */
export async function seedPlayers(
  engine: Engine,
  store: Closable & Record<string, unknown>,
  moment: number,
): Promise<void> {
  const context = contextOf(engine, store, moment);
  for (const part of engine.parts)
    await part.prepare?.({
      ...Object.assign({}, ...SCENARIOS.map((each) => each.data)),
    });
  for (const scenario of SCENARIOS) {
    registerPlayer(engine, context, scenario);
    applyParts(engine, store, context, scenario);
  }
}
