import { canFly } from '../../core/catalog.ts';
import {
  distance,
  fleetSlots,
  fleetSpeed,
  flightMs,
  fuelFor,
} from '../../core/flight.ts';
import { missionRules, SILO_MISSIONS } from '../../core/missions.ts';
import { placeId } from '../../core/place.ts';
import type { Fleet, Levels, Planet } from '../../core/types.ts';
import {
  UNION_MISSION,
  UNION_OFF_REFUSAL,
  UNION_TIMING_OFF_REFUSAL,
  unionOpen,
  unionTimingOn,
} from '../../core/union.ts';
import {
  earliestUnionArrival,
  UNION_PLAN_SPEED,
  UNION_PLAN_TTL,
  type UnionContribution,
  type UnionDraft,
  type UnionPlanningView,
} from '../../core/union-planning.ts';
import type { StateShape } from '../../core/state/union-planning.ts';
import { isDatabaseBusy } from '../db/database.ts';
import type { User } from '../db/repos/players.ts';
import { mine, researchOf, type Handler } from './actions.ts';
import {
  addReport,
  coords,
  fail,
  fmt,
  GameError,
  universe,
  type Ctx,
} from './context.ts';
import type { ServerFeature, StatePart } from './feature.ts';
import {
  checkDestination,
  pickedShips,
  placeFacts,
  recalledAt,
  takeOff,
  target,
} from './fleet-actions.ts';
import { attackEvent } from './guild-events.ts';
import { isAllyOf } from './holding.ts';
import { beginCause, dropCause, journalUnionPlanning } from './journal.ts';
import { nightOrderRefusal, roundRules } from './round.ts';
import {
  refundUnionContribution,
  releasePendingUnion,
} from './union-reservations.ts';
import { plannedBy, reservedAt, startText } from './union.ts';

const NONE = { m: 0, c: 0, d: 0 };
const GONE = 'Diese Verbandsplanung gibt es nicht mehr.';

function enabled(ctx: Ctx): void {
  if (!unionOpen(roundRules(ctx))) fail(UNION_OFF_REFUSAL);
}

function existingDraft(ctx: Ctx, id: unknown): UnionDraft {
  const draft = ctx.unions.draft(String(id));
  if (!draft) return fail(GONE);
  return draft;
}

function openDraft(ctx: Ctx, id: unknown): UnionDraft {
  const draft = existingDraft(ctx, id);
  if (draft.arrival !== undefined || draft.expires <= ctx.now())
    return fail(GONE);
  return draft;
}

function leaderDraft(ctx: Ctx, u: User, id: unknown): UnionDraft {
  const draft = openDraft(ctx, id);
  if (draft.leader !== u.id)
    fail('Nur der Anführer darf den Verband verwalten.');
  return draft;
}

function checkTarget(
  ctx: Ctx,
  u: User,
  draft: UnionDraft,
  p: Planet,
  ships: Levels,
): void {
  const occupied = ctx.planets.get(draft.to);
  if (occupied?.owner !== draft.targetOwner)
    fail('Das Ziel des Verbands gibt es nicht mehr.');
  checkDestination(
    ctx,
    u,
    p,
    missionRules(UNION_MISSION)!,
    occupied,
    ships,
    placeFacts(ctx, draft.destination, draft.to.startsWith('m'), ctx.now()),
    UNION_MISSION,
  );
}

function duration(ctx: Ctx, draft: UnionDraft, c: UnionContribution): number {
  const u = ctx.players.get(c.owner);
  if (!u) return 0;
  return flightMs(
    distance(c.origin, draft.destination),
    fleetSpeed(c.ships, researchOf(ctx, u)),
    UNION_PLAN_SPEED,
    universe(ctx),
  );
}

const longest = (ctx: Ctx, draft: UnionDraft): number =>
  Math.max(0, ...draft.contributions.map((c) => duration(ctx, draft, c)));

