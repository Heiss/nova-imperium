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
import { endHold } from './holding.ts';
import { dropPlanned, startPlanned } from './union-start.ts';
import { type MissionServer, land, playerOf, turnBack } from './missions.ts';
import { lockedUntil } from './position-lock.ts';
import { beginCause, dropCause, fleetBefore, journalFleet } from './journal.ts';
import { EVENT_KIND } from '../../core/round-events.ts';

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
      // Still due, and still the step that was listed: a batch may be behind.
      if (!live || dueAt(live) > now || stepOf(live) !== stepOf(f)) {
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

/** The next due event of a tick: its name, what it is, and how it runs. */
interface DueEvent {
  key: string;
  /** The fleet or the union it belongs to. */
  id: string;
  start: boolean;
  run(): Run;
}

/** The events a tick passes over: they ran and were due again unchanged. */
interface Stuck {
  fleets: string[];
  starts: Set<string>;
}

/** The event of a due fleet. */
const fleetEvent = (
  context: Ctx,
  fleet: Fleet,
  time: number,
  logger: (message: string, error: unknown) => void,
): DueEvent => ({
  key: `fleet ${stepOf(fleet)}`,
  id: fleet.id,
  start: false,
  run: () => runFleet(context, fleet, time, logger),
});

/** The event of a due planned start of a union. */
const startEvent = (
  context: Ctx,
  union: string,
  time: number,
  logger: (message: string, error: unknown) => void,
): DueEvent => ({
  key: `union ${union} start`,
  id: union,
  start: true,
  run: () => runStart(context, union, time, logger),
});

/** The earliest due event but the stuck ones; a planned start after the fleets of the same second (#556, 3). */
function nextEvent(
  ctx: Ctx,
  now: number,
  log: (msg: string, e: unknown) => void,
  stuck: Stuck,
): DueEvent | null {
  const f = ctx.fleets.nextDue(now, stuck.fleets);
  const start = ctx.unions.dueStarts(now).find((u) => !stuck.starts.has(u.id));
  if (start && (!f || start.start!.at < dueAt(f)))
    return startEvent(ctx, start.id, now, log);
  return f ? fleetEvent(ctx, f, now, log) : null;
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
  if (e.start) stuck.starts.add(e.id);
  else stuck.fleets.push(e.id);
  if (alarmed.has(e.key)) return;
  alarmed.add(e.key);
  log(
    `The ${e.key} did not move on; it is kept and skipped`,
    new Error(`Stuck event: ${e.key}`),
  );
}

/** The events due now, in the order they run, without the stuck ones. */
type Fetch = (
  context: Ctx,
  time: number,
  logger: (message: string, error: unknown) => void,
  stuck: Stuck,
) => DueEvent[];

/**
 * Runs the due events of a tick as `fetch` lists them, each in its own
 * transaction, and answers the number that ran. The list is fetched again when
 * an event ended without running (the list was behind), when a run wrote an
 * event that is due now (a return at once, a planned start: it runs at its
 * place in time), and when the list is done, for what became due meanwhile
 * (#480; owner, 2026-12-03). An event that ran and is due again unchanged is
 * passed over for the rest of the tick and kept, and the admin gets an alarm in
 * the error log, once (owner, 2026-12-01).
 */
function drain(
  context: Ctx,
  logger: (message: string, error: unknown) => void,
  fetch: Fetch,
): number {
  const time = context.now();
  const seen = new Map<string, Run>();
  const stuck: Stuck = { fleets: [], starts: new Set() };
  let done = 0;
  for (;;) {
    const list = fetch(context, time, logger, stuck);
    if (list.length === 0) return done;
    // What was saved before the list was fetched is in it.
    context.fleets.takeWrittenDue();
    context.unions.takeWrittenStart();
    const worked = workThrough(context, list, time, logger, seen, stuck);
    done += worked.counted;
    if (worked.then === 'stop') return done;
  }
}

/** Works through the list until it ends, is behind (`again`) or the tick has to stop. */
function workThrough(
  context: Ctx,
  list: readonly DueEvent[],
  time: number,
  logger: (message: string, error: unknown) => void,
  seen: Map<string, Run>,
  stuck: Stuck,
): { counted: number; then: 'on' | 'again' | 'stop' } {
  let counted = 0;
  for (const event of list) {
    const step = runListed(context, event, time, logger, seen, stuck);
    if (step.ended) counted++;
    if (step.then !== 'on') return { counted, then: step.then };
  }
  return { counted, then: 'on' };
}

/** What a tick does after an event of its list: go on, fetch the list again or stop. */
interface Step {
  ended: boolean;
  then: 'on' | 'again' | 'stop';
}

/** One event of the list: skipped as stuck, or run, and what that asks of the list. */
function runListed(
  context: Ctx,
  event: DueEvent,
  time: number,
  logger: (message: string, error: unknown) => void,
  seen: Map<string, Run>,
  stuck: Stuck,
): Step {
  const before = seen.get(event.key);
  // Listed again after it was no longer due: the list is behind, stop.
  if (before === 'skipped') return { ended: false, then: 'stop' };
  if (before === 'ran') {
    passOver(event, stuck, logger);
    return { ended: false, then: 'on' };
  }
  const outcome = event.run();
  if (outcome === 'busy') return { ended: false, then: 'stop' };
  seen.set(event.key, outcome);
  const written = Math.min(
    context.fleets.takeWrittenDue(),
    context.unions.takeWrittenStart(),
  );
  // Skipped, or an event that is due now was written: the list is behind.
  return {
    ended: outcome === 'ran',
    then: outcome === 'skipped' || written <= time ? 'again' : 'on',
  };
}

/** The earliest due event alone: a list of one, so the loop asks again after each (#556, 2). */
const oneByOne: Fetch = (context, time, logger, stuck) => {
  const event = nextEvent(context, time, logger, stuck);
  return event ? [event] : [];
};

/**
 * The due events as a list, in the order `nextEvent` gives them one by one:
 * the fleets by their time and rank, a planned start before the fleets of a
 * later second and after those of the same one (#556, 3), without the stuck
 * ones.
 */
const dueList: Fetch = (context, time, logger, stuck) => {
  const fleets = context.fleets.dueExcept(time, stuck.fleets);
  const starts = context.unions
    .dueStarts(time)
    .filter((union) => !stuck.starts.has(union.id));
  const list: DueEvent[] = [];
  let next = 0;
  for (const start of starts) {
    const begins = start.start?.at ?? Infinity;
    for (
      let head = fleets[next];
      head && dueAt(head) <= begins;
      head = fleets[++next]
    )
      list.push(fleetEvent(context, head, time, logger));
    list.push(startEvent(context, start.id, time, logger));
  }
  for (let head = fleets[next]; head; head = fleets[++next])
    list.push(fleetEvent(context, head, time, logger));
  return list;
};

/**
 * Processes everything due by now in time order, one event at a time: after
 * each, the earliest due event is read again, so an event that one creates
 * (a return started by an arrival) runs in this tick at its place in time
 * (#556, 2). The planned starts of attack unions (#478) go in the order of
 * time with the fleets, after the fleets of the same second (#556, 3). A
 * broken fleet is logged and removed. Answers the number of events that ran.
 *
 * This is the loop that asks for the earliest event again after each one.
 * `tick` works through a list and gives the same events in the same order;
 * this one stays as the reference its test compares with (#480).
 */
export function tickOneByOne(
  ctx: Ctx,
  log: (msg: string, e: unknown) => void = console.error,
): number {
  return drain(ctx, log, oneByOne);
}

/**
 * Processes everything due by now in time order, like `tickOneByOne`, from a
 * list of the due events fetched in one query: each event runs in its own
 * transaction that checks again that it is still due and unchanged
 * (#480; owner, 2026-12-03). Answers the number of events that ran.
 */
export function tick(
  ctx: Ctx,
  log: (msg: string, e: unknown) => void = console.error,
): number {
  return drain(ctx, log, dueList);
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
