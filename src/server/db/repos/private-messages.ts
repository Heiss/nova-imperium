// The private messages (#226, okf/features/private-messages.md): the tables
// `private_messages`, `message_blocks` and `message_options` of migration
// 20261121T1000-private-messages. The rules are those of
// src/core/private-messages.ts; the server module
// src/server/game/private-messages.ts checks every action. A message is
// delivered to two views: each side can hide it from its own view, and the row
// goes once both did.
import type { AccountDeletion } from '../account-deletion.ts';
import { PM_HISTORY, PM_PAGE } from '../../../core/private-messages.ts';
import type { Db } from '../database.ts';
import type { RepositoryModule } from './contract.ts';
import { once, type Row } from './rows.ts';
import type { RoundReset } from '../round-reset.ts';

/** A message as stored; `read` is the mark of the recipient. */
export interface PrivateMessage {
  id: number;
  /** The account that wrote it; null once that account is deleted. */
  sender: string | null;
  /** The account it went to; null once that account is deleted. */
  recipient: string | null;
  time: number;
  text: string;
  read: boolean;
  hiddenSender: boolean;
  hiddenRecipient: boolean;
}

/** A reported message as the admin sees it: a copy of the text at the time of the report. */
export interface MessageReport {
  id: number;
  /** The id of the reported message. */
  message: number;
  sender: string | null;
  senderName: string | null;
  recipient: string | null;
  recipientName: string | null;
  sent: number;
  reported: number;
  text: string;
}

/** One conversation of a player as the state carries it: the newest message and the counts of all (Q32). */
interface ConversationPreview {
  /** The other account; null for the deleted accounts. */
  other: string | null;
  /** Received messages not read yet, over the whole conversation. */
  unread: number;
  /** Whether messages older than `last` exist (not hidden by the player). */
  more: boolean;
  /** The newest message the player did not hide. */
  last: PrivateMessage;
}

/** A page of the sent messages of a player. */
interface SentPage {
  /** At most PM_PAGE, newest first. */
  messages: PrivateMessage[];
  /** Whether older sent messages exist. */
  more: boolean;
}

export interface PrivateMessages {
  /** Adds a message and keeps only the newest PM_HISTORY of the conversation; returns its id. */
  add(sender: string, recipient: string, time: number, text: string): number;
  /** The time of the newest message `uid` sent, hidden or not. */
  lastSent(uid: string): number | undefined;
  /** Every message `uid` has not hidden from its own view, oldest first. */
  visibleTo(uid: string): PrivateMessage[];
  /** Every conversation of `uid`: its newest message and the counts of all (Q32). */
  previews(uid: string): ConversationPreview[];
  /** The newest page of the conversation of `uid` with `other` (null: deleted accounts), as `older` gives it. */
  newest(
    uid: string,
    other: string | null,
  ): { messages: PrivateMessage[]; more: boolean };
  /**
   * The messages of the conversation of `uid` with `other` that are newer than
   * the message `after`, oldest first; at most PM_HISTORY are kept, so this is
   * all of them. Only messages `uid` did not hide from its own view.
   */
  newer(uid: string, other: string | null, after: number): PrivateMessage[];
  /**
   * The sent messages of `uid` that it did not hide, newest first: the newest
   * page, or the page before the message `before`.
   */
  sent(uid: string, before: number): SentPage;
  /**
   * The page of at most PM_PAGE messages of the conversation of `uid` with
   * `other` (null: deleted accounts) before the message `before`, oldest
   * first, and whether still older ones exist. Only messages `uid` did not
   * hide from its own view.
   */
  older(
    uid: string,
    other: string | null,
    before: number,
  ): { messages: PrivateMessage[]; more: boolean };
  get(id: number): PrivateMessage | undefined;
  /** Marks the messages `from` sent to `uid` as read (`from` null: those of deleted accounts); true when one changed. */
  markRead(uid: string, from: string | null): boolean;
  /** Hides one message from the own view of `uid`; the other side keeps it. */
  hide(uid: string, id: number): void;
  /** Hides every message of the conversation of `uid` with `other` (null: deleted accounts) from the own view of `uid`. */
  hideConversation(uid: string, other: string | null): void;
  /**
   * Stores the report of the received message `m` (a copy of its text);
   * false when it was reported before.
   */
  report(m: PrivateMessage, now: number): boolean;
  /** Every report, newest first. */
  reports(): MessageReport[];
  /** Whether `blocker` blocked `blocked`. */
  isBlocked(blocker: string, blocked: string): boolean;
  /** The players `blocker` blocked. */
  blockedBy(blocker: string): string[];
  block(blocker: string, blocked: string): void;
  unblock(blocker: string, blocked: string): void;
  /** Whether `uid` takes messages from friends only; off by default. */
  friendsOnly(uid: string): boolean;
  setFriendsOnly(uid: string, on: boolean): void;
}

