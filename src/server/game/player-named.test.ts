// The lookup of a player by the name a client typed (#581, owner, 2026-12-03):
// a name over the limit is answered exactly like an unknown name, without a
// query of the database. Every place that takes a name asks it here.
import { describe, expect, it, vi } from 'vitest';
import { MAX_PLAYER_NAME } from '../../core/player-name.ts';
import * as auth from '../auth.ts';
import { addUser, testCtx } from '../test-helpers.ts';
import { runAction } from './dispatch.ts';
import { playerNamed } from './player-named.ts';

/** A name of 64 KB, the size of the largest body the server reads. */
const HUGE = 'x'.repeat(65536);

function world() {
  const context = testCtx();
  addUser(context, 'Anna');
  addUser(context, 'Bert');
  const lookup = vi.spyOn(context.players, 'byName');
  return { context, lookup };
}

const refusal = (attempt: () => unknown): string => {
  try {
    attempt();
  } catch (error) {
    return (error as Error).message;
  }
  return 'not refused';
};

describe('a player by the name typed (#581)', () => {
  it('finds a player by any case and trims the name', () => {
    const { context } = world();
    expect(playerNamed(context, ' bert ')?.id).toBe('u_Bert');
    expect(playerNamed(context, 'Nobody')).toBeNull();
    expect(playerNamed(context, undefined)).toBeNull();
  });

  it('answers a name over the limit like an unknown one, without a query', () => {
    const { context, lookup } = world();
    expect(playerNamed(context, 'x'.repeat(MAX_PLAYER_NAME + 1))).toBeNull();
    expect(playerNamed(context, HUGE)).toBeNull();
    expect(lookup).not.toHaveBeenCalled();
    expect(playerNamed(context, 'x'.repeat(MAX_PLAYER_NAME))).toBeNull();
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it('is the lookup of the friend request, the messages and the login', () => {
    const { context, lookup } = world();
    const unknown = (type: string) =>
      refusal(() =>
        runAction(context, 'u_Anna', { type, name: 'Nobody', text: 'x' }),
      );
    for (const type of [
      'requestFriend',
      'sendPrivateMessage',
      'blockPlayer',
      'openPrivateConversation',
    ]) {
      lookup.mockClear();
      const huge = refusal(() =>
        runAction(context, 'u_Anna', { type, name: HUGE, text: 'x' }),
      );
      expect(lookup, type).not.toHaveBeenCalled();
      expect(huge, type).toBe(unknown(type));
    }
    lookup.mockClear();
    const known = refusal(() => auth.login(context, 'Nobody', 'pass1234'));
    lookup.mockClear();
    expect(refusal(() => auth.login(context, HUGE, 'pass1234'))).toBe(known);
    expect(lookup).not.toHaveBeenCalled();
  });
});
