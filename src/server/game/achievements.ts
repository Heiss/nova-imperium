import type { AccountDeletion } from '../db/account-deletion.ts';
import {
  achievementsOn,
  type AchievementState,
  dailyOn,
} from '../../core/achievements.ts';
import {
  achievementOf,
  claimError,
  type ClaimError,
  dailyError,
  type DailyError,
} from '../../core/reward-checks.ts';
import type { RoundRules } from '../../core/round.ts';
import {
  counted,
  dailyReward,
  leftOut,
  medianOutput,
  playerOutputs,
  rewardDayOf,
  roundDay,
} from '../../core/daily-reward.ts';
import { production } from '../../core/economy.ts';
import { settle, settleR } from '../../core/settle.ts';
import type { Cost, Levels, Planet } from '../../core/types.ts';
import type { RewardDay } from '../db/repos/daily-reward-days.ts';
import type { User } from '../db/repos/players.ts';
import type { Handler } from './actions.ts';
import { fail, universe, type Ctx } from './context.ts';

import { pointsMap } from './points.ts';
import { roundRules, roundStart } from './round.ts';
import type { ServerFeature, StatePart } from './feature.ts';
import type { StateShape } from '../../core/state/achievements.ts';
import type { RoundReset } from '../db/round-reset.ts';

// The day of the reward changes at 00:05 UTC (#479): the streak and the claim.
const dayOf = (ctx: Ctx): number => rewardDayOf(ctx.now());

interface Daily {
  streak: number;
  claimed_day: number | null;
  last_day: number;
}

function recordDay(ctx: Ctx, uid: string, day: number): Daily {
  const db = ctx.db;
  db.prepare(
    `
    INSERT INTO daily_rewards (user_id, last_day, streak) VALUES (?, ?, 1)
    ON CONFLICT(user_id) DO UPDATE SET
      streak = CASE WHEN excluded.last_day = last_day + 1 THEN streak + 1 ELSE 1 END,
      last_day = excluded.last_day
    WHERE excluded.last_day > last_day
  `,
  ).run(uid, day);
  return storedDay(ctx, uid)!;
}

/** The streak as it stands, without counting the day; none before the first visit. */
const storedDay = (ctx: Ctx, uid: string): Daily | undefined =>
  ctx.db
    .prepare(
      'SELECT streak, claimed_day, last_day FROM daily_rewards WHERE user_id = ?',
    )
    .get(uid) as Daily | undefined;

/**
 * The streak a look shows on `day`, worked out from what is stored and not
 * written (D3 of #480: a read never writes): the same rule as `recordDay`
 * (the next day goes on, a gap starts at 1, a day that is not later changes
 * nothing). Written are the day of a login, of an action and of a claim.
 */
function shownDay(stored: Daily | undefined, today: number): Daily {
  if (!stored) return { streak: 1, claimed_day: null, last_day: today };
  if (today <= stored.last_day) return stored;
  return {
    streak: today === stored.last_day + 1 ? stored.streak + 1 : 1,
    claimed_day: stored.claimed_day,
    last_day: today,
  };
}

function progressOf(ctx: Ctx, uid: string): Record<string, number> {
  const rows = ctx.db
    .prepare('SELECT metric, value FROM achievement_progress WHERE user_id = ?')
    .all(uid) as { metric: string; value: number }[];
  return Object.fromEntries(rows.map((r) => [r.metric, r.value]));
}

/** What the player has now: the research and, of the main planet, the buildings, the ships and the defense. */
function valuesOf(
  context: Ctx,
  user: User,
  planet: Planet | null,
): Record<string, number> {
  const values: Record<string, number> = {};
  const collect = (category: string, found: Levels): void => {
    for (const [key, value] of Object.entries(found))
      values[`${category}:${key}`] = value;
  };
  collect('research', settleR(user, context.now()).research);
  if (planet) {
    collect('buildings', planet.b);
    collect('ships', planet.ships);
    collect('defense', planet.def);
  }
  return values;
}

/** The progress as the high-water mark of what is stored and what there is now (never lower than either). */
function highWater(
  stored: Readonly<Record<string, number>>,
  values: Readonly<Record<string, number>>,
): Record<string, number> {
  const merged = { ...stored };
  for (const [metric, value] of Object.entries(values))
    if (value > (merged[metric] ?? 0)) merged[metric] = value;
  return merged;
}

