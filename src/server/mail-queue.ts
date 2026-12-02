// The mails sent again later (#541; owner, 2026-12-01, PR #570): a mail
// that could not be sent at once (no answer of the SMTP server, no SMTP set
// up yet) waits in `mail_queue` and is tried again with the hourly sweep,
// like the push queue, for at most a week [V]. What becomes of it is an
// audit entry `system` / `<purpose>Mail`: `ok` when it was sent, `error`
// when it was given up; never the address or the text.
import { DAY, record } from './audit.ts';
import type { Ctx } from './game/context.ts';
import type { Mail, Mailer } from './mail.ts';
import type { QueuedMail } from './db/repos/mail-queue.ts';

/** How long a mail waits for the next try [V]. */
export const RETRY_MS = 60 * 60_000;
/** How long a mail is tried before it is given up [V]. */
export const GIVE_UP_MS = 7 * DAY;

/** Puts a mail into the queue, to be tried at the next sweep. */
export function queueMail(ctx: Ctx, mail: Mail, purpose: string): void {
  ctx.mailQueue.add(mail, purpose, ctx.now());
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
  const rows = ctx.mailQueue.claim(now, now + RETRY_MS);
  const result: QueueResult = { sent: 0, waiting: 0, given: 0 };
  for (const r of rows) {
    if (mailer) {
      // Called outside the try: only a refusal of the SMTP server counts as
      // not sent, never a fault of this code.
      const pending = mailer({
        to: r.recipient,
        subject: r.subject,
        text: r.text,
      });
      try {
        await pending;
      } catch {
        notSent(ctx, r, now, result);
        continue;
      }
      ctx.mailQueue.remove(r.id);
      record(ctx, entry(r.purpose));
      result.sent++;
    } else notSent(ctx, r, now, result);
  }
  return result;
}

/** A mail that did not go out: given up after a week, else it waits an hour. */
function notSent(
  ctx: Ctx,
  r: QueuedMail,
  now: number,
  result: QueueResult,
): void {
  if (now - r.created >= GIVE_UP_MS) {
    ctx.mailQueue.remove(r.id);
    record(ctx, entry(r.purpose), 'error');
    result.given++;
  } else {
    ctx.mailQueue.retry(r.id, now + RETRY_MS);
    result.waiting++;
  }
}
