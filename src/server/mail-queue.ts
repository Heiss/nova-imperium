// The mails sent again later (#541; owner, 2026-12-01, PR #570): a mail
// that could not be sent at once (no answer of the SMTP server, no SMTP set
// up yet) waits in `mail_queue` and is tried again with the hourly sweep,
// like the push queue, for at most a week [V]. What becomes of it is an
// audit entry `system` / `<purpose>Mail`: `ok` when it was sent, `error`
// when it was given up; never the address or the text.
import { DAY, record } from './audit.ts';
import type { Ctx } from './game/context.ts';
import type { Mail, Mailer } from './mail.ts';
import type { RoundReset } from './db/round-reset.ts';

/** How long a mail waits for the next try [V]. */
export const RETRY_MS = 60 * 60_000;
/** How long a mail is tried before it is given up [V]. */
export const GIVE_UP_MS = 7 * DAY;

interface Row {
  id: number;
  recipient: string;
  subject: string;
  text: string;
  purpose: string;
  created: number;
}

/** Puts a mail into the queue, to be tried at the next sweep. */
export function queueMail(ctx: Ctx, mail: Mail, purpose: string): void {
  const now = ctx.now();
  ctx.db
    .prepare(
      `INSERT INTO mail_queue (recipient, subject, text, purpose, created, due)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(mail.to, mail.subject, mail.text, purpose, now, now);
}

/** What one sweep of the queue did. */
export interface QueueResult {
  sent: number;
  waiting: number;
  given: number;
}

const entry = (purpose: string) => ({
  category: 'system' as const,
  action: `${purpose}Mail`,
});

/** Tries every due mail once; without a mailer each waits on. */
export async function sendQueued(
  ctx: Ctx,
  mailer: Mailer | null,
): Promise<QueueResult> {
  const now = ctx.now();
  const rows = claim(ctx, now);
  const result: QueueResult = { sent: 0, waiting: 0, given: 0 };
  for (const r of rows) {
    if (await sent(mailer, r)) {
      ctx.db.prepare('DELETE FROM mail_queue WHERE id = ?').run(r.id);
      record(ctx, entry(r.purpose));
      result.sent++;
    } else if (now - r.created >= GIVE_UP_MS) {
      ctx.db.prepare('DELETE FROM mail_queue WHERE id = ?').run(r.id);
      record(ctx, entry(r.purpose), 'error');
      result.given++;
    } else {
      ctx.db
        .prepare(
          'UPDATE mail_queue SET due = ?, attempts = attempts + 1 WHERE id = ?',
        )
        .run(now + RETRY_MS, r.id);
      result.waiting++;
    }
  }
  return result;
}

/**
 * The due mails, claimed for this sweep (#570): their next try moves an hour
 * on before the first is sent, so a sweep that starts while this one waits
 * for a slow SMTP server finds none of them due. Read and claimed in one
 * transaction; a mail of a sweep that dies on the way is tried an hour later.
 */
function claim(ctx: Ctx, now: number): Row[] {
  return ctx.tx(() => {
    const rows = ctx.db
      .prepare(
        'SELECT id, recipient, subject, text, purpose, created FROM mail_queue WHERE due <= ? ORDER BY due, id',
      )
      .all(now) as Row[];
    const later = ctx.db.prepare('UPDATE mail_queue SET due = ? WHERE id = ?');
    for (const r of rows) later.run(now + RETRY_MS, r.id);
    return rows;
  });
}

/** Whether the mail of the row went out. */
async function sent(mailer: Mailer | null, r: Row): Promise<boolean> {
  if (!mailer) return false;
  try {
    await mailer({ to: r.recipient, subject: r.subject, text: r.text });
    return true;
  } catch {
    return false;
  }
}

/** The queue outlives a round: a mail of the round before is still owed. */
export const roundReset: readonly RoundReset[] = [{ keeps: ['mail_queue'] }];
