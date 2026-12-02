// The mails sent again later (#541): queued, tried at every sweep that finds
// them due, sent or given up after a week; what became of each is an audit
// entry without the address.
import { describe, expect, it } from 'vitest';
import type { Mail } from './mail.ts';
import { roundReset } from './db/repos/mail-queue.ts';
import { GIVE_UP_MS, queueMail, RETRY_MS, sendQueued } from './mail-queue.ts';
import { setClock, testCtx } from './test-helpers.ts';

const MAIL: Mail = { ['to']: 'a@example.org', subject: 'S', text: 'T' };

const rows = (context: ReturnType<typeof testCtx>) =>
  context.db
    .prepare('SELECT recipient, purpose, due, attempts FROM mail_queue')
    .all();

const audit = (context: ReturnType<typeof testCtx>) =>
  context.db
    .prepare('SELECT category, action, outcome, detail FROM audit_events')
    .all();

describe('the mail queue (#541)', () => {
  it('sends a due mail, deletes it and audits it without the address', async () => {
    const context = testCtx(1_000_000);
    queueMail(context, MAIL, 'deleteAccount');
    expect(rows(context)).toEqual([
      {
        recipient: 'a@example.org',
        purpose: 'deleteAccount',
        ['due']: 1_000_000,
        attempts: 0,
      },
    ]);
    const sent: Mail[] = [];
    expect(
      await sendQueued(context, async (member) => void sent.push(member)),
    ).toEqual({
      sent: 1,
      waiting: 0,
      given: 0,
    });
    expect(sent).toEqual([MAIL]);
    expect(rows(context)).toEqual([]);
    expect(audit(context)).toEqual([
      {
        category: 'system',
        action: 'deleteAccountMail',
        outcome: 'ok',
        detail: '{}',
      },
    ]);
  });

  it('waits an hour after a failure or without SMTP, and only what is due', async () => {
    const context = testCtx(1_000_000);
    queueMail(context, MAIL, 'deleteAccount');
    const failing = async () => {
      throw new Error('down');
    };
    expect(await sendQueued(context, failing)).toEqual({
      sent: 0,
      waiting: 1,
      given: 0,
    });
    expect(rows(context)).toMatchObject([
      { ['due']: 1_000_000 + RETRY_MS, attempts: 1 },
    ]);
    // Not due yet: no try.
    const tried: Mail[] = [];
    setClock(context, context.now() + RETRY_MS - 1);
    expect(
      await sendQueued(context, async (member) => void tried.push(member)),
    ).toEqual({
      sent: 0,
      waiting: 0,
      given: 0,
    });
    expect(tried).toEqual([]);
    setClock(context, context.now() + 1);
    expect(await sendQueued(context, null)).toEqual({
      sent: 0,
      waiting: 1,
      given: 0,
    });
    expect(rows(context)).toMatchObject([{ attempts: 2 }]);
    expect(audit(context)).toEqual([]);
  });

  it('sends a mail once while two sweeps overlap on a slow SMTP server (#570)', async () => {
    const context = testCtx(1_000_000);
    queueMail(context, MAIL, 'deleteAccount');
    const sent: Mail[] = [];
    let release = (): void => {};
    const slow = (member: Mail): Promise<void> => {
      sent.push(member);
      return new Promise((resolve) => (release = resolve));
    };
    const first = sendQueued(context, slow);
    const second = sendQueued(context, slow);
    release();
    const results = await Promise.all([first, second]);
    expect(sent).toEqual([MAIL]);
    expect(results.map((result) => result.sent).sort()).toEqual([0, 1]);
    expect(rows(context)).toEqual([]);
  });

  it('gives a mail up at exactly a week', async () => {
    const context = testCtx(1_000_000);
    queueMail(context, MAIL, 'deleteAccount');
    setClock(context, context.now() + GIVE_UP_MS);
    expect((await sendQueued(context, null)).given).toBe(1);
  });

  it('gives a mail up after a week, audited as an error', async () => {
    const context = testCtx(1_000_000);
    queueMail(context, MAIL, 'deleteAccount');
    setClock(context, context.now() + GIVE_UP_MS - 1);
    expect((await sendQueued(context, null)).waiting).toBe(1);
    setClock(context, context.now() + RETRY_MS);
    expect(await sendQueued(context, null)).toEqual({
      sent: 0,
      waiting: 0,
      given: 1,
    });
    expect(rows(context)).toEqual([]);
    expect(audit(context)).toMatchObject([
      { action: 'deleteAccountMail', outcome: 'error', detail: '{}' },
    ]);
    expect(GIVE_UP_MS).toBe(7 * 86_400_000);
    expect(RETRY_MS).toBe(3_600_000);
  });

  it('tries the oldest first and keeps the queue over a new round', async () => {
    const context = testCtx(1_000_000);
    queueMail(
      context,
      { ...MAIL, ['to']: 'first@example.org' },
      'deleteAccount',
    );
    setClock(context, context.now() + 1);
    queueMail(
      context,
      { ...MAIL, ['to']: 'second@example.org' },
      'deleteAccount',
    );
    const order: string[] = [];
    await sendQueued(context, async (member) => void order.push(member.to));
    expect(order).toEqual(['first@example.org', 'second@example.org']);
    expect(roundReset).toEqual([{ keeps: ['mail_queue'] }]);
  });
});
