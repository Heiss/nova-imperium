// The rules that hold for every server feature (#326). The test names no
// feature and no count: a feature adds its actions and its part of the state in
// its own module (`serverFeature`), and each feature tests its own behaviour in
// its own test. The functions that put the tables together are tested here too.
import { describe, expect, it } from 'vitest';
import { ROUND_SETTINGS, switchOn } from '../../core/round.ts';
import { SERVER_FEATURES } from '../features.gen.ts';
import { addPlanet, addUser, testCtx } from '../test-helpers.ts';
import {
  assembleActions,
  assembleState,
  gatedBy,
  type Listed,
} from './assemble.ts';
import {
  ACTIONS,
  ADMIN_ACTIONS,
  GUILD_ACTIONS,
  runAction,
} from './dispatch.ts';
import type { FeatureSwitch, ServerFeature, StatePart } from './feature.ts';

/** The switches of a feature as a list (#579). */
const listOf = (feature: ServerFeature): readonly FeatureSwitch[] =>
  feature.switch === undefined
    ? []
    : 'name' in feature.switch
      ? [feature.switch]
      : feature.switch;

/** The switch that gates the action `type` of a feature, if any. */
const switchOf = (
  feature: ServerFeature,
  type: string,
): FeatureSwitch | undefined =>
  listOf(feature).find(
    (one) => !one.actions || one.actions.includes(type as never),
  );
import { GUILDS_OFF, roundRules } from './round.ts';
import { STATE_PARTS, stateFor } from './state.ts';

const features: Listed = SERVER_FEATURES;
const GROUPS = ['actions', 'adminActions'] as const;
const MEMBERS = [...GROUPS, 'state', 'switch'];
const PLAIN = /^[a-z][a-zA-Z0-9]*$/;

/** The action names of one group of every feature. */
const namesOf = (group: (typeof GROUPS)[number]): string[] =>
  features.flatMap(([, feature]) => Object.keys(feature[group] ?? {}));

describe('the list of the server features', () => {
  it('names each module once, by its path in src/server', () => {
    const names = features.map(([name]) => name);
    expect(names.length).toBeGreaterThan(0);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z][a-z0-9/-]*$/);
  });

  it('exports only the known members, at least one', () => {
    for (const [name, feature] of features) {
      const members = Object.keys(feature);
      expect(members.length, name).toBeGreaterThan(0);
      for (const member of members)
        expect(MEMBERS, `${name}: ${member}`).toContain(member);
    }
  });

  it('gives every action a plain name and a function', () => {
    for (const [name, feature] of features)
      for (const group of GROUPS)
        for (const [type, action] of Object.entries(feature[group] ?? {})) {
          expect(type, `${name}: ${type}`).toMatch(PLAIN);
          expect(typeof action, `${name}: ${type}`).toBe('function');
        }
  });

  it('defines no action name twice, not even in another group', () => {
    const all = GROUPS.flatMap(namesOf);
    expect(all.length).toBeGreaterThan(0);
    expect(new Set(all).size).toBe(all.length);
    expect(() => assembleActions({}, features)).not.toThrow();
  });

  it('puts every action into the table of dispatch.ts, in its group, behind the switch of its feature (#374, #579)', () => {
    const { gates } = assembleActions({}, features);
    for (const [name, feature] of features)
      for (const type of Object.keys(feature.actions ?? {})) {
        expect(Object.hasOwn(ACTIONS, type), type).toBe(true);
        expect(ADMIN_ACTIONS.has(type), type).toBe(false);
        expect(gates.get(type)?.off, `${name}: ${type}`).toBe(
          switchOf(feature, type)?.off,
        );
      }
    expect([...ADMIN_ACTIONS].sort()).toEqual(namesOf('adminActions').sort());
    for (const type of ADMIN_ACTIONS)
      expect(Object.hasOwn(ACTIONS, type), type).toBe(true);
    // The guild actions are exactly those behind the switch of guilds.
    const guild = [...gates.keys()].filter(
      (t) => gates.get(t)!.off === GUILDS_OFF,
    );
    expect(guild.length).toBeGreaterThan(0);
    expect([...GUILD_ACTIONS].sort()).toEqual(guild.sort());
  });

  it('refuses every action of a switch that is off with its refusal, and keeps the state of the feature (#579)', () => {
    const switched = features.filter(([, f]) => f.switch !== undefined);
    expect(switched.length).toBeGreaterThan(0);
    for (const [name, feature] of switched)
      for (const one of listOf(feature)) expectOff(name, feature, one);
  });

  it('gives every part a number, plain keys and a build function', () => {
    for (const [name, feature] of features) {
      if (!feature.state) continue;
      const { order, keys, build } = feature.state;
      expect(Number.isInteger(order) && order > 0, name).toBe(true);
      expect(keys.length, name).toBeGreaterThan(0);
      for (const key of keys) expect(key, `${name}: ${key}`).toMatch(PLAIN);
      expect(typeof build, name).toBe('function');
    }
  });

  it('defines no state key and no number twice, and puts the parts in the order of their numbers', () => {
    expect(() => assembleState([], features)).not.toThrow();
    const orders = STATE_PARTS.map((part) => part.order);
    expect(orders).toEqual([...new Set(orders)].sort((a, b) => a - b));
    const keys = STATE_PARTS.flatMap((part) => part.keys);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('builds exactly the keys the parts declare, in the order of the parts', () => {
    const ctx = testCtx();
    const anna = addUser(ctx, 'Anna');
    const admin = addUser(ctx, 'Admin', { admin: true });
    addPlanet(ctx, anna.id);
    addPlanet(ctx, admin.id, { s: 2 });
    const declared = STATE_PARTS.flatMap((part) => part.keys);
    expect(Object.keys(stateFor(ctx, anna))).toEqual(declared);
    expect(Object.keys(stateFor(ctx, admin))).toEqual(declared);
  });

  it('builds the same keys for a player without a planet', () => {
    const ctx = testCtx();
    const declared = STATE_PARTS.flatMap((part) => part.keys);
    expect(Object.keys(stateFor(ctx, addUser(ctx, 'Cora')))).toEqual(declared);
  });

  it('keeps the lock screen of the vacation mode to declared keys, in their order', () => {
    const ctx = testCtx();
    const vac = addUser(ctx, 'Vera', { vacation: 5 });
    addPlanet(ctx, vac.id);
    const declared = STATE_PARTS.flatMap((part) => part.keys);
    const locked = Object.keys(stateFor(ctx, vac));
    expect(locked.length).toBeGreaterThan(0);
    expect(locked.length).toBeLessThan(declared.length);
    // A subsequence: every key of the lock screen is declared, none moves.
    expect(declared.filter((key) => locked.includes(key))).toEqual(locked);
  });
});

