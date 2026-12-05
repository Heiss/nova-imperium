// The catalog of buildings, research, ships and defense. The numbers are the
// formulas of the classic game rules (rebuilt, no original code or art).
//
// Every entry lives in its own folder, src/features/<key>/entry.ts, and the
// core sees them only through the generated index (okf/architecture/
// patterns.md, sections 1 and 10; #114). An entry exports its `kind`, its
// `order` within the kind, its components and, until their own pull request,
// its other fields unchanged in `def`. Ships and defense have the components
// `unit` and `combat` since the second pull request of #114, every ship
// that flies `mobile` since the third, and the limits group (`limit`,
// `energyThreshold`) since the fourth. This file builds the tables of the
// game from them, in the order of the game (owner, 2026-11-13).
//
// The display texts are not here: each entry has them in its own
// src/features/<key>/texts.de.ts, read through `text(key)` of text.ts
// (owner, 2026-11-13, #113). The missions are not catalog entries: their
// rules and names live in src/features/missions/<m>/ and `MISSION` in
// missions.ts (owner, 2026-11-14, #116); it is re-exported here for the
// existing imports of the tests.
import { ENTRIES } from '../features/index.gen.ts';
import type { Combat, Fighter } from './components/combat.ts';
import type { Consumes } from './components/consumes.ts';
import type { EnergyThreshold } from './components/energy-threshold.ts';
import type { Leveled } from './components/leveled.ts';
import type { Limit } from './components/limit.ts';
import type { Locks } from './components/locks.ts';
import type { Offered } from './components/offered.ts';
import {
  DRIVE_BONUS,
  type DriveKey,
  type Mobile,
  STATIONARY,
} from './components/mobile.ts';
import { type Placement, placeable } from './components/placement.ts';
import type { Produces } from './components/produces.ts';
import type { Missile, Silo } from './components/silo.ts';
import type { Storage } from './components/storage.ts';
import type { Unit } from './components/unit.ts';
import type { Cost, Planet, Requirements, Universe } from './types.ts';

export interface BuildingDef extends Leveled {
  f: number;
  req?: Requirements;
  /** The component `energyThreshold`, under its name of version 1 until #118. */
  energy?: EnergyThreshold;
  /** Fields every level adds to its planet (Weltenschmiede, #51). */
  fields?: number;
}

export interface ResearchDef extends Leveled {
  req: Requirements;
  /** The component `energyThreshold`, under its name of version 1 until #118. */
  energy?: EnergyThreshold;
}

export { DRIVE_BONUS, type DriveKey };

interface UnitDefBase {
  cost: Cost;
  atk: number;
  sh: number;
  req: Requirements;
  rf?: Record<string, number>;
}

export interface ShipDef extends UnitDefBase, Mobile {}

export interface DefenseDef extends UnitDefBase {
  /**
   * At most one per planet, the shield domes (#50, D3): a `limit` of 1, as
   * the table had it until #118.
   */
  once?: true;
}
export type UnitDef = ShipDef | DefenseDef;

/** The fields of a building besides its `leveled` and `energyThreshold` components. */
export type BuildingFields = Omit<BuildingDef, keyof Leveled | 'energy'>;
/** The fields of a research besides its `leveled` and `energyThreshold` components. */
export type ResearchFields = Omit<ResearchDef, keyof Leveled | 'energy'>;
/** The fields of a ship besides its `unit`, `combat` and `mobile` components. */
export type ShipFields = Omit<
  ShipDef,
  keyof Unit | keyof Combat | keyof Mobile
>;
/** The fields of a defense besides its `unit`, `combat` and `limit` components. */
export type DefenseFields = Omit<
  DefenseDef,
  keyof Unit | keyof Combat | 'once'
>;

/** The production components; every entry that consumes also produces. */
interface Producing {
  produces?: Produces;
  consumes?: Consumes;
}
/** Research and defense neither produce nor consume. */
type Idle = { [K in keyof Producing]?: never };