function reserve(
  ctx: Ctx,
  u: User,
  draft: UnionDraft,
  from: unknown,
  wanted: unknown,
  id: string,
): UnionContribution {
  if (typeof from !== 'string' && from !== undefined)
    fail('Wähle einen gültigen Startort.');
  const p = mine(ctx, u, from);
  if (typeof wanted !== 'object' || !wanted || Array.isArray(wanted))
    fail('Wähle zuerst Schiffe aus.');
  const ships = pickedShips(p, wanted, reservedAt(ctx, p.id));
  if (!Object.values(ships).some((n) => n > 0))
    fail('Wähle zuerst Schiffe aus.');
  if (
    Object.entries(wanted as object).some(
      ([key, n]) =>
        !canFly(key) ||
        !Number.isSafeInteger(n) ||
        n < 0 ||
        (ships[key] ?? 0) !== n,
    )
  )
    fail('Die gewählten Schiffe sind am Startort nicht verfügbar.');
  checkTarget(ctx, u, draft, p, ships);
  const fuel = fuelFor(ships, distance(p, draft.destination), UNION_PLAN_SPEED);
  if (p.res.d < fuel) fail(`Zu wenig Promethium. Benötigt: ${fmt(fuel)}.`);
  takeOff(p, ships, NONE, fuel);
  ctx.planets.save(p);
  return {
    id,
    owner: u.id,
    from: p.id,
    origin: { g: p.g, s: p.s, p: p.p },
    ships,
    fuel,
  };
}

function checkSlot(ctx: Ctx, u: User): void {
  if (
    ctx.fleets.count(u.id, SILO_MISSIONS) + plannedBy(ctx, u.id) >=
    fleetSlots(researchOf(ctx, u))
  )
    fail('Alle Flottenslots sind belegt.');
}

const createUnionDraft: Handler<'createUnionDraft'> = (ctx, u, d) => {
  enabled(ctx);
  checkSlot(ctx, u);
  const destination = target(ctx, d);
  const to = placeId({
    ...destination,
    kind: d.to?.kind === 'moon' ? 'moon' : 'planet',
  });
  const targetOwner = ctx.planets.get(to)?.owner;
  if (!targetOwner)
    return fail('Für einen Verbandsangriff brauchst du ein besetztes Ziel.');
  const id = ctx.id();
  const draft: UnionDraft = {
    id,
    leader: u.id,
    to,
    targetOwner,
    destination,
    expires: ctx.now() + UNION_PLAN_TTL,
    invited: [],
    contributions: [],
  };
  draft.contributions.push(reserve(ctx, u, draft, d.planet, d.ships, id));
  ctx.unions.saveDraft(draft);
  return {
    msg: 'Verband angelegt. Du kannst jetzt Spieler einladen.',
    data: { id },
  };
};

function contributors(draft: UnionDraft): Set<string> {
  return new Set([draft.leader, ...draft.contributions.map((c) => c.owner)]);
}

function participating(ctx: Ctx, u: User, draft: UnionDraft): void {
  if (u.id === draft.leader) return;
  if (!draft.invited.includes(u.id) || !isAllyOf(ctx, u.id, draft.leader))
    fail('Du brauchst eine gültige Einladung des Anführers.');
}

function checkRoom(ctx: Ctx, u: User, draft: UnionDraft): void {
  checkSlot(ctx, u);
  const round = roundRules(ctx);
  if (draft.contributions.length >= round.unionFleets)
    fail('Der Verband hat sein Flottenlimit erreicht.');
  const owners = contributors(draft);
  if (!owners.has(u.id) && owners.size >= round.unionPlayers)
    fail('Der Verband hat sein Spielerlimit erreicht.');
}

const saveUnionContribution: Handler<'saveUnionContribution'> = (ctx, u, d) => {
  enabled(ctx);
  const draft = openDraft(ctx, d.id);
  participating(ctx, u, draft);
  const index = draft.contributions.findIndex(
    (c) => c.id === d.contribution && c.owner === u.id,
  );
  const old = draft.contributions[index];
  if (!old) {
    if (d.contribution !== undefined)
      return fail('Diesen Flottenbeitrag gibt es nicht.');
    checkRoom(ctx, u, draft);
  }
  if (old) {
    refundUnionContribution(ctx, old);
    ctx.unions.saveDraft({
      ...draft,
      contributions: draft.contributions.filter((c) => c.id !== old.id),
    });
  }
  if (typeof d.from !== 'string' || !d.from)
    return fail('Wähle einen gültigen Startort.');
  const next = reserve(ctx, u, draft, d.from, d.ships, old?.id ?? ctx.id());
  if (old) draft.contributions[index] = next;
  else draft.contributions.push(next);
  ctx.unions.saveDraft(draft);
  return old
    ? 'Flottenbeitrag aktualisiert.'
    : `Flotte hinzugefügt. ${fmt(next.fuel)} Promethium abgebucht.`;
};

