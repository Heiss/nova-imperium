// The contract of a server feature (okf/architecture/patterns.md, section 14;
// #326, part 2 of #317). A server module that adds actions or a part of the
// state exports it under the fixed name `serverFeature`; the list of all of
// them is generated (scripts/gen-features.ts, src/server/features.gen.ts), so
// dispatch.ts and state.ts name no feature and a new one edits no shared place.
import type { ActivityLimits } from '../../core/activity.ts';
import type { PmOpen } from '../../core/private-messages.ts';
import type { Main } from '../../core/main-planet.ts';
import type { RoundRules } from '../../core/round.ts';
import type { Fleet, Planet } from '../../core/types.ts';
import type { Place } from '../db/repos/planets.ts';
import type { User } from '../db/repos/players.ts';
import type { ActionName } from '../../core/actions.ts';
import type { Handler } from './actions.ts';
import type { Ctx } from './context.ts';
import type { ShownSystem } from '../../core/galaxy-shown.ts';
import type { FriendLink } from '../../core/friends.ts';
import type { ScorePass } from './scores.ts';
import type { DueJob } from '../db/repos/due-jobs.ts';

/** What `stateFor` works out once for all parts of the state. */
export interface StateView {
  round: RoundRules;
  /** The main planet of the player and the end of the lock of the last switch (#221). */
  main: Main<Planet>;
  /** The shown planet: the selected own planet, else the main planet. */
  planet: Planet | null;
  /** Every fleet, read once for the fleets of the player and the ships on the Sternenkarte. */
  fleets: readonly Fleet[];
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

/** What the clock runs for a due job: it gets the job with its data. */
type DueJobHandler = (ctx: Ctx, job: DueJob) => void;

/** The handlers of a feature by the kind of the job. */
export type DueJobHandlers = Readonly<Record<string, DueJobHandler>>;

/** What a server module exports as `serverFeature`; every member is optional. */
export interface ServerFeature {
  /** The actions of the feature by name. */
  actions?: Handlers;
  /** The actions of the admin: audited as `admin.write`, not as `game`. */
  adminActions?: Handlers;
  /** The keys the feature adds to the state. */
  state?: StatePart;
  /**
   * What the clock does with a due job of each kind the feature stores in
   * `ctx.dueJobs` (#377, owner, 2026-11-30). A job runs in its own
   * transaction at its due time in the order of time, after the fleets of the
   * same second, also after a pause or a restart of the server; it is removed
   * before its function runs, so the function may add the next one. A kind is
   * used once.
   */
  dueJobs?: DueJobHandlers;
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
