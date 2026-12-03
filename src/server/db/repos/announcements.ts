// The admin's server messages as the deletion of an account reads them (#590,
// #578): the stored reports titled `title` and the waiting pushes of one
// topic, to rewrite a name in their text. The tables are `reports` and
// `push_jobs`.
import type { Db } from '../database.ts';
import { readRows } from '../typed-rows.ts';
import type { RepositoryModule } from './contract.ts';
import { once } from './rows.ts';

/** A stored report of a server message. */
interface StoredMessage {
  id: string;
  user: string;
  body: string;
}

/** The push of a server message that still waits. */
interface WaitingPush {
  entry: number;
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

/** The statements of the repository, each prepared once, when it is first used (#700). */
class Statements {
  private readonly preparing: Db;
  constructor(connection: Db) {
    this.preparing = connection;
  }
  readonly messages = once(() =>
    this.preparing.prepare(
      "SELECT id, user_id AS user, body FROM reports WHERE type = 'info' AND title = ?",
    ),
  );
  readonly setMessage = once(() =>
    this.preparing.prepare(
      'UPDATE reports SET body = ? WHERE id = ? AND user_id = ?',
    ),
  );
  readonly pushes = once(() =>
    this.preparing.prepare(
      'SELECT rowid AS entry, body FROM push_jobs WHERE topic = ?',
    ),
  );
  readonly setPush = once(() =>
    this.preparing.prepare('UPDATE push_jobs SET body = ? WHERE rowid = ?'),
  );
}

class SqliteAnnouncements implements Announcements {
  private readonly statements: Statements;
  constructor(database: Db) {
    this.statements = new Statements(database);
  }

  messages(title: string): StoredMessage[] {
    return readRows(this.statements.messages().all(title), {
      id: 'string',
      user: 'string',
      body: 'string',
    });
  }

  setMessage(user: string, id: string, body: string): void {
    this.statements.setMessage().run(body, id, user);
  }

  pushes(topic: string): WaitingPush[] {
    return readRows(this.statements.pushes().all(topic), {
      entry: 'number',
      body: 'string',
    });
  }

  setPush(record: number, body: string): void {
    this.statements.setPush().run(body, record);
  }
}

/** The server messages as the deletion reads them, on `Ctx`. */
export const repository = {
  key: 'announcements',
  make: (database: Db): Announcements => new SqliteAnnouncements(database),
} as const satisfies RepositoryModule;
