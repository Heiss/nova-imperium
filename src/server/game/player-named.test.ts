// The lookup of a player by the name a client typed (#581, owner, 2026-12-03):
// a name over the limit is answered exactly like an unknown name, without a
// query of the database. Every place that takes a name asks it here.
import { describe, expect, it, vi } from 'vitest';
import { MAX_PLAYER_NAME } from '../../core/player-name.ts';
import * as auth from '../auth.ts';
import { start } from '../../test/http.ts';
import { nameKey } from '../name-key.ts';
import { addUser, testCtx } from '../test-helpers.ts';
import { privateMessageState } from './private-messages.ts';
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

describe('a name over the limit is not segmented, and the lookups are complete (#581, review of #663)', () => {
  it('answers a name of 64 KB without segmenting it', () => {
    const { context } = world();
    const segment = vi.spyOn(Intl.Segmenter.prototype, 'segment');
    expect(playerNamed(context, HUGE)).toBeNull();
    expect(playerNamed(context, 'a' + '\u0301'.repeat(30000))).toBeNull();
    expect(segment).not.toHaveBeenCalled();
    segment.mockRestore();
  });

  it('asks no query for the open conversation of a name over the limit, on every state poll', () => {
    const { context, lookup } = world();
    privateMessageState(context, 'u_Anna', { name: HUGE, after: 0 });
    expect(lookup).not.toHaveBeenCalled();
    privateMessageState(context, 'u_Anna', { name: 'Bert', after: 0 });
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it('answers POST /api/login with a name of 60 KB like an unknown name, without a query', async () => {
    const server = await start();
    addUser(server.ctx, 'Anna');
    const lookup = vi.spyOn(server.ctx.players, 'byName');
    const unknown = await server.call('POST', '/api/login', {
      name: 'Nobody',
      password: 'secret1',
    });
    lookup.mockClear();
    // The body of a request may have 64 KB, and the name is most of it.
    const huge = await server.call('POST', '/api/login', {
      name: 'x'.repeat(60000),
      password: 'secret1',
    });
    expect(huge.status).toBe(unknown.status);
    expect(lookup).not.toHaveBeenCalled();
  });

  it('finds a player stored without the joiner by the name typed with it, and the other way round', () => {
    const context = testCtx();
    const family = '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}';
    const stored = family.replaceAll('\u200d', '');
    addUser(context, 'Old' + stored);
    addUser(context, 'New' + family);
    expect(playerNamed(context, 'Old' + family)?.name).toBe('Old' + stored);
    expect(playerNamed(context, 'old' + family)?.name).toBe('Old' + stored);
    expect(playerNamed(context, 'New' + stored)?.name).toBe('New' + family);
    expect(playerNamed(context, 'New' + family)?.name).toBe('New' + family);
    expect(playerNamed(context, 'Newer' + family)).toBeNull();
  });

  it('counts the name with and without the joiner as one name', () => {
    const family = '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}';
    expect(nameKey('Fam' + family)).toBe(
      nameKey('Fam' + family.replaceAll('\u200d', '')),
    );
  });
});

describe('the edges of the lookup (#581, re-review of #663)', () => {
  it('takes two stored names that differ only by the joiner as ambiguous for a third spelling', () => {
    const context = testCtx();
    const father = '\u{1F468}';
    const woman = '\u{1F469}';
    const girl = '\u{1F467}';
    const joined = `Fam${father}\u200d${woman}\u200d${girl}`;
    const bare = `Fam${father}${woman}${girl}`;
    const half = `Fam${father}\u200d${woman}${girl}`;
    addUser(context, joined);
    addUser(context, bare);
    expect(playerNamed(context, joined)?.name).toBe(joined);
    expect(playerNamed(context, bare)?.name).toBe(bare);
    expect(playerNamed(context, half)).toBeNull();
  });

  it('asks no query for an empty name, but for a short one, as before #581', () => {
    const { context, lookup } = world();
    addUser(context, '\u200d');
    addUser(context, '\u{1F600}');
    lookup.mockClear();
    expect(playerNamed(context, '')).toBeNull();
    expect(playerNamed(context, '   ')).toBeNull();
    expect(lookup).not.toHaveBeenCalled();
    expect(playerNamed(context, '\u{1F600}')?.name).toBe('\u{1F600}');
    expect(playerNamed(context, 'A')).toBeNull();
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it('shows the open conversation under the stored name of the player', () => {
    const { context } = world();
    const open = (name: string) =>
      privateMessageState(context, 'u_Anna', { name, after: 0 }).open;
    expect(open('bert')?.with).toBe('Bert');
    expect(open('Bert')?.with).toBe('Bert');
    expect(open('Nobody')).toBeUndefined();
    expect(open('')?.with).toBeNull();
  });
});