/**
 * The peaks that a battle or a missile saved from being lowered away, per
 * database, by round and player. They are not stored when the clock sees them
 * (the table of the progress stays as the frozen reference of the missions has
 * it): a read shows them, and the next action or claim of the player writes
 * them. A restart of the server between the strike and that action loses them
 * [V].
 */
const keptPeaks = new WeakMap<object, Map<string, Record<string, number>>>();

const peakKey = (context: Ctx, playerId: string): string =>
  `${roundRules(context).number}:${playerId}`;

const peaksOf = (context: Ctx, playerId: string): Record<string, number> =>
  keptPeaks.get(context.db)?.get(peakKey(context, playerId)) ?? {};

/** Writes the progress: only what is higher than stored. A read never calls this (D3 of #480). */
function recordProgress(
  ctx: Ctx,
  u: User,
  p: Planet | null,
): Record<string, number> {
  const stored = progressOf(ctx, u.id);
  const merged = highWater(
    highWater(stored, valuesOf(ctx, u, p)),
    peaksOf(ctx, u.id),
  );
  const put = ctx.db.prepare(`
    INSERT INTO achievement_progress VALUES (?, ?, ?)
    ON CONFLICT(user_id, metric) DO UPDATE SET value = max(value, excluded.value)
  `);
  for (const [metric, value] of Object.entries(merged))
    if (value > (stored[metric] ?? 0)) put.run(u.id, metric, value);
  return merged;
}

function settledPlanet(ctx: Ctx, uid: string): Planet | null {
  const p = ctx.planets.home(uid);
  return p && settle(p, ctx.now(), universe(ctx));
}

/**
 * The median hourly production of the players (#220) at `now`: per player
 * the sum of all their planets and moons as they produce now, then the
 * median of each resource over every account that owns a planet, without
 * the weakest `weakest` % by their exact total points (#479).
 */
function medianProduction(ctx: Ctx, weakest: number): Omit<RewardDay, 'day'> {
  const now = ctx.now();
  const planets = ctx.planets.all();
  // Nobody owns a planet: nothing to count, and nothing to fix.
  if (!planets.length)
    return { median: [0, 0, 0], at: now, counted: 0, leftOut: 0, weakest };
  const u = universe(ctx);
  const owners = new Map(ctx.players.all().map((x) => [x.id, x]));
  // Counted are the accounts that own a planet (every planet has an owner,
  // the foreign key of the database).
  const holders = [...new Set(planets.map((p) => p.owner))].map((id) =>
    owners.get(id)!,
  );
  const kept = new Set(
    counted(holders, weakest ? pointsMap(ctx) : {}, weakest).map((x) => x.id),
  );
  const outputs = planets
    .filter((p) => kept.has(p.owner))
    .map((p) => {
      const owner = owners.get(p.owner)!;
      const research = settleR(owner, now).research;
      const { m, c, d } = production(settle(p, now, u, owner), u, research);
      return { owner: p.owner, m, c, d };
    });
  return {
    median: medianOutput(playerOutputs(outputs)),
    at: now,
    counted: kept.size,
    leftOut: leftOut(holders.length, weakest),
    weakest,
  };
}

/**
 * The median of today's reward, fixed once (#479): the first caller of the
 * day, the clock at or after 00:05 UTC or a reader, computes and stores it;
 * every other reads it. A restart keeps it. A universe in which no account
 * owns a planet yet fixes nothing ([V]): its median of nothing would hold
 * for the whole day, also for the first players who join.
 */
function fixedMedian(ctx: Ctx): RewardDay {
  const day = dayOf(ctx);
  const stored = ctx.rewardDays.get(day);
  if (stored) return stored;
  const found = {
    day,
    ...medianProduction(ctx, roundRules(ctx).dailyWeakest),
  };
  return found.counted ? ctx.rewardDays.fix(found) : found;
}

/** The day of the round and its reward now, and tomorrow's at the same median. */
function rewardNow(ctx: Ctx): {
  day: number;
  reward: Cost;
  next: Cost;
  weakest: number;
} {
  const day = roundDay(roundStart(ctx), ctx.now());
  const fixed = fixedMedian(ctx);
  return {
    day,
    reward: dailyReward(fixed.median, day),
    next: dailyReward(fixed.median, day + 1),
    weakest: fixed.weakest,
  };
}

/** The last try of the clock to fix a median, per database. */
const tried = new WeakMap<object, number>();

/** While a day is not fixed (nobody owns a planet), the clock tries at most this often ([V]). */
const RETRY_MS = 60_000;