/** What src/features/<key>/entry.ts exports, by its kind. */
type Entry =
  | (Producing & {
      kind: 'building';
      order: number;
      leveled: Required<Leveled>;
      storage?: Storage;
      energyThreshold?: EnergyThreshold;
      /** None for a building that stands on planets only (#53). */
      placement?: Placement;
      /** A building whose upgrade stops the shipyard or the research (#183). */
      locks?: Locks;
      /** A building that stores missiles (#54). */
      silo?: Silo;
      /** The round does not always offer it (#375). */
      offered?: Offered;
      def?: BuildingFields;
    })
  | (Idle & {
      kind: 'research';
      order: number;
      leveled: Leveled;
      energyThreshold?: EnergyThreshold;
      /** The round does not always offer it (#375). */
      offered?: Offered;
      def: ResearchFields;
    })
  | (Producing & {
      kind: 'ship';
      order: number;
      unit: Unit;
      combat: Combat;
      /** None for a ship that stays at its planet. */
      mobile?: Mobile;
      /** The round does not always offer it (#375). */
      offered?: Offered;
      def: ShipFields;
    })
  | (Idle & {
      kind: 'defense';
      order: number;
      unit: Unit;
      combat: Combat;
      limit?: Limit;
      /** A missile: it waits in a silo and does not fight (#54). */
      missile?: Missile;
      /** The round does not always offer it (#375). */
      offered?: Offered;
      def: DefenseFields;
    });

/** The generated index: every entry folder, sorted by key. */
const INDEX: readonly (readonly [string, Entry])[] = ENTRIES;

/** All entries by their order. */
const ALL = [...INDEX].sort(([, a], [, b]) => a.order - b.order);

/** The entries of one kind, in the order of the game. */
const ofKind = <K extends Entry['kind']>(
  kind: K,
): (readonly [string, Extract<Entry, { kind: K }>])[] =>
  ALL.filter(
    (e): e is readonly [string, Extract<Entry, { kind: K }>] =>
      e[1].kind === kind,
  );

/** A table of the game: a copy of the values of each entry of a kind. */
const table = <T, K extends Entry['kind']>(
  kind: K,
  values: (e: Extract<Entry, { kind: K }>) => object,
): Record<string, T> =>
  Object.fromEntries(
    ofKind(kind).map(([key, e]) => [key, { ...values(e) } as T]),
  );

/** A building or research as the table had it: `energyThreshold` is `energy`. */
const levels = (e: {
  leveled: Leveled;
  energyThreshold?: EnergyThreshold;
  def?: object;
}): object => ({
  ...e.leveled,
  ...(e.energyThreshold && { energy: e.energyThreshold }),
  ...e.def,
});

/**
 * The fields of a ship or defense as the tables had them before the
 * components; `easy` is no field of the tables.
 */
const pieces = (e: { unit: Unit; combat: Combat; def: object }): object => {
  const { atk, sh, rf } = e.combat;
  return { ...e.unit, atk, sh, ...(rf && { rf }), ...e.def };
};

/** A ship as the table had it: a ship without `mobile` has `STATIONARY`. */
const ship = (e: Extract<Entry, { kind: 'ship' }>): object =>
  pieces({ ...e, def: { ...(e.mobile ?? STATIONARY), ...e.def } });

/** A defense as the table had it: a `limit` of 1 is `once: true`. */
const defense = (e: Extract<Entry, { kind: 'defense' }>): object =>
  pieces({
    ...e,
    def: { ...e.def, ...(e.limit?.perPlanet === 1 && { once: true }) },
  });

export const BUILD = table<BuildingDef, 'building'>('building', levels);
export const RES = table<ResearchDef, 'research'>('research', levels);
export const SHIPS = table<ShipDef, 'ship'>('ship', ship);
export const DEF = table<DefenseDef, 'defense'>('defense', defense);

export const UNIT: Record<string, UnitDef> = { ...SHIPS, ...DEF };

export { MISSION } from './missions.ts';

/** The entries with production components, in the production order (#114). */
export const PRODUCTION = ALL.flatMap(([key, e]) =>
  e.produces
    ? [{ key, kind: e.kind, produces: e.produces, consumes: e.consumes }]
    : [],
).sort((a, b) => a.produces.order - b.produces.order);

/** The place of every entry in the order of the game (#556, 4). */
const PLACE = new Map(ALL.map(([key], i) => [key, i]));

/**
 * The entries of a set of levels or counts in the order of the game, not in
 * the order the object was built in (a database row, a JSON text): what
 * draws a random number per entry or builds the units of a battle draws and
 * builds the same way on every run (#556, 4). A key the catalog does not
 * know comes last, by its name.
 */
