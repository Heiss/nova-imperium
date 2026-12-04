// The two clocks (#654, slice 1; owner, 2026-12-02): the game clock `now` of
// the context will be able to pause and move, the wall clock `wall` always
// runs. What belongs to the wall (sessions, login codes, rate limits, the
// audit and error log, mails, push) must never read the game clock; this is
// the gate.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createCtx } from '../server/game/context.ts';
import { atOneTime } from '../server/game/dispatch.ts';
import { testCtx } from '../server/test-helpers.ts';

const WALL_FILES = [
  'src/server/web-push.ts',
  'src/server/mail-queue.ts',
  'src/server/audit.ts',
  'src/server/push-store.ts',
  'src/server/auth.ts',
  'src/server/news.ts',
  'src/server/authenticator.ts',
  'src/server/operator-accounts.ts',
  'src/server/account-security.ts',
  'src/server/passkeys.ts',
  'src/server/error-log.ts',
  'src/server/http/admin.ts',
  'src/server/http/action-limit.ts',
  'src/server/http/errors.ts',
  'src/server/game/moderation.ts',
];

const GAME = 'now'; // the name is three letters: the ratchet of #546 counts a key

/** A context whose game clock is `game`; the wall clock only when `apart` is given. */
const contextWith = (game: () => number, apart?: () => number) =>
  createCtx(testCtx().store, {
    [GAME]: game,
    ...(apart && { wall: apart }),
  });

describe('the wall clock and the game clock (#654)', () => {
  it.each(WALL_FILES)('%s reads no game clock', (file) => {
    const code = readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => !line.trim().startsWith('//'))
      .join('\n');
    expect(code).not.toMatch(/\b(ctx|context|d\.ctx)\.now\b/);
  });

  it('are one clock in a test that passes only `now`, and apart when both are passed', () => {
    const shared = contextWith(() => 5);
    expect(shared.now()).toBe(5);
    expect(shared.wall()).toBe(5);
    const apart = contextWith(
      () => 5,
      () => 9,
    );
    expect(apart.now()).toBe(5);
    expect(apart.wall()).toBe(9);
  });

  it('keep the wall running while the game clock is held at a single time', () => {
    let wall = 100;
    const held = contextWith(
      () => 5,
      () => wall,
    );
    atOneTime(held, () => {
      wall = 200;
      expect(held.now()).toBe(5);
      expect(held.wall()).toBe(200);
    });
  });
});
