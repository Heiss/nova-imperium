// Missions as strategies (okf/architecture/patterns.md, section 4; owner,
// 2026-11-14, #116). Every mission is a folder src/features/missions/<m>/:
// rules.ts holds its typed data and `canSend`, texts.de.ts its name, and
// arrive.server.ts what happens at the target (the server only). This module
// reads the rules from the generated index for server and browser alike: the
// order of the fleet form, the generic check of the target kind when a fleet
// is sent or arrives, and the names in `MISSION`. No other code asks for a
// mission by its name.
import { MISSIONS } from '../features/index.gen.ts';
import type { PlanetCount } from './colony-limit.ts';
import type { RoundRules } from './round.ts';
import { missionText } from './text.ts';
import type { Fleet, Levels, Mission, Planet, Resources } from './types.ts';
import { vacationProtects } from './vacation.ts';

/**
 * What a mission flies to: an own planet, a foreign one, the planet of an
 * ally (#55), any planet, a free position without a planet, a Trümmerfeld
 * (#45), which is a place of its own beside a planet at the same position
 * (#119), a foreign moon and nothing else (the Mondbruch, #95), or the
 * expedition position of a system, which is never a planet position (#93).
 * The planet of an ally is a foreign planet; whether its owner is an ally is
 * the mission's own check.
 */
export type TargetKind =
  | 'own'
  | 'foreign'
  | 'ally'
  | 'any'
  | 'free'
  | 'debris'
  | 'foreignMoon'
  | 'expedition';

/**
 * Why a fleet cannot be sent, as a code; the server turns it into today's
 * German message (src/server/game/fleet-actions.ts).
 */
export type SendError =
  | 'occupied'
  | 'locked'
  | 'noPlanet'
  | 'samePlanet'
  | 'notOwn'
  | 'ownTarget'
  | 'protected'
  | 'vacation'
  | 'noColonyShip'
  | 'colonyLimit'
  | 'probesOnly'
  | 'noSpyTech'
  | 'noDebris'
  | 'noRecycler'
  | 'noMoon'
  | 'moonTarget'
  | 'notMoon'
  | 'noWorldbreaker'
  | 'surveyLocked'
  | 'surveyProbesOnly'
  | 'notAlly'
  | 'notOffered'
  | 'holdsRefused'
  | 'holdFleets'
  | 'holdPlayers'
  | 'expeditionLocked'
  | 'expeditionSlots'
  | 'notExpedition'
  | 'expeditionSpace'
  | 'sonarShip'
  | 'sonarLocked'
  | 'sonarTaken';

/**
 * How a mission starts: as a fleet from the fleet form, or as missiles from
 * the silo, launched in the Sternenkarte (#54). Missiles take no fleet slot
 * and cannot be recalled.
 */
export type Launch = 'fleet' | 'missiles';

/** The fleet a player wants to send: its owner, its origin and its ships. */
export interface SendFleet {
  owner: string;
  /** The id of the planet it starts from. */
  from: string;
  ships: Levels;
  /** The research of the owner at the start; missing: none (the espionage technology of #175, Q1, the Vermessung of #190 and the Expedition of #93). */
  research?: Levels;
  /**
   * How many fleets of the owner fly this very mission now, out or back; a
   * mission with a limit (the expeditions, #93) reads it. Missing: none.
   */
  running?: number;
  /** The expedition slots the round adds to ⌊√level⌋ (#93); missing: none. */
  extraSlots?: number;
  /**
   * The limit of planets of the round and what the owner has against it
   * (#237); only a Landnahme asks. Missing: no limit.
   */
  colonies?(): { limit: number | null; count: PlanetCount };
}