const removeUnionContribution: Handler<'removeUnionContribution'> = (
  ctx,
  u,
  d,
) => {
  const draft = openDraft(ctx, d.id);
  const c = draft.contributions.find(
    (c) => c.id === d.contribution && c.owner === u.id,
  );
  if (!c) return fail('Diesen Flottenbeitrag gibt es nicht.');
  if (c.id === draft.id)
    return fail('Bearbeite die Anführerflotte oder löse den Verband auf.');
  refundUnionContribution(ctx, c);
  draft.contributions = draft.contributions.filter((item) => item.id !== c.id);
  ctx.unions.saveDraft(draft);
  return 'Beitrag zurückgezogen. Schiffe und Treibstoff sind wieder verfügbar.';
};

function chosenArrival(ctx: Ctx, draft: UnionDraft, raw: unknown): number {
  const now = ctx.now();
  const slowest = longest(ctx, draft);
  const earliest = now + slowest;
  if (
    typeof raw !== 'number' ||
    !Number.isSafeInteger(raw) ||
    !Number.isFinite(new Date(raw).getTime())
  )
    return fail('Wähle Datum und Uhrzeit der gewünschten Ankunft.');
  if (raw < earliest)
    return fail(
      `Früheste gemeinsame Ankunft: ${startText(earliestUnionArrival(now, slowest))}.`,
    );
  return raw;
}

const setUnionArrival: Handler<'setUnionArrival'> = (ctx, u, d) => {
  enabled(ctx);
  if (!unionTimingOn(roundRules(ctx))) return fail(UNION_TIMING_OFF_REFUSAL);
  const draft = leaderDraft(ctx, u, d.id);
  draft.desired = chosenArrival(ctx, draft, d.arrival);
  ctx.unions.saveDraft(draft);
  return 'Ankunftstermin gespeichert.';
};

const startUnionDraft: Handler<'startUnionDraft'> = (ctx, u, d) => {
  enabled(ctx);
  const draft = leaderDraft(ctx, u, d.id);
  const round = roundRules(ctx);
  if (
    draft.contributions.length > round.unionFleets ||
    contributors(draft).size > round.unionPlayers
  )
    return fail('Der Verband überschreitet die aktuellen Rundengrenzen.');
  const now = ctx.now();
  const arrival = unionTimingOn(round)
    ? chosenArrival(ctx, draft, d.arrival ?? draft.desired)
    : now + longest(ctx, draft);
  const night = nightOrderRefusal(ctx, UNION_MISSION, arrival);
  if (night) return fail(night);
  for (const c of draft.contributions) {
    const owner = ctx.players.get(c.owner);
    const p = ctx.planets.get(c.from);
    if (!owner || !p || p.owner !== c.owner)
      return fail('Ein Startort ist nicht mehr verfügbar.');
    checkTarget(ctx, owner, draft, p, c.ships);
    c.dep = arrival - duration(ctx, draft, c);
  }
  draft.invited = draft.invited.filter((uid) => contributors(draft).has(uid));
  draft.arrival = arrival;
  ctx.unions.save({
    id: draft.id,
    lead: draft.id,
    leader: draft.leader,
    target: draft.to,
    toC: draft.destination,
    arr: arrival,
  });
  ctx.unions.saveDraft(draft);
  depart(ctx, draft, now);
  return 'Verband gestartet.';
};

function dissolve(
  ctx: Ctx,
  draft: UnionDraft,
  reason: string,
  at = ctx.now(),
): void {
  for (const c of draft.contributions) refundUnionContribution(ctx, c, at);
  for (const uid of contributors(draft))
    addReport(
      ctx,
      uid,
      {
        time: at,
        type: 'info',
        title: `Verbandsplanung beendet ${coords(draft.destination)}`,
        text: reason,
      },
      { topic: 'fleet' },
    );
  ctx.unions.deleteDraft(draft.id);
}

