// The authenticator app of an account (#401): the table `totp`. The secret is
// stored sealed; sealing and opening stay with the caller (authenticator.ts).
// The SQL lived there; it is here so that the statements are kept like all
// others (#480, D7).
import type { Db } from '../database.ts';
import type { RepositoryModule } from './contract.ts';

/** The row of an account as stored, the secret still sealed. */
export interface TotpRow {
  secret: string;
  confirmed: number;
  created: number;
  last_step: number | null;
  attempts: number;
}

export interface Totp {
  /** The row of the account, or undefined. */
  find(user: string): TotpRow | undefined;
  /** Stores the step of the last code taken. */
  takeStep(user: string, step: number): void;
  /** A new, unconfirmed setup with a sealed secret; replaces an earlier one. */
  begin(user: string, sealed: string, created: number): void;
  /** Counts a wrong code of a setup. */
  countAttempt(user: string): void;
  /** Confirms the setup with the step of its first code. */
  confirm(user: string, step: number): void;
  /** Deletes the app of the account. */
  remove(user: string): void;
}

class SqliteTotp implements Totp {
  private readonly database: Db;
  constructor(database: Db) {
    this.database = database;
  }

  find(user: string): TotpRow | undefined {
    return this.database
      .prepare<[string], TotpRow>('SELECT * FROM totp WHERE user_id = ?')
      .get(user);
  }

  takeStep(user: string, step: number): void {
    this.database
      .prepare('UPDATE totp SET last_step = ? WHERE user_id = ?')
      .run(step, user);
  }

  begin(user: string, sealed: string, created: number): void {
    this.database
      .prepare(
        `INSERT INTO totp (user_id, secret, confirmed, created) VALUES (?, ?, 0, ?)
         ON CONFLICT (user_id) DO UPDATE SET secret = excluded.secret,
           created = excluded.created, last_step = NULL, attempts = 0`,
      )
      .run(user, sealed, created);
  }

  countAttempt(user: string): void {
    this.database
      .prepare('UPDATE totp SET attempts = attempts + 1 WHERE user_id = ?')
      .run(user);
  }

  confirm(user: string, step: number): void {
    this.database
      .prepare(
        'UPDATE totp SET confirmed = 1, last_step = ?, attempts = 0 WHERE user_id = ?',
      )
      .run(step, user);
  }

  remove(user: string): void {
    this.database.prepare('DELETE FROM totp WHERE user_id = ?').run(user);
  }
}

/** The authenticator apps of the accounts (#480, D7). */
export const repository = {
  key: 'totp',
  make: (database: Db): Totp => new SqliteTotp(database),
} as const satisfies RepositoryModule;
