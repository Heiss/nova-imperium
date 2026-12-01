// Invitations (#117): registration only by invitation.
import type { Db } from '../database.ts';
import type { InvitationsRow } from '../schema.gen.ts';
import type { RepositoryModule } from './contract.ts';
import { allRows, getRow } from './rows.ts';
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

class SqliteInvitations implements Invitations {
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  private invitationOf(r: InvitationsRow | undefined): Invitation | null {
    if (!r) return null;
    return {
      id: r.id,
      email: r.email,
      tokenHash: r.token_hash,
      createdBy: r.created_by ?? null,
      created: r.created,
      expires: r.expires,
      usedAt: r.used_at ?? null,
      revokedAt: r.revoked_at ?? null,
    };
  }

  add(i: Invitation): void {
    this.db
      .prepare(
        `INSERT INTO invitations (id, email, token_hash, created_by, created, expires, used_at, revoked_at)
         VALUES (@id, @email, @tokenHash, @createdBy, @created, @expires, @usedAt, @revokedAt)`,
      )
      .run(i);
  }

  byToken(tokenHash: string): Invitation | null {
    return this.invitationOf(
      getRow<InvitationsRow>(
        this.db.prepare('SELECT * FROM invitations WHERE token_hash = ?'),
        tokenHash,
      ),
    );
  }

  open(now: number): Invitation[] {
    const rows = allRows<InvitationsRow>(
      this.db.prepare(
        `SELECT * FROM invitations WHERE used_at IS NULL AND revoked_at IS NULL AND expires > ?
         ORDER BY created DESC, id`,
      ),
      now,
    );
    return rows.map((r) => this.invitationOf(r)!);
  }

  revoke(where: { email?: string; id?: string }, now: number): number {
    const sql = `UPDATE invitations SET revoked_at = ? WHERE used_at IS NULL AND revoked_at IS NULL AND ${
      where.id ? 'id = ?' : 'email = ?'
    }`;
    return this.db.prepare(sql).run(now, where.id ?? where.email ?? '').changes;
  }

  use(id: string, now: number): void {
    this.db
      .prepare('UPDATE invitations SET used_at = ? WHERE id = ?')
      .run(now, id);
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