/**
 * The clock fixes the median at its first beat of the day (#479), with daily
 * rewards on. A beat of a fixed day reads one row; an unfixed day is tried
 * at most once a minute, so a beat every second stays cheap.
 */
export function dailyBeat(ctx: Ctx): void {
  const now = ctx.now();
  if (ctx.rewardDays.get(rewardDayOf(now))) return;
  const last = tried.get(ctx.db);
  if (last !== undefined && now - last < RETRY_MS && now >= last) return;
  tried.set(ctx.db, now);
  if (roundRules(ctx).daily) ctx.tx(() => fixedMedian(ctx));
}

/**
 * The daily reward of the player: while it is on, today counts for the
 * streak; switched off, the streak stays as it stands and none is counted
 * (owner, 2026-12-01, #579).
 */
function dailyState(
  live: Ctx,
  uid: string,
  on: boolean,
): AchievementState['daily'] {
  // One timestamp for the day, the streak and the reward (#556, 7), as in
  // claimDailyReward: a state at UTC midnight shows one day throughout.
  const at = live.now();
  const ctx: Ctx = { ...live, now: () => at };
  const day = dayOf(ctx);
  const stored = storedDay(ctx, uid);
  // Switched on, today counts in what is shown, but nothing is written here.
  const daily = on ? shownDay(stored, day) : stored;
  if (!daily) return null;
  return {
    streak: daily.streak,
    claimed: daily.claimed_day === day,
    ...rewardNow(ctx),
  };
}

/**
 * What a look at the achievements shows. A read never writes (D3 of #480,
 * owner, 2026-11-28): the progress is the higher of the stored and the present
 * values, and the streak counts today as `recordDay` would, both worked out
 * and not stored. They are written by the actions of the player (before and
 * at its start), the claims, a login, and the battles and missiles that
 * lower the main planet.
 */
export function achievementState(
  ctx: Ctx,
  u: User,
  rules: RoundRules = roundRules(ctx),
): AchievementState {
  // Switched off, the progress is kept as it stands and not counted on;
  // the claims and the streak stay (owner, 2026-12-01, #579).
  const stored = progressOf(ctx, u.id);
  const progress = achievementsOn(rules)
    ? highWater(
        highWater(stored, valuesOf(ctx, u, settledPlanet(ctx, u.id))),
        peaksOf(ctx, u.id),
      )
    : stored;
  const rows = ctx.db
    .prepare('SELECT achievement_id FROM achievement_claims WHERE user_id = ?')
    .all(u.id) as { achievement_id: string }[];
  return {
    progress,
    claimed: rows.map((row) => row.achievement_id),
    daily: dailyState(ctx, u.id, dailyOn(rules)),
  };
}

/**
 * Writes what the player has now into the progress and counts today for the
 * streak, with the switches of the round: at the start of every action of the
 * player (the dispatcher), before the action can lower it.
 */
export function keepAchievements(context: Ctx, playerId: string): void {
  const rules = roundRules(context);
  const user = context.players.get(playerId);
  if (!user) return;
  if (achievementsOn(rules))
    recordProgress(context, user, settledPlanet(context, playerId));
  if (dailyOn(rules)) recordDay(context, playerId, dayOf(context));
}

/** A login counts as a day of the streak (D3 of #480: a read does not). */
export function recordLoginDay(context: Ctx, playerId: string): void {
  if (dailyOn(roundRules(context)))
    recordDay(context, playerId, dayOf(context));
}

/**
 * Keeps the values of the owner of a planet as they are before a battle or a
 * missile lowers them: in memory, not in the table (see `keptPeaks`). Only
 * the main planet counts, and `planet` is the settled one.
 */
export function keepPeak(context: Ctx, planet: Planet | null): void {
  if (!planet || !achievementsOn(roundRules(context))) return;
  const owner = context.players.get(planet.owner);
  if (!owner || context.planets.home(owner.id)?.id !== planet.id) return;
  const byPlayer = keptPeaks.get(context.db) ?? new Map();
  byPlayer.set(
    peakKey(context, owner.id),
    highWater(peaksOf(context, owner.id), valuesOf(context, owner, planet)),
  );
  keptPeaks.set(context.db, byPlayer);
}

function credit(ctx: Ctx, p: Planet, reward: Cost): void {
  p.res.m += reward[0];
  p.res.c += reward[1];
  p.res.d += reward[2];
  ctx.planets.save(p);
}