/** What is at the target position when the fleet is sent. */
export interface SendTarget {
  /** The planet at the position, or null for a free position. */
  planet: Pick<Planet, 'id' | 'owner'> | null;
  /** Whether a Trümmerfeld lies at the position (#45). */
  debris: boolean;
  /**
   * Whether the fleet flies to the moon of the position (#53); `planet` is
   * then the moon, or null without one. Missing: the planet.
   */
  moon?: boolean;
  /**
   * Whether the position is locked after a colony there was given up
   * (#224, D2): no colonization until the lock ends. Missing: not locked.
   */
  locked?: boolean;
  /**
   * Whether the position is the expedition position of its system (#93):
   * the one after the last planet position, where no planet ever is.
   * Missing: it is not.
   */
  expedition?: boolean;
  /**
   * Whether the noob protection keeps `owner` from this player. The server
   * determines it (it needs the points of every player), and only when it is
   * asked: after the other checks of a foreign target.
   */
  protects(owner: string): boolean;
  /**
   * Whether `owner` is in vacation mode (#223): every place of such a
   * player is protected from a new mission of another player (D2, Q2).
   */
  vacation(owner: string): boolean;
  /**
   * Whether `owner` is an ally of the sender under the admin's setting of
   * the round (#55, Q2). The server determines it; only a Halten asks.
   */
  ally?(owner: string): boolean;
  /**
   * The rules of the round, for a mission that is not offered in every round
   * (#440). Missing: every mission is offered.
   */
  round?: RoundRules;
  /**
   * Whether `owner` takes no holds (#440, 230b: „Keine Wachen annehmen“).
   * The server determines it; only a Halten asks. Missing: takes them.
   */
  refusesHolds?(owner: string): boolean;
  /**
   * Whether a Sondenschiff already stands at the position or flies there
   * (#747, one per position, owner, 2026-12-04); only the Sondierung asks.
   * Missing: none does.
   */
  sonarTaken?: boolean;
  /**
   * The owners of the fleets that hold at the planet or fly there to hold,
   * one per fleet (#55); only a Halten asks.
   */
  holding?(): readonly string[];
}

/** The typed data and the send check of one mission (its rules.ts). */
export interface MissionRules {
  /** The place in the fleet form, in steps of 10; the first is preselected. */
  readonly order: number;
  readonly target: TargetKind;
  /** Whether the fleet takes the cargo the player loads. */
  readonly cargo: boolean;
  /** Whether the fleet flies back after the arrival. */
  readonly returns: boolean;
  /** Whether the fleet comes home without a report of its own. */
  readonly silent: boolean;
  /**
   * Whether its launch at a member of a guild writes an event into the chat
   * of that guild (#169 D3, „Nur beim Start“): the attack and the
   * Mondbruch (owner, 2026-11-16, #95).
   */
  readonly alertsGuild: boolean;
  /**
   * How it starts: from the silo for the missiles (#54); without it, from
   * the fleet form.
   */
  readonly launch?: Launch;
  /**
   * Whether the fleet stays at the target for a holding time the player
   * chooses, burning fuel for it, and defends it (#55): the Halten only.
   * An expedition stays too (`maxHold`), but it does not defend and burns no
   * fuel for it, so it is not a holding fleet.
   */
  readonly holds: boolean;
  /**
   * Whether the fleet founds a colony at the target, so the server counts it
   * against the limit of planets (#237): the Landnahme only. Missing: no.
   */
  readonly colonizes?: true;
  /**
   * Whether the launch is remembered as one of the player's last hostile
   * targets for the Schnellwahl of the fleet form (#292): the Sturmangriff
   * and the Auspex-Erkundung. Missing: no.
   */
  readonly remembered?: true;
  /**
   * Whether the fleet is an attack on its way, of which the card „Achtung“
   * warns the target (#189, D5): the Sturmangriff, the Mondbruch and the
   * missiles; a spy, a transport or a holding fleet is none. Missing: no.
   */
  readonly hostile?: true;
  /**
   * Whether the noob protection lapses where a fleet of a third player holds
   * (#440, owner, 2026-11-27, 281b): the Sturmangriff and the
   * Auspex-Erkundung; the Mondbruch and the missiles keep it. Missing: no.
   */
  readonly lapsesAtHold?: true;
  /**
   * The most hours the fleet stays at the target before it flies home, from
   * the research of its owner and the hours per level of the round, which the
   * player chooses at the send (the expeditions, #93). Without it the fleet
   * does not stay this way.
   */
  readonly maxStay?: (research: Levels, hoursPerLevel: number) => number;
  /**
   * The switch of the round that offers the mission (#440: „Wache stellen“;
   * owner, 2026-12-01, #579): its name in the round settings and the
   * refusal of a launch while it is off, in the words of the mission.
   * Missing: always offered. A module exports it as `switch`.
   */
  readonly switch?: {
    readonly name: string;
    readonly off: string;
    /**
     * Whether it is on in a round: the `isOn` of its `switchSetting`, given
     * by the mission, so the core of the missions imports no registry.
     */
    readonly isOn: (round: RoundRules) => boolean;
  };
  /**
   * The refusal of a launch without ships when it is not the general
   * „no ships“: the Auspex-Erkundung names the probes, as the Sternenkarte
   * does (F12, owner 2026-11-21; `startError`, fleet-checks.ts). Missing:
   * the general one.
   */
  readonly withoutShips?: 'noProbes';
  /**
   * What the server loads into the fleet from the planet besides the ships
   * and the cargo the player picks (#747): the probes in the hold and the
   * Promethium in the tank of a Sondenschiff. Missing: nothing.
   */
  readonly load?: { readonly ships: Levels; readonly cargo: Resources };
  /**
   * The hours the fleet stands at the target from its research, a time
   * of its own that is not chosen and needs no fuel (#747, the Sondenschiff).
   * Missing: it does not stand.
   */
  readonly station?: (research: Levels) => number;
  /** The check of the mission itself, after the target kind; a code or nothing. */
  canSend(fleet: SendFleet, target: SendTarget): SendError | undefined;
}

