// Invitations (#117): registration only by invitation.
import type { AccountDeletion } from '../account-deletion.ts';
import type { Db } from '../database.ts';
import type { RepositoryModule } from './contract.ts';
import { once, type Row } from './rows.ts';
import type { RoundReset } from '../round-reset.ts';

export interface Invitation {
  id: string;
  email: string;
  tokenHash: string;
  createdBy: string | null;
  created: number;
  expires: number;
  usedAt: number | null;
  revokedAt: number | null;
}

export interface Invitations {
  add(i: Invitation): void;
  byToken(tokenHash: string): Invitation | null;
  /** Invitations that can still be used, the newest first. */
  open(now: number): Invitation[];
  /** Revokes the open invitations of an address (or one by id). */
  revoke(where: { email?: string; id?: string }, now: number): number;
  use(id: string, now: number): void;
}

/** The statements of the repository, each prepared once, when it is first used (#700). */
class Statements {
  private readonly preparing: Db;
  constructor(connection: Db) {
    this.preparing = connection;
  }
  readonly addStatement = once(() =>
    this.preparing
      .prepare(`INSERT INTO invitations (id, email, token_hash, created_by, created, expires, used_at, revoked_at)
         VALUES (@id, @email, @tokenHash, @createdBy, @created, @expires, @usedAt, @revokedAt)`),
  );
  readonly byToken = once(() =>
    this.preparing.prepare('SELECT * FROM invitations WHERE token_hash = ?'),
  );
  readonly open = once(() =>
    this.preparing
      .prepare(`SELECT * FROM invitations WHERE used_at IS NULL AND revoked_at IS NULL AND expires > ?
         ORDER BY created DESC, id`),
  );
  readonly useStatement = once(() =>
    this.preparing.prepare('UPDATE invitations SET used_at = ? WHERE id = ?'),
  );
}

class SqliteInvitations implements Invitations {
  private readonly db: Db;
  private readonly statements: Statements;
  constructor(db: Db) {
    this.db = db;
    this.statements = new Statements(db);
  }

  private invitationOf(r: Row | undefined): Invitation | null {
    if (!r) return null;
    return {
      id: r.id as string,
      email: r.email as string,
      tokenHash: r.token_hash as string,
      createdBy: (r.created_by as string | null) ?? null,
      created: r.created as number,
      expires: r.expires as number,
      usedAt: (r.used_at as number | null) ?? null,
      revokedAt: (r.revoked_at as number | null) ?? null,
    };
  }

  add(i: Invitation): void {
    this.statements.addStatement().run(i);
  }

  byToken(tokenHash: string): Invitation | null {
    return this.invitationOf(this.statements.byToken().get(tokenHash) as Row);
  }

  open(now: number): Invitation[] {
    const rows = this.statements.open().all(now) as Row[];
    return rows.map((r) => this.invitationOf(r)!);
  }

  revoke(where: { email?: string; id?: string }, now: number): number {
    const sql = `UPDATE invitations SET revoked_at = ? WHERE used_at IS NULL AND revoked_at IS NULL AND ${
      where.id ? 'id = ?' : 'email = ?'
    }`;
    return this.db.prepare(sql).run(now, where.id ?? where.email ?? '').changes;
  }

  use(id: string, now: number): void {
    this.statements.useStatement().run(now, id);
  }
}

/** The `invitations` repository on `Ctx`. */
export const repository = {
  key: 'invitations',
  make: (db: Db): Invitations => new SqliteInvitations(db),
} as const satisfies RepositoryModule;

export const roundReset = [
  { keeps: ['invitations'] },
] satisfies readonly RoundReset[];

/** What the deletion of an account does to the tables of this module (#578). */
export const accountDeletion = [
  {
    table: 'invitations',
    handling: 'deleteWhere',
    order: 30,
    where: 'email = @email',
    holds: { email: 'email' },
    reason:
      'the invitations to the e-mail of the account; one it created loses its creator (SET NULL)',
  },
] satisfies readonly AccountDeletion[];