const cancelUnionDraft: Handler<'cancelUnionDraft'> = (ctx, u, d) => {
  const draft = existingDraft(ctx, d.id);
  if (draft.arrival !== undefined) {
    if (draft.arrival <= ctx.now() || !ctx.unions.get(draft.id))
      return fail(GONE);
    if (draft.leader !== u.id)
      return fail('Nur der Anführer darf den Verband verwalten.');
    cancelDeparture(
      ctx,
      draft,
      ctx.now(),
      'Der Anführer hat den Verband abgebrochen.',
    );
    return 'Verbandsangriff abgebrochen. Reservierte Schiffe wurden freigegeben.';
  }
  dissolve(
    ctx,
    leaderDraft(ctx, u, d.id),
    'Der Anführer hat die Planung aufgelöst. Schiffe und Treibstoff wurden freigegeben.',
  );
  return 'Verband aufgelöst. Schiffe und Treibstoff wurden freigegeben.';
};

function cancelDeparture(
  ctx: Ctx,
  draft: UnionDraft,
  at: number,
  reason: string,
): void {
  for (const fleet of ctx.fleets.ofUnion(draft.id)) {
    const ret = recalledAt(fleet, Math.max(at, fleet.dep));
    ctx.fleets.setUnion(fleet.id, null);
    delete fleet.union;
    ctx.fleets.save({ ...fleet, state: 'back', recalled: true, ret });
  }
  releasePendingUnion(ctx, draft.id, at);
  ctx.unions.delete(draft.id);
  for (const uid of new Set([draft.leader, ...draft.invited]))
    addReport(
      ctx,
      uid,
      {
        time: at,
        type: 'info',
        title: 'Verbandsangriff abgebrochen',
        text: reason,
      },
      { topic: 'fleet' },
    );
}

function departureRefusal(
  ctx: Ctx,
  draft: UnionDraft,
  c: UnionContribution,
): string | null {
  const owner = ctx.players.get(c.owner);
  const origin = ctx.planets.get(c.from);
  if (!owner || !origin || origin.owner !== c.owner)
    return 'Ein Startort des Verbands ist nicht mehr verfügbar.';
  try {
    checkTarget(ctx, owner, draft, origin, c.ships);
    return null;
  } catch (error) {
    if (error instanceof GameError) return error.message;
    throw error;
  }
}

function depart(ctx: Ctx, draft: UnionDraft, now: number): void {
  if (draft.arrival === undefined) return;
  const arrival = draft.arrival;
  const due = draft.contributions
    .filter((c) => c.dep! <= now)
    .sort((a, b) => a.dep! - b.dep! || a.id.localeCompare(b.id));
  const atDeparture = { ...ctx, now: () => now };
  const night = nightOrderRefusal(ctx, UNION_MISSION, arrival);
  if (night) return cancelDeparture(ctx, draft, now, night);
  for (const c of due) {
    const refusal = departureRefusal(atDeparture, draft, c);
    if (refusal) return cancelDeparture(ctx, draft, now, refusal);
  }
  for (const c of due) {
    const dep = c.dep!;
    const fleet: Fleet = {
      id: c.id,
      owner: c.owner,
      from: c.from,
      fromC: c.origin,
      to: draft.to,
      toC: draft.destination,
      mission: UNION_MISSION,
      ships: c.ships,
      cargo: { ...NONE },
      dep,
      arr: arrival,
      ret: arrival + (arrival - dep),
      state: 'out',
      recalled: false,
      union: draft.id,
      fuel: c.fuel,
    };
    ctx.fleets.save(fleet);
    attackEvent(ctx, fleet, draft.targetOwner);
  }
  if (due.length > 0) {
    draft.contributions = draft.contributions.filter((c) => c.dep! > now);
    ctx.unions.saveDraft(draft);
  }
}

function ended(ctx: Ctx, draft: UnionDraft, now: number): boolean {
  return (
    draft.expires <= now ||
    !ctx.players.get(draft.leader) ||
    ctx.planets.get(draft.to)?.owner !== draft.targetOwner ||
    draft.contributions.some((c) => ctx.planets.get(c.from)?.owner !== c.owner)
  );
}

interface UnionTickEvent {
  id: string;
  at: number;
  kind: 'draft';
}

function draftEvents(
  ctx: Ctx,
  draft: UnionDraft,
  now: number,
): UnionTickEvent[] {
  const action = (at: number): UnionTickEvent => ({
    id: draft.id,
    at,
    kind: 'draft',
  });
  const { arrival, contributions } = draft;
  if (arrival === undefined)
    return ended(ctx, draft, now) ? [action(Math.min(draft.expires, now))] : [];
  if (!ctx.unions.get(draft.id)) return [action(now)];
  const times = contributions.filter((c) => c.dep! <= now).map((c) => c.dep!);
  return [...new Set(times)].map(action);
}