const messageOf = (r: Row): PrivateMessage => ({
  id: r.id as number,
  sender: r.sender as string | null,
  recipient: r.recipient as string | null,
  time: r.time as number,
  text: r.text as string,
  read: r.read === 1,
  hiddenSender: r.hidden_sender === 1,
  hiddenRecipient: r.hidden_recipient === 1,
});

/** The statements of the repository, each prepared once, when it is first used (#700). */
class Statements {
  private readonly preparing: Db;
  constructor(connection: Db) {
    this.preparing = connection;
  }
  readonly addStatement = once(() =>
    this.preparing.prepare(
      'INSERT INTO private_messages (sender, recipient, time, text) VALUES (?, ?, ?, ?)',
    ),
  );
  readonly addStatementSecond = once(() =>
    this.preparing.prepare(`DELETE FROM private_messages WHERE id IN (
           SELECT id FROM private_messages
           WHERE min(sender, recipient) = min(?, ?) AND max(sender, recipient) = max(?, ?)
           ORDER BY id DESC LIMIT -1 OFFSET ?)`),
  );
  readonly lastSent = once(() =>
    this.preparing
      .prepare('SELECT MAX(time) FROM private_messages WHERE sender = ?')
      .pluck(),
  );
  readonly visibleTo = once(() =>
    this.preparing.prepare(`SELECT * FROM private_messages
         WHERE (sender = ? AND hidden_sender = 0)
            OR (recipient = ? AND hidden_recipient = 0)
         ORDER BY id`),
  );
  readonly previews = once(() =>
    this.preparing.prepare(`WITH mine AS (
           SELECT *, IIF(sender = @uid, recipient, sender) AS other
           FROM private_messages
           WHERE (sender = @uid AND hidden_sender = 0)
              OR (recipient = @uid AND hidden_recipient = 0)
         ), ranked AS (
           SELECT *,
             ROW_NUMBER() OVER (PARTITION BY other ORDER BY id DESC) AS rn,
             COUNT(*) OVER (PARTITION BY other) AS total,
             SUM(IIF(recipient = @uid AND read = 0, 1, 0)) OVER (PARTITION BY other) AS unread
           FROM mine
         )
         SELECT * FROM ranked WHERE rn = 1 ORDER BY id DESC`),
  );
  readonly newer = once(() =>
    this.preparing.prepare(`SELECT * FROM private_messages
         WHERE id > @after
           AND ((sender = @uid AND hidden_sender = 0 AND recipient IS @other)
             OR (recipient = @uid AND hidden_recipient = 0 AND sender IS @other))
         ORDER BY id LIMIT @limit`),
  );
  readonly sent = once(() =>
    this.preparing.prepare(`SELECT * FROM private_messages
         WHERE sender = @uid AND hidden_sender = 0 AND id < @before
         ORDER BY id DESC LIMIT @limit`),
  );
  readonly older = once(() =>
    this.preparing.prepare(`SELECT * FROM private_messages
         WHERE id < @before
           AND ((sender = @uid AND hidden_sender = 0 AND recipient IS @other)
             OR (recipient = @uid AND hidden_recipient = 0 AND sender IS @other))
         ORDER BY id DESC LIMIT @limit`),
  );
  readonly getStatement = once(() =>
    this.preparing.prepare('SELECT * FROM private_messages WHERE id = ?'),
  );
  readonly markRead = once(() =>
    this.preparing.prepare(`UPDATE private_messages SET read = 1
           WHERE recipient = ? AND sender IS ? AND read = 0`),
  );
  readonly hide = once(() =>
    this.preparing.prepare(`UPDATE private_messages SET
           hidden_sender = IIF(sender = @uid, 1, hidden_sender),
           hidden_recipient = IIF(recipient = @uid, 1, hidden_recipient)
         WHERE id = @id`),
  );
  readonly hideConversation = once(() =>
    this.preparing.prepare(`UPDATE private_messages SET
           hidden_sender = IIF(sender = @uid, 1, hidden_sender),
           hidden_recipient = IIF(recipient = @uid, 1, hidden_recipient)
         WHERE (sender = @uid AND recipient IS @other)
            OR (sender IS @other AND recipient = @uid)`),
  );
  readonly sweep = once(() =>
    this.preparing.prepare(`DELETE FROM private_messages
         WHERE (hidden_sender = 1 OR sender IS NULL)
           AND (hidden_recipient = 1 OR recipient IS NULL)`),
  );
  readonly report = once(() =>
    this.preparing.prepare(`INSERT OR IGNORE INTO message_reports
             (message, sender, recipient, sent, reported, text)
           VALUES (?, ?, ?, ?, ?, ?)`),
  );
  readonly reports = once(() =>
    this.preparing
      .prepare(`SELECT r.*, s.name AS sender_name, c.name AS recipient_name
         FROM message_reports r
         LEFT JOIN users s ON s.id = r.sender
         LEFT JOIN users c ON c.id = r.recipient
         ORDER BY r.id DESC`),
  );
  readonly isBlocked = once(() =>
    this.preparing
      .prepare('SELECT 1 FROM message_blocks WHERE blocker = ? AND blocked = ?')
      .pluck(),
  );
  readonly blockedBy = once(() =>
    this.preparing
      .prepare('SELECT blocked FROM message_blocks WHERE blocker = ?')
      .pluck(),
  );
  readonly block = once(() =>
    this.preparing.prepare(
      'INSERT OR IGNORE INTO message_blocks (blocker, blocked) VALUES (?, ?)',
    ),
  );
  readonly unblock = once(() =>
    this.preparing.prepare(
      'DELETE FROM message_blocks WHERE blocker = ? AND blocked = ?',
    ),
  );
  readonly friendsOnly = once(() =>
    this.preparing
      .prepare('SELECT friends_only FROM message_options WHERE user_id = ?')
      .pluck(),
  );
  readonly setFriendsOnly = once(() =>
    this.preparing
      .prepare(`INSERT INTO message_options (user_id, friends_only) VALUES (?, ?)
         ON CONFLICT (user_id) DO UPDATE SET friends_only = excluded.friends_only`),
  );
}

