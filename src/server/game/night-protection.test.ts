// The time zone of the night protection (#519): the zone of the server,
// from `TZ`, UTC without it; the state carries it and the refusal uses it.
import { afterEach, describe, expect, it } from 'vitest';
import { addPlanet, addUser, testCtx } from '../test-helpers.ts';
import { nightOrderRefusal } from './round.ts';
import { serverZone } from './night-protection.ts';
import { stateFor } from './state.ts';

const original = process.env['TZ'];
afterEach(() => {
  if (original === undefined) delete process.env['TZ'];
  else process.env['TZ'] = original;
});

/** 22:30 UTC in summer: 00:30 in Berlin, 22:30 in UTC. */
const ARRIVAL = Date.UTC(2026, 6, 11, 22, 30);

describe('the zone of the night protection (#519)', () => {
  it('is the zone of the process: UTC without TZ, the named one with it', () => {
    delete process.env['TZ'];
    expect(serverZone()).toBe('UTC');
    process.env['TZ'] = 'Europe/Berlin';
    expect(serverZone()).toBe('Europe/Berlin');
  });

  it('decides a refusal in that zone, with the zone named in it', () => {
    const context = testCtx(0);
    context.admin.putSettings([['roundNightProtectionOn', 1]]);
    process.env['TZ'] = 'UTC';
    expect(nightOrderRefusal(context, 'attack', ARRIVAL)).toBeNull();
    process.env['TZ'] = 'Europe/Berlin';
    expect(nightOrderRefusal(context, 'attack', ARRIVAL)).toBe(
      'Nachtruhe von 00:00 bis 07:00 Uhr (Europe/Berlin). In dieser Zeit darf der Angriff nicht ankommen.',
    );
  });

  it('is in the state of every player, for the browser', () => {
    const context = testCtx(0);
    const anna = addUser(context, 'Anna');
    addPlanet(context, anna.id);
    process.env['TZ'] = 'Europe/Berlin';
    expect(stateFor(context, anna).timeZone).toBe('Europe/Berlin');
  });
});
