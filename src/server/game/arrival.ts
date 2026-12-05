import { noteContact } from './account-watch.ts';
import { isDatabaseBusy } from '../db/database.ts';
import { placeName } from '../../core/moon.ts';
import { queuePush } from '../push-store.ts';
// What happens when a fleet arrives or comes home. Each mission is a strategy
// in src/features/missions/<m>/ (owner, 2026-11-14, #116): the dispatcher
// checks through the target kind of its rules whether the target still fits,
// else the fleet turns back, and hands the arrival to the mission's
// `onArrive` from the generated server index.
import { MISSION_SERVERS } from '../../features/index.server.gen.ts';
import {
  launchOf,
  MISSION,
  type TargetKind,
  missionRules,
  suits,
} from '../../core/missions.ts';
import { isExpeditionPlace } from '../../core/expedition.ts';
import { settle } from '../../core/settle.ts';
import { inUniverse } from '../../core/universe.ts';
import type { Fleet, Planet } from '../../core/types.ts';
import { type Ctx, addReport, coords, resLine, universe } from './context.ts';
import { dueAt } from '../../core/holding.ts';
import type { DueJob } from '../db/repos/due-jobs.ts';
import { endHold } from './holding.ts';
import { dropPlanned, startPlanned } from './union-start.ts';
import { type MissionServer, land, playerOf, turnBack } from './missions.ts';
import { lockedUntil } from './position-lock.ts';
import { beginCause, dropCause, fleetBefore, journalFleet } from './journal.ts';
import { EVENT_KIND } from '../../core/round-events.ts';
import type { DueJobHandlers } from './feature.ts';

// The formulas of the espionage (src/core/spy.ts, #285) and of the battle
// (with its mission and the shared battle of #175) are exported here as
// before.
export { spyScore } from '../../core/spy.ts';
export { plunder } from '../../features/missions/attack/arrive.server.ts';
export { rebuild } from './fight.ts';

const player = playerOf;

/** The generated index: every mission's server part, sorted by name. */
const SERVERS: ReadonlyMap<string, MissionServer> = new Map<
  string,
  MissionServer
>(MISSION_SERVERS);

/**
 * Missiles whose target is gone are lost: they cannot come back (#54) [V].
 */
function lostMissiles(ctx: Ctx, f: Fleet): void {
  addReport(
    ctx,
    f.owner,
    {
      time: f.arr,
      type: 'info',
      title: `${MISSION[f.mission]} ${coords(f.toC)}`,
      participants: [],
      text: `An ${coords(f.toC)} wurde kein passendes Ziel gefunden. Deine Orbitalraketen sind verloren.`,
    },
    { topic: 'fleet' },
  );
  ctx.fleets.delete(f.id);
}

/** A fleet whose target no longer fits flies back with what it carries. */
function unsuitableTarget(ctx: Ctx, f: Fleet, kind: TargetKind): void {
  addReport(
    ctx,
    f.owner,
    {
      time: f.arr,
      type: 'info',
      title: 'Flotte kehrt um',
      participants: [],
      text:
        kind === 'debris'
          ? 'An der Position war kein Trümmerfeld mehr.'
          : `An ${coords(f.toC)} wurde kein passendes Ziel gefunden. Deine Flotte kehrt zurück.`,
    },
    { topic: 'fleet' },
  );
  turnBack(ctx, f);
}

/**
 * Whether the target still fits the kind; a free one must also still exist
 * and must not be locked after an abandonment (#224, D2), a Trümmerfeld
 * must still be there (#45), and the expedition position must still be the
 * one after the last planet position (#93).
 */
function fits(ctx: Ctx, kind: TargetKind, f: Fleet, t: Planet | null): boolean {
  if (!suits(kind, f.owner, t, kind === 'debris' && !!ctx.debris.get(f.to)))
    return false;
  if (kind === 'expedition') return isExpeditionPlace(f.toC, universe(ctx));
  if (kind !== 'free') return true;
  return (
    inUniverse(f.toC, universe(ctx)) && lockedUntil(ctx, f.toC, f.arr) === null
  );
}

export function arrive(ctx: Ctx, f: Fleet): void {
  const rules = missionRules(f.mission);
  if (!rules) throw new Error(`Unknown mission ${f.mission}`);
  // Both indexes list the same folders (gen-features).
  const server = SERVERS.get(f.mission)!;
  const t0 = ctx.planets.get(f.to);
  if (!fits(ctx, rules.target, f, t0))
    return launchOf(rules) === 'missiles'
      ? lostMissiles(ctx, f)
      : unsuitableTarget(ctx, f, rules.target);
  // A free target gets the raw target, which is nothing, and so does a
  // Trümmerfeld, which is no planet; the others the target settled to the
  // arrival, with both players.
  if (!t0) return server.onArrive(ctx, f, null);
  const att = player(ctx, f.owner);
  const def = player(ctx, t0.owner);
  // A transport or an attack between two accounts (#540).
  noteContact(ctx, f.owner, t0.owner, f.mission);
  const t = settle(t0, f.arr, universe(ctx), def);
  server.onArrive(ctx, f, { t, att, def });
}