class SqlitePrivateMessages implements PrivateMessages {
  private readonly statements: Statements;
  constructor(db: Db) {
    this.statements = new Statements(db);
  }

  add(sender: string, recipient: string, time: number, text: string): number {
    const added = this.statements
      .addStatement()
      .run(sender, recipient, time, text);
    this.statements
      .addStatementSecond()
      .run(sender, recipient, sender, recipient, PM_HISTORY);
    return Number(added.lastInsertRowid);
  }

  lastSent(uid: string): number | undefined {
    const time = this.statements.lastSent().get(uid) as number | null;
    return time ?? undefined;
  }

  visibleTo(uid: string): PrivateMessage[] {
    const rows = this.statements.visibleTo().all(uid, uid) as Row[];
    return rows.map(messageOf);
  }

  previews(uid: string): ConversationPreview[] {
    // `other` is the account on the far side; NULLs (deleted accounts) form one partition.
    const rows = this.statements.previews().all({ uid }) as Row[];
    return rows.map((r) => ({
      other: r.other as string | null,
      unread: r.unread as number,
      more: (r.total as number) > 1,
      last: messageOf(r),
    }));
  }

  newest(
    uid: string,
    other: string | null,
  ): { messages: PrivateMessage[]; more: boolean } {
    return this.older(uid, other, Number.MAX_SAFE_INTEGER);
  }