/** A world with Anna where the switch <name> of the round is off, or has `value` (1: on, also for a switch that is off by default, #747). */
function worldOff(name?: string, value = 0) {
  const ctx = testCtx();
  const anna = addUser(ctx, 'Anna');
  addPlanet(ctx, anna.id);
  const setting = ROUND_SETTINGS.find((x) => x.name === name);
  if (setting) ctx.admin.putSettings([[setting.key, value]]);
  return { ctx, anna };
}

/**
 * The switch `one` of a feature is on by default, and off refuses its
 * actions; the state of the feature stays (owner, 2026-12-01, #579). A
 * feature that counts on a read (the day of the daily reward) counts only
 * while on, so the state of a fresh world is compared where it was not
 * empty; the features' own tests check what each keeps.
 */
function expectOff(
  name: string,
  feature: ServerFeature,
  one: FeatureSwitch,
): void {
  const on = worldOff(one.name, 1);
  expect(switchOn(roundRules(on.ctx), one.name), name).toBe(true);
  const { ctx, anna } = worldOff(one.name);
  const types = one.actions ?? Object.keys(feature.actions ?? {});
  expect(types.length, name).toBeGreaterThan(0);
  for (const type of types)
    expect(() => runAction(ctx, anna.id, { type }), type).toThrow(one.off);
  const before = stateFor(on.ctx, on.anna);
  const state = stateFor(ctx, anna);
  for (const key of feature.state?.keys ?? []) {
    expect(state, `${name}: ${key}`).toHaveProperty(key);
    // The achievements state holds today's reward: built while the switch is
    // on it writes the row of the day, built while off it only reads one (#579,
    // `storedDay`), so a fresh world has `daily: null` off. The test of
    // „rewards switched off keep progress, claims and streak“ checks the rest.
    if (key !== 'achievements')
      expect(state[key], `${name}: ${key}`).toEqual(before[key]);
  }
}

