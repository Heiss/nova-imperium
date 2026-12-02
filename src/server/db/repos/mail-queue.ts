// The mails sent again later (#541, #570): the table `mail_queue` of migration
// 20261201T0700-mail-queue. src/server/mail-queue.ts decides what a sweep does;
// the SQL is here.
import type { AccountDeletion } from '../account-deletion.ts';
import type { Db } from '../database.ts';
import type { RoundReset } from '../round-reset.ts';
import { readRows } from '../typed-rows.ts';
import type { RepositoryModule } from './contract.ts';

/** A mail waiting in the queue. */
export interface QueuedMail {
  id: number;
  recipient: string;
  subject: string;
  text: string;
  purpose: string;
  created: number;
}

export interface MailQueueRows {
  /** Puts a mail into the queue, due at `now`. */
  append(
    mail: { to: string; subject: string; text: string },
    purpose: string,
    now: number,
  ): void;
  /**
   * The mails due at `now`, claimed for one sweep: their next try moves to
   * `later` before the first is sent, so a sweep that starts while this one
   * waits for a slow SMTP server finds none of them due. Read and claimed in
   * one transaction.
   */
  claim(now: number, later: number): QueuedMail[];
  /** Takes a mail out of the queue. */
  remove(id: number): void;
  /** A mail that did not go out waits until `due`, one try more. */
  retry(id: number, due: number): void;
}

class SqliteMailQueue implements MailQueueRows {
  private readonly database: Db;
  constructor(database: Db) {
    this.database = database;
  }

  append(
    mail: { to: string; subject: string; text: string },
    purpose: string,
    current: number,
  ): void {
    this.database
      .prepare(
        `INSERT INTO mail_queue (recipient, subject, text, purpose, created, due)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(mail.to, mail.subject, mail.text, purpose, current, current);
  }

  claim(current: number, later: number): QueuedMail[] {
    return this.database
      .transaction(() => {
        const rows = readRows(
          this.database
            .prepare(
              'SELECT id, recipient, subject, text, purpose, created FROM mail_queue WHERE due <= ? ORDER BY due, id',
            )
            .all(current),
          {
            id: 'number',
            recipient: 'string',
            subject: 'string',
            text: 'string',
            purpose: 'string',
            created: 'number',
          },
        );
        const push = this.database.prepare(
          'UPDATE mail_queue SET due = ? WHERE id = ?',
        );
        for (const result of rows) push.run(later, result.id);
        return rows;
      })
      .immediate();
  }

  remove(id: number): void {
    this.database.prepare('DELETE FROM mail_queue WHERE id = ?').run(id);
  }

  retry(id: number, deadline: number): void {
    this.database
      .prepare(
        'UPDATE mail_queue SET due = ?, attempts = attempts + 1 WHERE id = ?',
      )
      .run(deadline, id);
  }
}

/** The mail queue on `Ctx`. */
export const repository = {
  ['key']: 'mailQueue',
  make: (database: Db): MailQueueRows => new SqliteMailQueue(database),
} as const satisfies RepositoryModule;

/** The queue outlives a round: a mail of the round before is still owed. */
export const roundReset: readonly RoundReset[] = [{ keeps: ['mail_queue'] }];

/** What the deletion of an account does to the tables of this module (#578). */
export const accountDeletion = [
  {
    table: 'mail_queue',
    handling: 'deleteWhere',
    order: 60,
    where: 'recipient = @email',
    holds: { recipient: 'email' },
    reason:
      "mails not yet sent to the account; the mail of an admin's deletion is queued after it (#541)",
  },
] satisfies readonly AccountDeletion[];