export const inGameOrder = <T>(
  levels: Readonly<Record<string, T>>,
): [string, T][] =>
  // By name first; the sort by place is stable, so unknown keys stay so.
  Object.keys(levels)
    .sort()
    .sort((a, b) => rankOf(a) - rankOf(b))
    .map((key) => [key, levels[key]!]);

/** The place of a key in the order of the game; an unknown one after all. */
const rankOf = (key: string): number => PLACE.get(key) ?? PLACE.size;

/**
 * The entries with the components `unit` and `combat` (ships, defense) that
 * fight in a battle, by key: every one but a missile (#54).
 */
export const FIGHTERS: Readonly<Record<string, Fighter>> = Object.fromEntries(
  ALL.flatMap(([key, e]) =>
    e.kind === 'ship' || (e.kind === 'defense' && !e.missile)
      ? [[key, { kind: e.kind, unit: e.unit, combat: e.combat }] as const]
      : [],
  ),
);

/** Whether the unit `key` fights in a battle: a ship or a defense but a missile (#54). */
export const fights = (key: string): boolean => Object.hasOwn(FIGHTERS, key);

/** The ships with a `mobile` component, by key: the ships that fly. */
export const MOBILE: Readonly<Record<string, Mobile>> = Object.fromEntries(
  ofKind('ship').flatMap(([key, e]) =>
    e.mobile ? [[key, e.mobile] as const] : [],
  ),
);

/** The defense with a `limit` component, by key: at most so many per planet. */
export const LIMIT: Readonly<Record<string, Limit>> = Object.fromEntries(
  ofKind('defense').flatMap(([key, e]) =>
    e.limit ? [[key, e.limit] as const] : [],
  ),
);

/** The buildings with a `silo` component, by key: they store missiles (#54). */
export const SILO: Readonly<Record<string, Silo>> = Object.fromEntries(
  ofKind('building').flatMap(([key, e]) =>
    e.silo ? [[key, e.silo] as const] : [],
  ),
);

/** The defense with a `missile` component, by key (#54). */
export const MISSILE: Readonly<Record<string, Missile>> = Object.fromEntries(
  ofKind('defense').flatMap(([key, e]) =>
    e.missile ? [[key, e.missile] as const] : [],
  ),
);

/** The buildings with a `locks` component, by key: their upgrade stops the shipyard or the research (#183). */
export const LOCKS: Readonly<Record<string, Locks>> = Object.fromEntries(
  ofKind('building').flatMap(([key, e]) =>
    e.locks ? [[key, e.locks] as const] : [],
  ),
);

/** The buildings with a `placement` component, by key (#53). */
export const PLACEMENT: Readonly<Record<string, Placement>> =
  Object.fromEntries(
    ofKind('building').flatMap(([key, e]) =>
      e.placement ? [[key, e.placement] as const] : [],
    ),
  );

/** The rule of every entry the round does not always offer, by key (#375). */
const OFFERED: ReadonlyMap<string, Offered> = new Map(
  ALL.flatMap(([name, entry]) =>
    entry.offered ? [[name, entry.offered] as const] : [],
  ),
);

/**
 * Whether the round of the universe offers a catalog entry (#375): the one
 * rule of the lists, the checks, the hints and the Lexicanum. An entry
 * without a rule, and a key that is no entry, is offered.
 */
export const entryOffered = (name: string, universe: Universe): boolean =>
  OFFERED.get(name)?.(universe) ?? true;

/** The entries with a `storage` component. */
export const STORAGE = ofKind('building').flatMap(([key, e]) =>
  e.storage ? [{ key, storage: e.storage }] : [],
);

/** Producers whose share the player sets on the resources page, in the production order. */
export const PRODUCERS: readonly string[] = PRODUCTION.map((e) => e.key);

export const isShip = (key: string): boolean => Object.hasOwn(SHIPS, key);
export const isDefense = (key: string): boolean => Object.hasOwn(DEF, key);

/** Whether a building can be built on a place of the kind: a planet or a moon (#53). */
export const buildable = (key: string, kind: Planet['kind']): boolean =>
  placeable(Object.hasOwn(PLACEMENT, key) ? PLACEMENT[key] : undefined, kind);

/** Ships that can be sent: those with `mobile`; the Sonnenreliquiar stays at its planet. */
export const canFly = (key: string): boolean => Object.hasOwn(MOBILE, key);
