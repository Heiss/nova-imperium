// The daily reward of #220 (owner, 2026-11-16, „Geklärt“): the median
// hourly production of all players times the minutes of the day of the
// round. Since #479 (owner, 2026-11-28 and 2026-11-30) the day of the reward
// changes at 00:05 UTC, and the median is fixed once a day at 00:05 UTC
// without the weakest share of the players by total points. Pure functions;
// the server collects the production and the points.
import type { Cost } from './types.ts';

const DAY = 86_400_000;

/** The day of the reward changes at 00:05 UTC (#479, owner, 2026-11-30). */
export const REWARD_SHIFT = 5 * 60_000;

/** The day of the reward at `now`: whole days since the epoch, each from 00:05 UTC. */
export const rewardDayOf = (now: number): number =>
  Math.floor((now - REWARD_SHIFT) / DAY);

/** When the reward day `day` starts: 00:05 UTC. */
export const rewardDayStart = (day: number): number => day * DAY + REWARD_SHIFT;

/** From this day of the round on, the reward is 90 minutes of production. */
export const LAST_RISING_DAY = 30;

/**
 * The day of the round at `now`, from 1 (#220). It changes at 00:05 UTC
 * (#479), like the streak and the claim; a time before the start counts as
 * day 1.
 */
export function roundDay(start: number, now: number): number {
  return Math.max(1, rewardDayOf(now) - rewardDayOf(start) + 1);
}

/**
 * The minutes of production that day `day` (from 1) of the round gives:
 * round(30 + 60 · ln(d) / ln(30)) up to day 30, then 90 (owner, #220;
 * rounding to the nearest whole minute is [V]).
 */
export function rewardMinutes(day: number): number {
  const d = Math.min(day, LAST_RISING_DAY);
  return Math.round(30 + (60 * Math.log(d)) / Math.log(LAST_RISING_DAY));
}

/** The median; of an even count the mean of the two middle values, of none 0. */
export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * How many of `count` players the weakest `share` % are, rounded half up
 * (kaufmännisch, #479: 9 → 1, 4 → 0, 20 → 2 at 10 %); in whole numbers, so
 * no floating point decides a half.
 */
export const leftOut = (count: number, share: number): number =>
  Math.floor((count * share + 50) / 100);

/**
 * The players that count for the median (#479): without the weakest `share`
 * % by total points, in the order of their points and then of their id, so
 * equal points give the same result on every run ([V]).
 */
export function counted<P extends { id: string }>(
  players: readonly P[],
  points: Readonly<Record<string, number>>,
  share: number,
): P[] {
  // The rank of each id in the order of its code units, the same in every
  // locale (the default sort).
  const rank = new Map(
    players
      .map((player) => player.id)
      .sort()
      .map((id, index) => [id, index]),
  );
  const sorted = [...players].sort(
    (one, other) =>
      (points[one.id] ?? 0) - (points[other.id] ?? 0) ||
      rank.get(one.id)! - rank.get(other.id)!,
  );
  return sorted.slice(leftOut(sorted.length, share));
}

/** The hourly production of one planet or moon and its owner. */
export interface PlanetOutput {
  owner: string;
  m: number;
  c: number;
  d: number;
}

/** Per player the sum of the hourly production of all their planets, for each resource. */
export function playerOutputs(planets: readonly PlanetOutput[]): Cost[] {
  const sums = new Map<string, Cost>();
  for (const p of planets) {
    const [m, c, d] = sums.get(p.owner) ?? [0, 0, 0];
    sums.set(p.owner, [m + p.m, c + p.c, d + p.d]);
  }
  return [...sums.values()];
}

/** The median of the players' hourly production, for each resource. */
export function medianOutput(players: readonly Cost[]): Cost {
  return [
    median(players.map((p) => p[0])),
    median(players.map((p) => p[1])),
    median(players.map((p) => p[2])),
  ];
}

/**
 * The reward of day `day` of the round: the median hourly production times
 * its minutes, in whole resources rounded down and never below 0 ([V]).
 * No cap: it is credited above the storage too (owner, #220 D5).
 */
export function dailyReward(output: Cost, day: number): Cost {
  const minutes = rewardMinutes(day);
  const share = (perHour: number): number =>
    Math.max(0, Math.floor((perHour * minutes) / 60));
  return [share(output[0]), share(output[1]), share(output[2])];
}