/** The generated index: every mission's rules, sorted by name. */
const INDEX: readonly (readonly [Mission, MissionRules])[] = MISSIONS;

const ORDERED = [...INDEX].sort(([, a], [, b]) => a.order - b.order);

const BY_NAME: ReadonlyMap<string, MissionRules> = new Map(INDEX);

/** The rules of every mission by its name, for a name the type already checked. */
export const MISSION_RULES = Object.fromEntries(INDEX) as Readonly<
  Record<Mission, MissionRules>
>;

/** The rules of a mission; undefined for a name that is no mission. */
export const missionRules = (m: string): MissionRules | undefined =>
  BY_NAME.get(m);

/** The names of the missions in the order of the fleet form. */
export const MISSION = Object.fromEntries(
  ORDERED.map(([m]) => [m, missionText(m)!.n]),
) as Readonly<Record<Mission, string>>;

/** How a mission starts: from the fleet form unless it says otherwise. */
export const launchOf = (rules: MissionRules): Launch =>
  rules.launch ?? 'fleet';

/** The missions of the fleet form, in its order: no launch from the silo (#54). */
export const FLEET_MISSIONS: readonly Mission[] = ORDERED.filter(
  ([, r]) => launchOf(r) === 'fleet',
).map(([m]) => m);

/** The missions launched from the silo, which take no fleet slot (#54). */
export const SILO_MISSIONS: readonly Mission[] = ORDERED.filter(
  ([, r]) => launchOf(r) === 'missiles',
).map(([m]) => m);

/**
 * Whether a flight takes a fleet slot and can be recalled: a fleet from the
 * fleet form, not the gift of the „Endzeit“ (#161) and no missiles (#54).
 */
export const isFleet = (f: Pick<Fleet, 'mission' | 'gift'>): boolean => {
  const rules = missionRules(f.mission);
  return !f.gift && !!rules && launchOf(rules) === 'fleet';
};

/**
 * Whether the planet at the target (or none) suits a target kind for the
 * owner of a fleet; the same rule for sending and for the arrival. A
 * Trümmerfeld suits only whether it is there, whatever planet is there.
 */
export function suits(
  kind: TargetKind,
  owner: string,
  planet: (Pick<Planet, 'owner'> & Partial<Pick<Planet, 'kind'>>) | null,
  debris = false,
): boolean {
  if (kind === 'debris') return debris;
  if (kind === 'free' || kind === 'expedition') return !planet;
  if (!planet) return false;
  if (kind === 'any') return true;
  if (kind === 'foreignMoon')
    return planet.kind === 'moon' && planet.owner !== owner;
  // The planet of an ally is a foreign planet (#55).
  return (planet.owner === owner) === (kind === 'own');
}

/** A Trümmerfeld must lie at the position, whatever planet is there (#45). */
const debrisError = (target: SendTarget): SendError | undefined =>
  target.debris ? undefined : 'noDebris';

/**
 * A free position and a Trümmerfeld are never a moon: colonization and
 * Bergung never target one (#53; owner, 2026-11-13).
 */