describe('the table of the actions', () => {
  const a = () => 'a';
  const b = () => 'b';
  const c = () => 'c';
  const feature = (f: ServerFeature): Listed[number] => ['game/one', f];

  it('holds the frame and the actions of every module, each in its group', () => {
    const { actions, gates, admin } = assembleActions({ build: a }, [
      feature({ actions: { send: b } }),
      [
        'game/two',
        {
          actions: { createGuild: c },
          switch: { name: 'guilds', off: 'Aus.' },
        },
      ],
      ['push-options', { adminActions: { settings: a }, actions: { pct: c } }],
      ['game/empty', {}],
    ]);
    expect(Object.keys(actions).sort()).toEqual([
      'build',
      'createGuild',
      'pct',
      'send',
      'settings',
    ]);
    expect(actions.build).toBe(a);
    expect(actions.send).toBe(b);
    expect(actions.createGuild).toBe(c);
    expect([...gates.keys()]).toEqual(['createGuild']);
    expect(gates.get('createGuild')).toMatchObject({
      off: 'Aus.',
      name: 'guilds',
    });
    expect(gates.get('createGuild')!.enabled({ guilds: false } as never)).toBe(
      false,
    );
    expect(gates.get('createGuild')!.enabled({ guilds: true } as never)).toBe(
      true,
    );
    expect([...admin]).toEqual(['settings']);
  });

  it('throws when two modules define one name, naming both files', () => {
    expect(() =>
      assembleActions({}, [
        feature({ actions: { send: a } }),
        ['push-options', { actions: { send: b } }],
      ]),
    ).toThrow(
      'action "send" is defined in src/server/game/one.ts and in src/server/push-options.ts.',
    );
  });

  it('refuses a name of the prototype of an object as an unknown action (CodeQL on #395)', () => {
    const ctx = testCtx();
    const anna = addUser(ctx, 'Anna');
    for (const type of [
      'constructor',
      'hasOwnProperty',
      '__proto__',
      'toString',
      'valueOf',
    ])
      expect(() => runAction(ctx, anna.id, { type }), type).toThrow(
        'Unbekannte Aktion.',
      );
    const { gates } = assembleActions({}, features);
    expect(gates.get('constructor')).toBeUndefined();
  });

  it('names the actions behind one switch by its refusal, and a list gates each action by its own (#374, #579)', () => {
    const { gates } = assembleActions({}, [
      [
        'game/one',
        {
          actions: { send: a },
          switch: { name: 'marketOn', off: 'Eins aus.' },
        },
      ],
      [
        'game/two',
        {
          actions: { build: b, pct: c, rename: a },
          switch: [
            { name: 'holdOn', off: 'Zwei aus.', actions: ['build', 'pct'] },
            { name: 'unionOn', off: 'Drei aus.', actions: ['rename'] },
          ],
        },
      ],
      ['game/three', { actions: { createGuild: a } }],
    ]);
    expect([...gatedBy(gates, 'Zwei aus.')].sort()).toEqual(['build', 'pct']);
    expect([...gatedBy(gates, 'Drei aus.')]).toEqual(['rename']);
    expect([...gatedBy(gates, 'Eins aus.')]).toEqual(['send']);
    expect([...gatedBy(gates, 'Keiner.')]).toEqual([]);
    expect(gates.has('createGuild')).toBe(false);
  });

  it('throws at the start for a switch name that is no switch of the round, naming the file (#579)', () => {
    expect(() =>
      assembleActions({}, [
        feature({
          actions: { send: a },
          switch: { name: 'mainLock', off: 'x' },
        }),
      ]),
    ).toThrow(
      expect.objectContaining({
        message:
          'src/server/game/one.ts: "mainLock" is no switch of the round settings (#579).',
        cause: new Error(
          '"mainLock" is no switch of the round settings (#579).',
        ),
      }),
    );
  });

  it('throws when a name is in two groups of one module, or in the frame', () => {
    expect(() =>
      assembleActions({}, [
        feature({ actions: { send: a }, adminActions: { send: b } }),
      ]),
    ).toThrow(
      'action "send" is defined in src/server/game/one.ts and in src/server/game/one.ts.',
    );
    expect(() =>
      assembleActions({ build: a }, [feature({ adminActions: { build: b } })]),
    ).toThrow(
      'action "build" is defined in src/server/game/dispatch.ts and in src/server/game/one.ts.',
    );
  });
});

describe('the parts of the state', () => {
  const part = (order: number, ...keys: string[]): StatePart => ({
    order,
    keys,
    build: () => ({}),
  });
  const feature = (state: StatePart): Listed[number] => ['game/one', { state }];

  it('puts the frame and the parts of the modules in the order of their numbers', () => {
    const frame = [part(30, 'cfg'), part(10, 'round')];
    const added = part(20, 'homePlanet', 'mainPlanet');
    expect(
      assembleState(frame, [feature(added), ['game/none', {}]]).map(
        (p) => p.keys,
      ),
    ).toEqual([['round'], ['homePlanet', 'mainPlanet'], ['cfg']]);
  });

  it('builds the part of a feature that is off as while on: it keeps its state (#579)', () => {
    const built = { ...part(20, 'a', 'b'), build: () => ({ a: 1, b: 2 }) };
    const [only] = assembleState(
      [],
      [['game/one', { state: built, switch: { name: 'guilds', off: 'Aus.' } }]],
    );
    const view = (guilds: boolean) =>
      ({ round: { guilds } }) as unknown as Parameters<StatePart['build']>[2];
    const ctx = testCtx();
    const u = addUser(ctx, 'Anna');
    expect(only!.build(ctx, u, view(true))).toEqual({ a: 1, b: 2 });
    expect(only!.build(ctx, u, view(false))).toEqual({ a: 1, b: 2 });
    expect(only!.keys).toEqual(['a', 'b']);
  });

  it('throws when a key or a number exists twice, naming both files', () => {
    expect(() =>
      assembleState([part(10, 'round')], [feature(part(20, 'round'))]),
    ).toThrow(
      'state key "round" is defined in src/server/game/state.ts and in src/server/game/one.ts.',
    );
    expect(() =>
      assembleState([part(10, 'round')], [feature(part(10, 'locks'))]),
    ).toThrow(
      'state order "10" is defined in src/server/game/state.ts and in src/server/game/one.ts.',
    );
    expect(() =>
      assembleState(
        [],
        [
          feature(part(10, 'locks')),
          ['push-options', { state: part(20, 'locks') }],
        ],
      ),
    ).toThrow(
      'state key "locks" is defined in src/server/game/one.ts and in src/server/push-options.ts.',
    );
  });
});