export function comeHome(ctx: Ctx, f: Fleet): void {
  const o0 = ctx.planets.get(f.from);
  if (o0 && o0.owner === f.owner) {
    const o = settle(o0, f.ret, universe(ctx), player(ctx, f.owner));
    land(o, f.ships, f.cargo);
    ctx.planets.save(o);
    const sum = f.cargo.m + f.cargo.c + f.cargo.d;
    if (!missionRules(f.mission)?.silent || f.recalled)
      addReport(
        ctx,
        f.owner,
        {
          time: f.ret,
          type: 'info',
          title: `Rückkehr zu ${placeName(o)} ${coords(f.fromC)}`,
          participants: [],
          text: `Deine Flotte ist zurück${sum ? ' und bringt ' + resLine(f.cargo) + ' mit' : ''}.`,
        },
        { topic: 'fleet', kind: 'fleet' },
      );
    else
      queuePush(ctx, f.owner, {
        kind: 'fleet',
        topic: 'fleet',
        key: f.id,
        due: ctx.now(),
      });
  }
  ctx.fleets.delete(f.id);
}

/** What became of a due event: it ran, was no longer due, or waits for a busy writer. */
type Run = 'ran' | 'skipped' | 'busy';

/** One event of a due fleet in its own transaction. */
function runFleet(
  ctx: Ctx,
  f: Fleet,
  now: number,
  log: (msg: string, e: unknown) => void,
): Run {
  let run: Run = 'ran';
  try {
    ctx.tx(() => {
      const live = ctx.fleets.get(f.id);
      if (!live || dueAt(live) > now) {
        run = 'skipped';
        return;
      }
      // The journal of the round: one event per arrival, end of holding and return (#235).
      const at = dueAt(live);
      beginCause(at);
      const before = fleetBefore(ctx, live);
      const kind = {
        out: EVENT_KIND.arrival,
        hold: EVENT_KIND.hold,
        back: EVENT_KIND.return,
      }[live.state];
      if (live.state === 'out') arrive(ctx, live);
      // A Halten flies home at the end of its holding time (#55).
      else if (live.state === 'hold') endHold(ctx, live);
      else comeHome(ctx, live);
      journalFleet(ctx, kind, live, at, before);
    });
  } catch (e) {
    dropCause();
    // Leave the fleet in place for the next tick when another writer holds
    // the lock, and every planned start after it too, so the order holds (#478).
    if (isDatabaseBusy(e)) return 'busy';
    log(`Fleet ${f.id} failed and was removed`, e);
    ctx.fleets.delete(f.id);
  }
  return run;
}

/** What a due fleet is about to do: the same twice means it did not move on. */
const stepOf = (f: Fleet): string => `${f.id} ${f.state} ${dueAt(f)}`;

/**
 * One due job in its own transaction (#377): removed before its function
 * runs, so the function can add the next one; a job that fails or has no
 * handler is logged and stays removed, like a broken fleet.
 */
function runJob(
  context: Ctx,
  entry: DueJob,
  current: number,
  handlers: DueJobHandlers,
  report: (message: string, error: unknown) => void,
): Run {
  let outcome: Run = 'ran';
  try {
    context.tx(() => {
      const live = context.dueJobs.find(entry.id);
      if (!live || live.dueAt > current) {
        outcome = 'skipped';
        return;
      }
      context.dueJobs.delete(live.id);
      const handler = Object.hasOwn(handlers, live.kind)
        ? handlers[live.kind]
        : null;
      if (!handler)
        throw new Error(`No handler for the due job kind ${live.kind}`);
      handler(context, live);
    });
  } catch (error) {
    if (isDatabaseBusy(error)) return 'busy';
    report(`Due job ${entry.id} (${entry.kind}) failed and was removed`, error);
    context.tx(() => context.dueJobs.delete(entry.id));
  }
  return outcome;
}

/** The next due event of a tick: its name, what it is, and how it runs. */
interface DueEvent {
  key: string;
  /** The fleet, the union or the job it belongs to. */
  id: string;
  start: boolean;
  /** A due job (#377). */
  job?: boolean;
  run(): Run;
}

/** The events a tick passes over: they ran and were due again unchanged. */
interface Stuck {
  fleets: string[];
  starts: Set<string>;
  jobs: number[];
}

/** A due event with its time. */
interface Timed {
  event: DueEvent;
  moment: number;
}

/** The earliest due fleet event or planned start but the stuck ones; a planned start after the fleets of the same second (#556, 3). */
function nextArrival(
  context: Ctx,
  current: number,
  report: (message: string, error: unknown) => void,
  stuck: Stuck,
): Timed | null {
  const fleet = context.fleets.nextDue(current, stuck.fleets);
  const union = context.unions
    .dueStarts(current)
    .find((entry) => !stuck.starts.has(entry.id));
  const startAt = union?.start?.at;
  if (union && startAt !== undefined && (!fleet || startAt < dueAt(fleet)))
    return {
      moment: startAt,
      event: {
        key: `union ${union.id} start`,
        id: union.id,
        start: true,
        run: () => runStart(context, union.id, current, report),
      },
    };
  if (!fleet) return null;
  return {
    moment: dueAt(fleet),
    event: {
      key: `fleet ${stepOf(fleet)}`,
      id: fleet.id,
      start: false,
      run: () => runFleet(context, fleet, current, report),
    },
  };
}