/** The refusals of the switches (#214; the dispatcher, #579). */
const ACHIEVEMENTS_OFF = 'Achievements sind in dieser Runde deaktiviert.';
const DAILY_OFF = 'Tagesbelohnungen sind in dieser Runde deaktiviert.';

/** The refusals of `claimError` (#214). */
const CLAIM_ERROR: Readonly<Record<ClaimError, string>> = {
  unknown: 'Unbekanntes Achievement.',
  planet: 'Du brauchst einen Planeten.',
  open: 'Dieses Achievement ist noch offen.',
};

/** The refusals of `dailyError` (#214). */
const DAILY_ERROR: Readonly<Record<DailyError, string>> = {
  planet: 'Du brauchst einen Planeten.',
};

const claimAchievement: Handler<'claimAchievement'> = (ctx, u, data) => {
  // Gathered in the order of the checks: the planet only for a known
  // achievement, the progress only with it; the switch came first (#579).
  const achievement = achievementOf(data.id);
  const p = achievement ? settledPlanet(ctx, u.id) : null;
  const progress = p ? recordProgress(ctx, u, p) : {};
  const error = claimError(achievement, p !== null, progress);
  if (error) fail(CLAIM_ERROR[error]);
  const insert = ctx.db
    .prepare('INSERT OR IGNORE INTO achievement_claims VALUES (?, ?)')
    .run(u.id, achievement!.id);
  if (!insert.changes) fail('Diese Belohnung wurde schon abgeholt.');
  credit(ctx, p!, achievement!.reward);
  return 'Achievement-Belohnung abgeholt.';
};

export const claimDailyReward: Handler<'claimDailyReward'> = (live, u) => {
  // One timestamp for the claimed day and the reward, so a claim at UTC
  // midnight does not record one day and credit the next one's reward.
  const at = live.now();
  const ctx: Ctx = { ...live, now: () => at };
  const p = settledPlanet(ctx, u.id);
  const error = dailyError(p !== null);
  if (error) fail(DAILY_ERROR[error]);
  const day = dayOf(ctx);
  recordDay(ctx, u.id, day);
  const update = ctx.db
    .prepare(
      `
    UPDATE daily_rewards SET claimed_day = ?
    WHERE user_id = ? AND last_day = ? AND (claimed_day IS NULL OR claimed_day < ?)
  `,
    )
    .run(day, u.id, day, day);
  if (!update.changes) fail('Die heutige Belohnung wurde schon abgeholt.');
  // The streak no longer changes the reward (#220 D3).
  credit(ctx, p!, rewardNow(ctx).reward);
  return 'Tägliche Belohnung abgeholt.';
};

export function recordAchievementAction(
  ctx: Ctx,
  uid: string,
  action: string,
): void {
  const metric =
    action === 'send' ? 'fleet:send' : action === 'order' ? 'yard:order' : null;
  if (!metric || !roundRules(ctx).achievements) return;
  ctx.db
    .prepare(
      `
    INSERT INTO achievement_progress VALUES (?, ?, 1)
    ON CONFLICT(user_id, metric) DO UPDATE SET value = value + 1
  `,
    )
    .run(uid, metric);
}

export const serverFeature = {
  actions: { claimAchievement, claimDailyReward },
  // Two switches of the round, one for each action (#214, #579).
  switch: [
    {
      name: 'achievements',
      off: ACHIEVEMENTS_OFF,
      actions: ['claimAchievement'],
    },
    { name: 'daily', off: DAILY_OFF, actions: ['claimDailyReward'] },
  ],
  state: {
    order: 130,
    keys: ['achievements'],
    build: (ctx, u, view) => ({
      achievements: achievementState(ctx, u, view.round),
    }),
  } satisfies StatePart<StateShape>,
} satisfies ServerFeature;

/** The progress, the claims and the daily rewards start over with the round. */
export const roundReset = [
  {
    order: 110,
    clears: ['achievement_progress', 'achievement_claims', 'daily_rewards'],
  },
] satisfies readonly RoundReset[];

/** What the deletion of an account does to the tables of this module (#578). */
export const accountDeletion = [
  {
    table: 'achievement_progress',
    handling: 'cascade',
    reason: 'the progress of the account',
  },
  {
    table: 'achievement_claims',
    handling: 'cascade',
    reason: 'its claimed achievements',
  },
  { table: 'daily_rewards', handling: 'cascade', reason: 'its daily rewards' },
] satisfies readonly AccountDeletion[];
