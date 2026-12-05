// The time zone of the night protection (#519; owner, 2026-11-30): the zone
// of the server, which Node reads from `TZ` (UTC without it). The hours the
// admin chooses hold exactly in that zone, also across daylight saving time.
import type { StateShape } from '../../core/state/night-protection.ts';
import type { ServerFeature, StatePart } from './feature.ts';

/** The time zone of this process. */
export const serverZone = (): string =>
  new Intl.DateTimeFormat().resolvedOptions().timeZone;

export const serverFeature = {
  state: {
    // The next free ten above the highest (260).
    order: 270,
    keys: ['timeZone'],
    build: () => ({ timeZone: serverZone() }),
  } satisfies StatePart<StateShape>,
} satisfies ServerFeature;