/**
 * The earliest due event but the stuck ones: a fleet or planned start, or a
 * due job (#377), which runs after the fleets and the starts of its second
 * (owner, 2026-11-30: the arrivals first, then the jobs).
 */
function nextEvent(
  context: Ctx,
  current: number,
  handlers: DueJobHandlers,
  report: (message: string, error: unknown) => void,
  stuck: Stuck,
): DueEvent | null {
  const arrival = nextArrival(context, current, report, stuck);
  // With no kind registered no job can be due: the table is not read at all,
  // so an empty registry changes nothing, not even a statement (#377).
  const entry =
    Object.keys(handlers).length > 0
      ? context.dueJobs.nextDue(current, stuck.jobs)
      : null;
  if (entry && (!arrival || entry.dueAt < arrival.moment))
    return {
      key: `job ${entry.id} ${entry.kind} ${entry.dueAt}`,
      id: String(entry.id),
      start: false,
      job: true,
      run: () => runJob(context, entry, current, handlers, report),
    };
  return arrival?.event ?? null;
}

/**
 * The events this server already alarmed the admin about: one entry in the
 * error log per stuck event, not one per second of the clock [V].
 */
const alarmed = new Set<string>();

/** Passes over an event that did not move on for the rest of the tick, and alarms the admin once. */
function passOver(
  e: DueEvent,
  stuck: Stuck,
  log: (msg: string, e: unknown) => void,
): void {
  if (e.job) stuck.jobs.push(Number(e.id));
  else if (e.start) stuck.starts.add(e.id);
  else stuck.fleets.push(e.id);
  if (alarmed.has(e.key)) return;
  alarmed.add(e.key);
  log(
    `The ${e.key} did not move on; it is kept and skipped`,
    new Error(`Stuck event: ${e.key}`),
  );
}

/**
 * Processes everything due by now in time order, one event at a time: after
 * each, the earliest due event is read again, so an event that one creates
 * (a return started by an arrival) runs in this tick at its place in time
 * (#556, 2). The planned starts of attack unions (#478) go in the order of
 * time with the fleets, after the fleets of the same second (#556, 3). A
 * broken fleet is logged and removed. An event that ran and is due again
 * unchanged is passed over for the rest of this tick and kept, and the admin
 * gets an alarm in the error log, once (owner, 2026-12-01). The due jobs of
 * the features (#377) run in the same order of time, after the fleets and
 * the planned starts of the same second; `jobs` says what each kind does.
 * Answers the number of events that ran.
 */
export function tick(
  ctx: Ctx,
  log: (msg: string, e: unknown) => void = console.error,
  jobs: DueJobHandlers = {},
): number {
  const now = ctx.now();
  const seen = new Map<string, Run>();
  const stuck: Stuck = { fleets: [], starts: new Set(), jobs: [] };
  let done = 0;
  for (
    let e = nextEvent(ctx, now, jobs, log, stuck);
    e;
    e = nextEvent(ctx, now, jobs, log, stuck)
  ) {
    const before = seen.get(e.key);
    // Listed again after it was no longer due: the list is behind, stop.
    if (before === 'skipped') return done;
    if (before === 'ran') {
      passOver(e, stuck, log);
      continue;
    }
    const run = e.run();
    if (run === 'busy') return done;
    seen.set(e.key, run);
    if (run === 'ran') done++;
  }
  return done;
}

/**
 * Starts the planned fleet of the union `id` when it is still due (#478);
 * false when another writer holds the lock, so the tick stops and the start
 * waits for the next one. A start that fails otherwise is logged and, after
 * the rollback, dissolves the union as a start that did not happen: the
 * joined fleets turn back and every owner gets his report.
 */
function runStart(
  ctx: Ctx,
  id: string,
  now: number,
  log: (msg: string, e: unknown) => void,
): Run {
  let run: Run = 'ran';
  try {
    ctx.tx(() => {
      const live = ctx.unions.get(id);
      if (!live?.start || live.start.at > now) {
        run = 'skipped';
        return;
      }
      startPlanned(ctx, live);
    });
    return run;
  } catch (e) {
    if (isDatabaseBusy(e)) return 'busy';
    log(`Planned start ${id} failed and was removed`, e);
    failedStart(ctx, id, log);
    return 'ran';
  }
}

/** Dissolves the union of a start that failed; if that fails too, its row goes alone. */
function failedStart(
  ctx: Ctx,
  id: string,
  log: (msg: string, e: unknown) => void,
): void {
  try {
    ctx.tx(() => {
      const row = ctx.unions.get(id);
      if (row?.start) dropPlanned(ctx, row);
    });
  } catch (e) {
    log(`Planned start ${id} could not be dissolved`, e);
    ctx.unions.delete(id);
  }
}
