// The game clock (#654): the wall clock plus an offset, or frozen. Pure
// functions on a small state, so the server, the operator command and the
// tests share one definition. The state lives in the database (settings
// `clockFrozen`, `clockSkew`) because the server and `nova` are separate
// processes.

/** `frozen`: the game time (millis) the clock stands at, or null while it runs. `skew`: millis the game clock is ahead of the wall clock while it runs. */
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

/** Moves the game time forward by `millis` (no rewind), paused or running. */
export const advance = (state: ClockState, millis: number): ClockState =>
  state.frozen === null
    ? { frozen: null, skew: state.skew + millis }
    : { frozen: state.frozen + millis, skew: 0 };

/** Milliseconds of a unit letter of `parseDuration`. */
const unitMillis = (unit: string): number =>
  unit === 's'
    ? 1000
    : unit === 'm'
      ? 60_000
      : unit === 'h'
        ? 3_600_000
        : 86_400_000;

/** The longest step: one year. Beyond it a typo is more likely than a wish. */
export const MAX_ADVANCE = 365 * 86_400_000;

/**
 * A duration like `90s`, `15m`, `3h`, `2d` or `1h30m` in ms, or null when the
 * text is not one, is zero, or is longer than a year.
 */
export function parseDuration(text: string): number | null {
  const lower = text.trim().toLowerCase();
  if (!/^(\d{1,6}[smhd])+$/.test(lower)) return null;
  let total = 0;
  for (const match of lower.matchAll(/(\d{1,6})([smhd])/g))
    total += Number(match[1]) * unitMillis(match[2] ?? 's');
  return total > 0 && total <= MAX_ADVANCE ? total : null;
}

const STEPS: readonly (readonly [string, number])[] = [
  ['d', 86_400],
  ['h', 3600],
  ['m', 60],
  ['s', 1],
];

/** A duration for people: `1d 2h 3m 4s`, without the units that are zero. */
export function formatDuration(millis: number): string {
  let rest = Math.floor(Math.abs(millis) / 1000);
  const parts: string[] = [];
  for (const [unit, size] of STEPS) {
    const count = Math.floor(rest / size);
    rest -= count * size;
    if (count) parts.push(`${count}${unit}`);
  }
  return parts.join(' ') || '0s';
}