  newer(uid: string, other: string | null, after: number): PrivateMessage[] {
    const rows = this.statements
      .newer()
      .all({ uid, other, after, limit: PM_HISTORY }) as Row[];
    return rows.map(messageOf);
  }

  sent(uid: string, before: number): SentPage {
    const rows = this.statements
      .sent()
      .all({ uid, before, limit: PM_PAGE + 1 }) as Row[];
    return {
      messages: rows.slice(0, PM_PAGE).map(messageOf),
      more: rows.length > PM_PAGE,
    };
  }

  older(
    uid: string,
    other: string | null,
    before: number,
  ): { messages: PrivateMessage[]; more: boolean } {
    const rows = this.statements
      .older()
      .all({ uid, other, before, limit: PM_PAGE + 1 }) as Row[];
    return {
      messages: rows.slice(0, PM_PAGE).map(messageOf).reverse(),
      more: rows.length > PM_PAGE,
    };
  }

  get(id: number): PrivateMessage | undefined {
    const row = this.statements.getStatement().get(id) as Row | undefined;
    return row && messageOf(row);
  }

  markRead(uid: string, from: string | null): boolean {
    return this.statements.markRead().run(uid, from).changes > 0;
  }

  hide(uid: string, id: number): void {
    this.statements.hide().run({ uid, id });
    this.sweep();
  }

  hideConversation(uid: string, other: string | null): void {
    this.statements.hideConversation().run({ uid, other });
    this.sweep();
  }

  /** A message both sides hid is deleted; so is one the only side left hid (the other account is deleted). */
  private sweep(): void {
    this.statements.sweep().run();
  }

  report(m: PrivateMessage, now: number): boolean {
    return (
      this.statements
        .report()
        .run(m.id, m.sender, m.recipient, m.time, now, m.text).changes > 0
    );
  }

  reports(): MessageReport[] {
    const rows = this.statements.reports().all() as Row[];
    return rows.map((r) => ({
      id: r.id as number,
      message: r.message as number,
      sender: r.sender as string | null,
      senderName: r.sender_name as string | null,
      recipient: r.recipient as string | null,
      recipientName: r.recipient_name as string | null,
      sent: r.sent as number,
      reported: r.reported as number,
      text: r.text as string,
    }));
  }

  isBlocked(blocker: string, blocked: string): boolean {
    return this.statements.isBlocked().get(blocker, blocked) === 1;
  }

  blockedBy(blocker: string): string[] {
    return this.statements.blockedBy().all(blocker) as string[];
  }

  block(blocker: string, blocked: string): void {
    this.statements.block().run(blocker, blocked);
  }

  unblock(blocker: string, blocked: string): void {
    this.statements.unblock().run(blocker, blocked);
  }

  friendsOnly(uid: string): boolean {
    return this.statements.friendsOnly().get(uid) === 1;
  }

  setFriendsOnly(uid: string, on: boolean): void {
    this.statements.setFriendsOnly().run(uid, on ? 1 : 0);
  }
}

/** The private messages (#226). */
export const repository = {
  key: 'privateMessages',
  make: (db: Db): PrivateMessages => new SqlitePrivateMessages(db),
} as const satisfies RepositoryModule;

/**
 * A new round deletes the messages and the reports (owner, 2026-11-21, D1); the block list
 * and the switch „only friends“ are settings of the player and stay [V].
 */
export const roundReset = [
  { order: 120, clears: ['private_messages', 'message_reports'] },
  { keeps: ['message_blocks', 'message_options'] },
] satisfies readonly RoundReset[];

/** What the deletion of an account does to the tables of this module (#578). */
export const accountDeletion = [
  {
    table: 'private_messages',
    handling: 'setNull',
    reason: 'a conversation stays for the other player; the account leaves it',
  },
  {
    table: 'message_reports',
    handling: 'setNull',
    reason: 'a reported message stays for the admin; the account leaves it',
  },
  {
    table: 'message_blocks',
    handling: 'cascade',
    reason: 'the blocks of and against the account',
  },
  {
    table: 'message_options',
    handling: 'cascade',
    reason: 'the message options of the account',
  },
] satisfies readonly AccountDeletion[];
