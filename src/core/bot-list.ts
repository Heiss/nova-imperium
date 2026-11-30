// The signals of the list „auffällige Spieler“ (#468, S2; owner, 2026-11-28,
// decisions 1 and 2): worked out for every player from what the server keeps
// anyway, over the last 24 hours, each against a threshold of the admin's
// settings (src/core/bot-brake.ts). A player is on the list while at least
// one signal is over its threshold. Only the actions the player starts count
// (`change` and `click`, the play actions of #335), so what the page sends by
// itself makes no rhythm; the hits of the action limit are the notes of #328
// (at most one an hour).
import { countsAsPlayAction } from './action-kind.ts';
import type { BotValues } from './bot-brake.ts';
import { type Action, LIMIT_ACTION } from './bot-hints.ts';
import type { Interval } from './playtime.ts';

const HOUR_MS = 3600000;

/** The window of the signals: the last 24 hours [V]. */
export const LIST_WINDOW_MS = 24 * HOUR_MS;

/** The kinds of signal, in the order the list shows them. */
export type SignalKey = 'outside' | 'limit' | 'rhythm' | 'clock';

/** One signal over its threshold: its value and the threshold it passed. */
export interface Signal {
  key: SignalKey;
  value: number;
  threshold: number;
}

const playing = (t: number, intervals: readonly Interval[]): boolean =>
  intervals.some((i) => i.start <= t && t <= i.end);

/** The value at the share `p` of the sorted list (the nearest rank). */
const rank = (sorted: readonly number[], p: number): number =>
  sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)]!;

/** The width of the middle half of the gaps between the sorted times, in ms. */
function spread(times: readonly number[]): number {
  const gaps = times
    .slice(1)
    .map((t, i) => t - times[i]!)
    .sort((a, b) => a - b);
  return rank(gaps, 0.75) - rank(gaps, 0.25);
}

/** The hours of the last 24 with at least one of the times. */
const hoursWith = (times: readonly number[], now: number): number =>
  new Set(times.map((t) => Math.floor((now - t) / HOUR_MS))).size;

/**
 * The signals of one player over their thresholds, in their order; none
 * while the player is not conspicuous. `actions` are the player's game
 * actions of the audit log, `intervals` the intervals of active play time;
 * only the last 24 hours up to `now` count.
 */
export function botSignals(
  actions: readonly Action[],
  intervals: readonly Interval[],
  now: number,
  v: BotValues,
): Signal[] {
  const recent = actions.filter(
    (a) => a.time > now - LIST_WINDOW_MS && a.time <= now,
  );
  const times = recent
    .filter((a) => countsAsPlayAction(a.action))
    .map((a) => a.time)
    .sort((a, b) => a - b);
  const hits = recent.filter((a) => a.action === LIMIT_ACTION).length;
  const out: Signal[] = [];
  const add = (key: SignalKey, value: number, threshold: number): void => {
    out.push({ key, value, threshold });
  };
  if (times.length && times.length >= v.botOutsideMin!) {
    const outside = times.filter((t) => !playing(t, intervals)).length;
    const share = Math.floor((100 * outside) / times.length);
    if (share >= v.botOutsideShare!) add('outside', share, v.botOutsideShare!);
  }
  if (hits >= v.botLimitHits!) add('limit', hits, v.botLimitHits!);
  if (times.length - 1 >= v.botRhythmMin!) {
    const width = spread(times);
    if (width <= v.botRhythmMs!) add('rhythm', width, v.botRhythmMs!);
  }
  const hours = hoursWith(times, now);
  if (hours >= v.botClockHours!) add('clock', hours, v.botClockHours!);
  return out;
}

/** The line of a signal in the list [V]. */
export function signalLine(s: Signal): string {
  switch (s.key) {
    case 'outside':
      return `Ohne aktive Spielzeit: ${s.value} % der Aktionen (ab ${s.threshold} %)`;
    case 'limit':
      return `Aktionsgrenze: ${s.value} Treffer (ab ${s.threshold})`;
    case 'rhythm':
      return `Gleichmäßiger Takt: mittlere Hälfte ${s.value} ms breit (bis ${s.threshold} ms)`;
    case 'clock':
      return `Rund um die Uhr: Aktionen in ${s.value} von 24 Stunden (ab ${s.threshold})`;
  }
}

/** The report to a player who lands on the list, the owner's words (comment 3). */
export const LIST_REPORT = {
  title: 'Hinweis der Spielleitung',
  text: 'Hinweis der Spielleitung: Bei deinem Konto sind Aktionen aufgefallen, die nach Automatisierung aussehen. Das Spiel darf nicht von einer KI oder einem Programm bedient werden (Lexicanum „Fair spielen“). Die Spielleitung prüft das.',
} as const;