const NEVER_MOON: readonly TargetKind[] = ['free', 'debris', 'expedition'];

/** Nothing at the target: no planet, or no moon when the fleet flies to one. */
const nothing = (target: SendTarget): SendError =>
  target.moon ? 'noMoon' : 'noPlanet';

/** The code of a planet that does not suit the kind; a foreign kind gets `ownTarget`. */
const OTHER: Partial<Record<TargetKind, SendError>> = {
  own: 'notOwn',
  ally: 'notAlly',
};

/**
 * The kinds of target the noob protection keeps from a player: a foreign
 * one. A Halten (`ally`) is no longer one (#440, 238c): a hold at a weak host
 * is allowed, and the protection lapses at the place where it holds.
 */
const FOREIGN: readonly TargetKind[] = ['foreign'];

/**
 * The protection of a suitable planet: the vacation mode of its owner for
 * every mission of another player (#223), then the noob protection for a
 * foreign target. Until #440 no fleet held at a player in the noob
 * protection either (#55 [V]); since then a Halten asks the vacation only
 * (238c).
 */
function shieldError(
  kind: TargetKind,
  fleet: FitFleet,
  target: SendTarget,
  t: Pick<Planet, 'owner'>,
): SendError | undefined {
  if (vacationProtects(t, fleet.owner, target.vacation)) return 'vacation';
  // Asked last, and only here: the server needs every player's points.
  return FOREIGN.includes(kind) && target.protects(t.owner)
    ? 'protected'
    : undefined;
}

/**
 * A free position: no planet there, and no lock after an abandonment (#224,
 * D2); the expedition position is never one to settle (#93, Q4).
 */
function freeError(target: SendTarget): SendError | undefined {
  if (target.expedition) return 'expeditionSpace';
  if (target.planet) return 'occupied';
  return target.locked ? 'locked' : undefined;
}

/** The generic check of the target kind, in today's order of the messages. */
function targetError(
  kind: TargetKind,
  fleet: FitFleet,
  target: SendTarget,
): SendError | undefined {
  const t = target.planet;
  if (kind === 'expedition')
    return target.expedition ? undefined : 'notExpedition';
  if (kind === 'free') return freeError(target);
  if (!t) return nothing(target);
  if (t.id === fleet.from) return 'samePlanet';
  if (!suits(kind, fleet.owner, t)) return OTHER[kind] ?? 'ownTarget';
  return shieldError(kind, fleet, target, t);
}

/**
 * A foreign moon is first a moon (`notMoon`), then a foreign target with
 * its checks (#95); the other kinds as before.
 */
function placeError(
  kind: TargetKind,
  fleet: FitFleet,
  target: SendTarget,
): SendError | undefined {
  if (kind !== 'foreignMoon') return targetError(kind, fleet, target);
  return target.moon ? targetError('foreign', fleet, target) : 'notMoon';
}

/** What of the fleet the check of the target asks: its owner and its origin. */
export type FitFleet = Pick<SendFleet, 'owner' | 'from'>;

/**
 * Whether the target fits the target kind of the mission, as a code or
 * nothing: the first part of `sendError`, which asks nothing of the ships.
 * The fleet form asks it to offer only the missions that fit the target
 * (#253), so the browser and the server cannot disagree.
 */
export function fitError(
  rules: MissionRules,
  fleet: FitFleet,
  target: SendTarget,
): SendError | undefined {
  if (target.moon && NEVER_MOON.includes(rules.target)) return 'moonTarget';
  // A mission the round switched off is not offered (#440).
  if (rules.switch && target.round && !rules.switch.isOn(target.round))
    return 'notOffered';
  return rules.target === 'debris'
    ? debrisError(target)
    : placeError(rules.target, fleet, target);
}

/**
 * Why a fleet of this mission cannot fly to the target: first the target
 * kind (`fitError`), then the mission's own `canSend`; nothing when it may
 * fly. Slots, cargo and fuel are checked by the server for every mission
 * alike.
 */
export function sendError(
  rules: MissionRules,
  fleet: SendFleet,
  target: SendTarget,
): SendError | undefined {
  return fitError(rules, fleet, target) ?? rules.canSend(fleet, target);
}
