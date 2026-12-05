// The contract of a server feature (okf/architecture/patterns.md, section 14;
// #326, part 2 of #317). A server module that adds actions or a part of the
// state exports it under the fixed name `serverFeature`; the list of all of
// them is generated (scripts/gen-features.ts, src/server/features.gen.ts), so
// dispatch.ts and state.ts name no feature and a new one edits no shared place.
import type { ActivityLimits } from '../../core/activity.ts';
import type { PmOpen } from '../../core/private-messages.ts';
import type { Main } from '../../core/main-planet.ts';
import type { RoundRules } from '../../core/round.ts';
import type { Planet } from '../../core/types.ts';
import type { Place } from '../db/repos/planets.ts';
import type { User } from '../db/repos/players.ts';
import type { ActionName } from '../../core/actions.ts';
import type { Handler } from './actions.ts';
import type { Ctx } from './context.ts';
import type { ShownSystem } from '../../core/galaxy-shown.ts';
import type { FriendLink } from '../../core/friends.ts';
import type { ScorePass } from './scores.ts';
import type { Config } from '../config.ts';
import type { News } from '../news.ts';

/** What `stateFor` works out once for all parts of the state. */
export interface StateView {
  round: RoundRules;
  /** The main planet of the player and the end of the lock of the last switch (#221). */
  main: Main<Planet>;
  /** The shown planet: the selected own planet, else the main planet. */
  planet: Planet | null;
  /** The planets and moons of the universe, shared by the ranking and the galaxy view. */
  places: readonly Place[];
  /** The friendships and requests of the player, read once for the buddy list and the main planets of the ranking. */
  friendLinks: readonly FriendLink[];
  /** The points of every player: the total of `scores`. */
  pts: Readonly<Record<string, number>>;
  /**
   * The pass of the points and categories this state is built from (#405):
   * read once, so the total, the categories and „Stand“ are of one pass.
   */
  scores: ScorePass;
  limits: ActivityLimits;
  /** The conversation of the private messages the browser has open (Q32), if it names one. */
  pmOpen?: PmOpen;
  /** The system the Sternenkarte shows, when the request names one (151a). */
  shown?: ShownSystem | null;
}

/**
 * The place and the content of some keys of the state a player gets. `S` is
 * the shape of the part (`src/core/state/<part>.ts`, #317): `build` returns
 * it, so the compiler checks what is sent against the type the browser reads.
 */
export interface StatePart<
  S extends Record<string, unknown> = Record<string, unknown>,
> {
  /**
   * The place of the keys in the JSON object: parts run by ascending number,
   * so the order of the keys does not depend on a list. A number is used once
   * (a new part takes the next free ten above the highest).
   */
  order: number;
  /** The keys `build` returns, so a key defined twice is found at the start. */
  keys: readonly (keyof S & string)[];
  /** The value of each key of `keys`, for the player `u`. */
  build: (ctx: Ctx, u: User, view: StateView) => S;
}

/**
 * The actions of a group by name: a name the map of `src/core/actions/` does
 * not know is refused by the compiler, and so is a handler whose input is not
 * the one of the map (#317).
 */
export type Handlers = { readonly [K in ActionName]?: Handler<K> };

/** What a job of the clock gets (#614). */
export interface JobEnv {
  context: Ctx;
  /**
   * The failure handler of a job: it logs the line as before and records the
   * error in the error log under `action`.
   */
  report(action: string): (message: string, error: unknown) => void;
  /** The sweep of the limits of the HTTP app; only the hourly jobs have it. */
  sweepApp?: () => void;
}

/**
 * A background job of the server (#614, owner, 2026-12-01): a module declares
 * it, the clock walks the generated list in order and runs every job isolated
 * with its own error handling. `beat` jobs run every second, `hourly` ones
 * once an hour.
 */
export interface ServerJob {
  every: 'beat' | 'hourly';
  /** The place among the jobs of the same interval, ascending; a number is used once per interval. */
  order: number;
  /** A unique name of the job. */
  name: string;
  /** What the error log calls a job that throws, and its line (`report` of the job gets `action` too). */
  action: string;
  failure: string;
  perform(environment: JobEnv): void;
}

/** What a part of the start gets once the database is open (#614). */
export interface StartEnv {
  context: Ctx;
  config: Config;
  logger: (message: string, error?: unknown) => void;
  news: News;
  /** The version the error log names, or null. */
  version: string | null;
  /** One beat of the clock, as it runs every second. */
  beat(): void;
}

/**
 * A part of the start of the game after the database is open (#614): the
 * parts run by ascending `order`, and the stop function a part returns runs
 * at the stop, in the opposite order.
 */
export interface ServerStart {
  /** The place among all parts, ascending; a number is used once. */
  order: number;
  /** A unique name of the part. */
  name: string;
  start(environment: StartEnv): void | (() => void | Promise<void>);
}

/** What a server module exports as `serverFeature`; every member is optional. */
export interface ServerFeature {
  /** The actions of the feature by name. */
  actions?: Handlers;
  /** The actions of the admin: audited as `admin.write`, not as `game`. */
  adminActions?: Handlers;
  /** The keys the feature adds to the state. */
  state?: StatePart;
  /** The background jobs of the feature (#614). */
  jobs?: readonly ServerJob[];
  /** What the feature starts after the database is open, and stops (#614). */
  starts?: readonly ServerStart[];
  /**
   * The switch of a feature that is not core (owner, 2026-12-01, #579;
   * okf/ops/feature-switches.md): while it is off, the dispatcher refuses
   * its actions with `off` and its views are hidden; its `state` stays as it
   * is, so a live switch-off loses no data (owner, 2026-12-01, #579). One
   * switch gates all actions; a list names the actions of each.
   */
  switch?: FeatureSwitch | readonly FeatureSwitch[];
}

/** A switch of the round that gates actions of a feature (#579). */
export interface FeatureSwitch {
  /** The name of a switch of the round settings (`switchOn`, core/round.ts). */
  name: string;
  /** The refusal of its actions while it is off. */
  off: string;
  /** The actions it gates; all actions of the feature when missing. */
  actions?: readonly ActionName[];
}

/** The switch of an action of a feature that can be off (#374, #579). */
export interface Gate {
  enabled: (round: RoundRules) => boolean;
  off: string;
  /** The name of the switch, for the test of the switches (#579). */
  name: string;
}