/** Planning expirations and departures share the fleet event clock. */
export function unionTickEvents(ctx: Ctx, now: number): UnionTickEvent[] {
  return ctx.unions.drafts().flatMap((draft) => draftEvents(ctx, draft, now));
}

export function runUnionTickEvent(ctx: Ctx, id: string, at: number): boolean {
  try {
    ctx.tx(() => {
      const draft = ctx.unions.draft(id);
      if (!draft) return;
      beginCause(at);
      if (draft.arrival !== undefined) {
        if (ctx.unions.get(id)) depart(ctx, draft, at);
        else releasePendingUnion(ctx, id, at);
      } else if (ended(ctx, draft, at))
        dissolve(
          ctx,
          draft,
          'Die Verbandsplanung wurde beendet. Schiffe und Treibstoff wurden freigegeben.',
          at,
        );
      journalUnionPlanning(ctx, id, at);
    });
    return true;
  } catch (e) {
    dropCause();
    if (isDatabaseBusy(e)) return false;
    throw e;
  }
}

type DraftView = UnionPlanningView['plans'][number];

function sourceView(
  ctx: Ctx,
  { id, name, kind, g, s, p, ships }: Planet,
): UnionPlanningView['sources'][number] {
  const held = reservedAt(ctx, id);
  return {
    id,
    name,
    kind,
    g,
    s,
    p,
    ships: Object.fromEntries(
      Object.entries(ships).map(([key, n]) => [
        key,
        Math.max(0, n - (held[key] ?? 0)),
      ]),
    ),
  };
}

function visibleContribution(
  uid: string,
  { id, owner, from, origin, dep, ships, fuel }: UnionContribution,
): DraftView['contributions'][number] {
  return {
    id,
    owner,
    from,
    origin,
    dep,
    ...(owner === uid && { ships, fuel }),
  };
}

function draftSuggestions(ctx: Ctx, draft: UnionDraft): string[] {
  const excluded = new Set([draft.leader, draft.targetOwner, ...draft.invited]);
  return ctx.players
    .all()
    .filter((p) => !excluded.has(p.id) && isAllyOf(ctx, draft.leader, p.id))
    .map((p) => p.name)
    .sort((a, b) => a.localeCompare(b, 'de'));
}

function draftView(ctx: Ctx, uid: string, draft: UnionDraft): DraftView {
  const {
    id,
    leader,
    to,
    destination,
    expires,
    invited,
    desired,
    arrival,
    contributions,
  } = draft;
  const flying = arrival === undefined ? [] : ctx.fleets.ofUnion(id);
  const leads = leader === uid;
  return {
    id,
    leader,
    to,
    destination,
    expires,
    invited,
    desired,
    arrival,
    ...(leads && {
      longest:
        arrival === undefined
          ? longest(ctx, draft)
          : Math.max(
              0,
              ...contributions.map((c) => arrival - c.dep!),
              ...flying.map((f) => f.arr - f.dep),
            ),
    }),
    suggestions:
      leads && arrival === undefined ? draftSuggestions(ctx, draft) : [],
    contributions: [
      ...contributions.map((c) => visibleContribution(uid, c)),
      ...flying.map((f) => visibleContribution(uid, { ...f, origin: f.fromC })),
    ],
  };
}

function viewFor(ctx: Ctx, u: User): UnionPlanningView {
  const plans = ctx.unions
    .drafts()
    .filter(
      (draft) =>
        (draft.leader === u.id || draft.invited.includes(u.id)) &&
        (draft.arrival === undefined || !!ctx.unions.get(draft.id)),
    );
  return {
    sources: plans.length
      ? ctx.planets.ofOwner(u.id).map((p) => sourceView(ctx, p))
      : [],
    plans: plans.map((draft) => draftView(ctx, u.id, draft)),
  };
}

export const serverFeature = {
  actions: {
    createUnionDraft,
    saveUnionContribution,
    removeUnionContribution,
    setUnionArrival,
    startUnionDraft,
    cancelUnionDraft,
  },
  state: {
    order: 211,
    keys: ['unionPlanning'],
    build: (ctx, u) => ({ unionPlanning: viewFor(ctx, u) }),
  } satisfies StatePart<StateShape>,
} satisfies ServerFeature;
