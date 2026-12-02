// The admin's server messages as the deletion of an account reads them (#590,
// #578): the stored reports titled `title` and the waiting pushes of one
// topic, to rewrite a name in their text. The tables are `reports` and
// `push_jobs`.
import type { Db } from '../database.ts';
import { readRows } from '../typed-rows.ts';
import type { RepositoryModule } from './contract.ts';

/** A stored report of a server message. */
interface StoredMessage {
  id: string;
  user: string;
  body: string;
}

/** The push of a server message that still waits. */
interface WaitingPush {
  row: number;
  body: string;
}

export interface Announcements {
  /** The info reports titled `title`. */
  messages(title: string): StoredMessage[];
  /** Replaces the body of one report. */
  setMessage(user: string, id: string, body: string): void;
  /** The waiting pushes of `topic`. */
  pushes(topic: string): WaitingPush[];
  /** Replaces the body of one push. */
  setPush(row: number, body: string): void;
}

class SqliteAnnouncements implements Announcements {
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  messages(title: string): StoredMessage[] {
    return readRows(
      this.db
        .prepare(
          "SELECT id, user_id AS user, body FROM reports WHERE type = 'info' AND title = ?",
        )
        .all(title),
      { id: 'string', user: 'string', body: 'string' },
    );
  }

  setMessage(user: string, id: string, body: string): void {
    this.db
      .prepare('UPDATE reports SET body = ? WHERE id = ? AND user_id = ?')
      .run(body, id, user);
  }

  pushes(topic: string): WaitingPush[] {
    return readRows(
      this.db
        .prepare('SELECT rowid AS row, body FROM push_jobs WHERE topic = ?')
        .all(topic),
      { row: 'number', body: 'string' },
    );
  }

  setPush(row: number, body: string): void {
    this.db
      .prepare('UPDATE push_jobs SET body = ? WHERE rowid = ?')
      .run(body, row);
  }
}

/** The server messages as the deletion reads them, on `Ctx`. */
export const repository = {
  key: 'announcements',
  make: (db: Db): Announcements => new SqliteAnnouncements(db),
} as const satisfies RepositoryModule;
