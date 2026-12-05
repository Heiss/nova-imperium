import { describe, expect, it } from 'vitest';
import { addUser, testCtx } from '../../test-helpers.ts';

// The push kinds switched off (#480, D7: the SQL of push-options.ts).
describe('push-off repository', () => {
  it('replaces what a player switched off, and nobody else`s', () => {
    const context = testCtx();
    addUser(context, 'Anna');
    addUser(context, 'Bert');
    context.pushOff.replace('u_Anna', ['a', 'b']);
    context.pushOff.replace('u_Bert', ['c']);
    expect(context.pushOff.topics('u_Anna').sort()).toEqual(['a', 'b']);
    context.pushOff.replace('u_Anna', ['b']);
    expect(context.pushOff.topics('u_Anna')).toEqual(['b']);
    context.pushOff.replace('u_Anna', []);
    expect(context.pushOff.topics('u_Anna')).toEqual([]);
    expect(context.pushOff.topics('u_Bert')).toEqual(['c']);
    context.db.close();
  });
});
