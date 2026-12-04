import { describe, expect, it } from 'vitest';
import { addUser, testCtx } from '../../test-helpers.ts';

// The push kinds switched off (#480, D7: the SQL of push-options.ts).
describe('push-off repository', () => {
  it('replaces what a player switched off, and nobody else`s', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    addUser(ctx, 'Bert');
    ctx.pushOff.replace('u_Anna', ['a', 'b']);
    ctx.pushOff.replace('u_Bert', ['c']);
    expect(ctx.pushOff.topics('u_Anna').sort()).toEqual(['a', 'b']);
    ctx.pushOff.replace('u_Anna', ['b']);
    expect(ctx.pushOff.topics('u_Anna')).toEqual(['b']);
    ctx.pushOff.replace('u_Anna', []);
    expect(ctx.pushOff.topics('u_Anna')).toEqual([]);
    expect(ctx.pushOff.topics('u_Bert')).toEqual(['c']);
    ctx.db.close();
  });
});
