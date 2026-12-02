// The mails sent again later (#541): queued, tried at every sweep that finds
// them due, sent or given up after a week; what became of each is an audit
// entry without the address.
import { describe, expect, it } from 'vitest';
import type { Mail } from './mail.ts';
import { roundReset } from './db/repos/mail-queue.ts';
import { GIVE_UP_MS, queueMail, RETRY_MS, sendQueued } from './mail-queue.ts';
import { testCtx } from './test-helpers.ts';

const MAIL: Mail = { to: 'a@example.org', subject: 'S', text: 'T' };

const rows = (ctx: ReturnType<typeof testCtx>) =>
  ctx.db
    .prepare('SELECT recipient, purpose, due, attempts FROM mail_queue')
    .all();

const audit = (ctx: ReturnType<typeof testCtx>) =>
  ctx.db
    .prepare('SELECT category, action, outcome, detail FROM audit_events')
    .all();

describe('the mail queue (#541)', () => {
  it('sends a due mail, deletes it and audits it without the address', async () => {
    const ctx = testCtx(1_000_000);
    queueMail(ctx, MAIL, 'deleteAccount');
    expect(rows(ctx)).toEqual([
      {
        recipient: 'a@example.org',
        purpose: 'deleteAccount',
        due: 1_000_000,
        attempts: 0,
      },
    ]);
    const sent: Mail[] = [];
    expect(await sendQueued(ctx, async (m) => void sent.push(m))).toEqual({
      sent: 1,
      waiting: 0,
      given: 0,
    });
    expect(sent).toEqual([MAIL]);
    expect(rows(ctx)).toEqual([]);
    expect(audit(ctx)).toEqual([
      {
        category: 'system',
        action: 'deleteAccountMail',
        outcome: 'ok',
        detail: '{}',
      },
    ]);
  });

  it('waits an hour after a failure or without SMTP, and only what is due', async () => {
    const ctx = testCtx(1_000_000);
    queueMail(ctx, MAIL, 'deleteAccount');
    const failing = async () => {
      throw new Error('down');
    };
    expect(await sendQueued(ctx, failing)).toEqual({
      sent: 0,
      waiting: 1,
      given: 0,
    });
    expect(rows(ctx)).toMatchObject([
      { due: 1_000_000 + RETRY_MS, attempts: 1 },
    ]);
    // Not due yet: no try.
    const tried: Mail[] = [];
    ctx.clock.t += RETRY_MS - 1;
    expect(await sendQueued(ctx, async (m) => void tried.push(m))).toEqual({
      sent: 0,
      waiting: 0,
      given: 0,
    });
    expect(tried).toEqual([]);
    ctx.clock.t += 1;
    expect(await sendQueued(ctx, null)).toEqual({
      sent: 0,
      waiting: 1,
      given: 0,
    });
    expect(rows(ctx)).toMatchObject([{ attempts: 2 }]);
    expect(audit(ctx)).toEqual([]);
  });

  it('sends a mail once while two sweeps overlap on a slow SMTP server (#570)', async () => {
    const ctx = testCtx(1_000_000);
    queueMail(ctx, MAIL, 'deleteAccount');
    const sent: Mail[] = [];
    let release = (): void => {};
    const slow = (m: Mail): Promise<void> => {
      sent.push(m);
      return new Promise((resolve) => (release = resolve));
    };
    const first = sendQueued(ctx, slow);
    const second = sendQueued(ctx, slow);
    release();
    const results = await Promise.all([first, second]);
    expect(sent).toEqual([MAIL]);
    expect(results.map((r) => r.sent).sort()).toEqual([0, 1]);
    expect(rows(ctx)).toEqual([]);
  });

  it('gives a mail up at exactly a week', async () => {
    const ctx = testCtx(1_000_000);
    queueMail(ctx, MAIL, 'deleteAccount');
    ctx.clock.t += GIVE_UP_MS;
    expect((await sendQueued(ctx, null)).given).toBe(1);
  });

  it('gives a mail up after a week, audited as an error', async () => {
    const ctx = testCtx(1_000_000);
    queueMail(ctx, MAIL, 'deleteAccount');
    ctx.clock.t += GIVE_UP_MS - 1;
    expect((await sendQueued(ctx, null)).waiting).toBe(1);
    ctx.clock.t += RETRY_MS;
    expect(await sendQueued(ctx, null)).toEqual({
      sent: 0,
      waiting: 0,
      given: 1,
    });
    expect(rows(ctx)).toEqual([]);
    expect(audit(ctx)).toMatchObject([
      { action: 'deleteAccountMail', outcome: 'error', detail: '{}' },
    ]);
    expect(GIVE_UP_MS).toBe(7 * 86_400_000);
    expect(RETRY_MS).toBe(3_600_000);
  });

  it('tries the oldest first and keeps the queue over a new round', async () => {
    const ctx = testCtx(1_000_000);
    queueMail(ctx, { ...MAIL, to: 'first@example.org' }, 'deleteAccount');
    ctx.clock.t += 1;
    queueMail(ctx, { ...MAIL, to: 'second@example.org' }, 'deleteAccount');
    const order: string[] = [];
    await sendQueued(ctx, async (m) => void order.push(m.to));
    expect(order).toEqual(['first@example.org', 'second@example.org']);
    expect(roundReset).toEqual([{ keeps: ['mail_queue'] }]);
  });
});
