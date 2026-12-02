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
export function queueMail(context: Ctx, mail: Mail, purpose: string): void {
  context.mailQueue.append(mail, purpose, context.now());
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
  context: Ctx,
  mailer: Mailer | null,
): Promise<QueueResult> {
  const current = context.now();
  const rows = context.mailQueue.claim(current, current + RETRY_MS);
  const result: QueueResult = { sent: 0, waiting: 0, given: 0 };
  for (const queued of rows) {
    if (mailer) {
      // Called outside the try: only a refusal of the SMTP server counts as
      // not sent, never a fault of this code.
      const pending = mailer({
        ['to']: queued.recipient,
        subject: queued.subject,
        text: queued.text,
      });
      try {
        await pending;
      } catch {
        notSent(context, queued, current, result);
        continue;
      }
      context.mailQueue.remove(queued.id);
      record(context, entry(queued.purpose));
      result.sent++;
    } else notSent(context, queued, current, result);
  }
  return result;
}

/** A mail that did not go out: given up after a week, else it waits an hour. */
function notSent(
  context: Ctx,
  queued: QueuedMail,
  current: number,
  result: QueueResult,
): void {
  if (current - queued.created >= GIVE_UP_MS) {
    context.mailQueue.remove(queued.id);
    record(context, entry(queued.purpose), 'error');
    result.given++;
  } else {
    context.mailQueue.retry(queued.id, current + RETRY_MS);
    result.waiting++;
  }
}
