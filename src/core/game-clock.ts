// The game clock (#654): the wall clock plus an offset, or frozen. Pure
// functions on a small state, so the server, the operator command and the
// tests share one definition. The state lives in the database (settings
// `clockFrozen`, `clockSkew`) because the server and `nova` are separate
// processes.

/** `frozen`: the game time (ms) the clock stands at, or null while it runs. `skew`: ms the game clock is ahead of the wall clock while it runs. */
export interface ClockState {
  frozen: number | null;
  skew: number;
}

export const RUNNING: ClockState = { frozen: null, skew: 0 };

/** The game time for a wall time. */
export const gameNow = (state: ClockState, wall: number): number =>
  state.frozen ?? wall + state.skew;

/** Stops the game time where it is; a clock that is paused already stays as it is. */
export const pause = (state: ClockState, wall: number): ClockState =>
  state.frozen === null ? { frozen: wall + state.skew, skew: 0 } : state;

/** Lets it run on from the moment of the pause: nobody loses time, none is skipped. */
export const resume = (state: ClockState, wall: number): ClockState =>
  state.frozen === null ? state : { frozen: null, skew: state.frozen - wall };

/** Moves the game time forward by `ms` (no rewind), paused or running. */
export const advance = (state: ClockState, ms: number): ClockState =>
  state.frozen === null
    ? { frozen: null, skew: state.skew + ms }
    : { frozen: state.frozen + ms, skew: 0 };

const UNITS: Readonly<Record<string, number>> = {
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
};

/** The longest step: one year. Beyond it a typo is more likely than a wish. */
export const MAX_ADVANCE = 365 * UNITS.d!;

/**
 * A duration like `90s`, `15m`, `3h`, `2d` or `1h30m` in ms, or null when the
 * text is not one, is zero, or is longer than a year.
 */
export function parseDuration(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (!/^(\d{1,6}[smhd])+$/.test(t)) return null;
  let total = 0;
  for (const [, n, unit] of t.matchAll(/(\d+)([smhd])/g))
    total += Number(n) * UNITS[unit!]!;
  return total > 0 && total <= MAX_ADVANCE ? total : null;
}

/** A duration for people: `1d 2h 3m 4s`, without the units that are zero. */
export function formatDuration(ms: number): string {
  let rest = Math.floor(Math.abs(ms) / 1000);
  const parts: string[] = [];
  for (const [unit, size] of [
    ['d', 86400],
    ['h', 3600],
    ['m', 60],
    ['s', 1],
  ] as const) {
    const n = Math.floor(rest / size);
    rest -= n * size;
    if (n) parts.push(`${n}${unit}`);
  }
  return parts.join(' ') || '0s';
}
