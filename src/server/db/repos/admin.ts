// Admin data (#117): the settings of the universe and the round, the audit
// log, player activity, suspensions, the check for control by an AI or a
// program (#181) and the retention of the error log.
// The error log itself is still raw SQL in error-log.ts until a follow-up.
import type { AccountDeletion } from '../account-deletion.ts';
import { UNIVERSE_SPECS } from '../../../core/universe.ts';
import type { ClockState } from '../../../core/game-clock.ts';
import type { Universe } from '../../../core/types.ts';
import type { Db } from '../database.ts';
import type { RepositoryModule } from './contract.ts';
import type { Row } from './rows.ts';
import type { RoundReset } from '../round-reset.ts';

/** A check of #181 that is on: since when, and its stage (#468: 1 to 3). */
export interface BotCheckRow {
  since: number;
  stage: 1 | 2 | 3;
}

/** The filter of the audit list (built by `auditFilter` in audit.ts). */
export interface AuditFilter {
  player: string;
  action: string;
  requestId: string;
  reference: string;
  outcome: string;
  since: number;
  until: number;
  before: number;
}

export interface AuditEvent {
  time: number;
  actor: string | null;
  category: string;
  action: string;
  outcome: string;
  target: string | null;
  requestId: string | null;
  detail: string;
}

interface Suspension {
  reason: string;
  until: number | null;
}

export interface Admin {
  universe(): Universe;
  saveUniverse(u: Universe): void;
  /** One stored setting, or undefined (the „Endzeit“ of #161, the round of #283). */
  setting(key: string): number | undefined;
  /** The state of the game clock (#654): frozen or running with a skew. */
  clock(): ClockState;
  saveClock(state: ClockState): void;
  /** Writes settings in the given order. */
  putSettings(entries: [key: string, value: number][]): void;
  /**
   * Drops the kept settings when another connection (the `nova` CLI, a
   * seed) has committed since the last call: `PRAGMA data_version` changes
   * only for the commits of other connections (#480, D5). Called at the
   * start of a request and of a beat of the clock.
   */
  noticeOtherWriters(): void;
  addAuditEvent(e: AuditEvent): void;
  auditEvents(filter: AuditFilter, limit: number, offset: number): unknown[];
  lastAuditId(): number;
  /** The time of the newest audit event of `actor` with `action`, if any. */
  lastAuditTime(actor: string, action: string): number | undefined;
  countAuditEvents(filter: AuditFilter): number;
  /**
   * Drops audit events, error events and the old activity sums (#232: they
   * are no longer written) older than `cutoff`. The play time of #232 is
   * kept until the round is deleted and is not touched.
   */
  purge(cutoff: number, day: number): void;
  suspension(uid: string, now: number): Suspension | undefined;
  suspend(uid: string, reason: string, until: number | null): void;
  unsuspend(uid: string): void;
  /** The check of #181 of the player, since when and its stage (#468), or null (off, the default). */
  botCheck(uid: string): BotCheckRow | null;
  /** Sets the check with its start and stage, or switches it off with null (#181, #468). */
  setBotCheck(uid: string, check: BotCheckRow | null): void;
  /** The game actions of the audit log of `actor` from `from`, by time (#181). */
  gameActions(actor: string, from: number): { time: number; action: string }[];
  /** Takes the names of the deleted accounts out of the audit entries of the admin's deletions (#541). */
  forgetDeletedNames(): void;
}

const EVENT_WHERE = `
    WHERE e.id < @before AND e.time BETWEEN @since AND @until
      AND (@player = '' OR e.actor = @player OR e.target = @player)
      AND (@action = '' OR e.action = @action)
      AND (@requestId = '' OR e.request_id = @requestId)
      AND (@reference = '' OR json_extract(e.detail, '$.planet') = @reference
        OR json_extract(e.detail, '$.fleet') = @reference
        OR json_extract(e.detail, '$.origin') = @reference)
      AND (@outcome = '' OR e.outcome = @outcome)
`;

class SqliteAdmin implements Admin {
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  /**
   * The settings as stored, kept until one is written here (#480, D5): a
   * state build asked for them over a hundred times. Never kept while a
   * transaction is open, whose writes may still be rolled back.
   */
  private kept: ReadonlyMap<string, number> | null = null;
  /** `data_version` when the settings were last checked against other connections. */
  private version: unknown = null;

  private settings(): ReadonlyMap<string, number> {
    if (this.kept) return this.kept;
    const rows = this.db
      .prepare('SELECT key, value FROM settings')
      .all() as Row[];
    const stored = new Map(
      rows.map((row) => [String(row.key), Number(row.value)]),
    );
    if (!this.db.inTransaction) this.kept = stored;
    return stored;
  }

  noticeOtherWriters(): void {
    const version: unknown = this.db.pragma('data_version', { simple: true });
    if (version === this.version) return;
    this.version = version;
    this.kept = null;
  }

  universe(): Universe {
    const stored = this.settings();
    const out: Record<string, number> = {};
    for (const s of UNIVERSE_SPECS) out[s.key] = stored.get(s.key) ?? s.def;
    return out as unknown as Universe;
  }

  saveUniverse(u: Universe): void {
    this.kept = null;
    const put = this.db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    );
    for (const s of UNIVERSE_SPECS) put.run(s.key, u[s.key]);
  }

  setting(key: string): number | undefined {
    return this.settings().get(key);
  }

  clock(): ClockState {
    const stored = this.settings();
    const frozen = stored.get('clockFrozen') ?? 0;
    return {
      frozen: frozen > 0 ? frozen : null,
      skew: stored.get('clockSkew') ?? 0,
    };
  }

  saveClock(state: ClockState): void {
    this.putSettings([
      ['clockFrozen', state.frozen ?? 0],
      ['clockSkew', state.skew],
    ]);
  }

  putSettings(entries: [key: string, value: number][]): void {
    this.kept = null;
    const put = this.db.prepare(
      'INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    );
    for (const [key, value] of entries) put.run(key, value);
  }

  addAuditEvent(e: AuditEvent): void {
    this.db
      .prepare(
        `
    INSERT INTO audit_events (time, actor, category, action, outcome, target, request_id, detail)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `,
      )
      .run(
        e.time,
        e.actor,
        e.category,
        e.action,
        e.outcome,
        e.target,
        e.requestId,
        e.detail,
      );
  }

  auditEvents(filter: AuditFilter, limit: number, offset: number): unknown[] {
    return this.db
      .prepare(
        `
    SELECT e.id, e.time, e.actor, u.name AS actorName, e.category, e.action,
           e.outcome, e.target, e.request_id AS requestId, e.detail
    FROM audit_events e LEFT JOIN users u ON u.id = e.actor
    ${EVENT_WHERE}
    ORDER BY e.id DESC LIMIT @limit OFFSET @offset
  `,
      )
      .all({ ...filter, limit, offset });
  }

  lastAuditId(): number {
    const last = this.db
      .prepare('SELECT COALESCE(MAX(id), 0) AS id FROM audit_events')
      .get() as { id: number };
    return last.id;
  }

  lastAuditTime(actor: string, action: string): number | undefined {
    const row = this.db
      .prepare(
        'SELECT MAX(time) AS time FROM audit_events WHERE actor = ? AND action = ?',
      )
      .get(actor, action) as { time: number | null };
    return row.time ?? undefined;
  }

  countAuditEvents(filter: AuditFilter): number {
    const { count } = this.db
      .prepare(
        `
    SELECT COUNT(*) AS count FROM audit_events e ${EVENT_WHERE}
  `,
      )
      .get(filter) as { count: number };
    return count;
  }

  purge(cutoff: number, day: number): void {
    this.db.prepare('DELETE FROM audit_events WHERE time < ?').run(cutoff);
    // The error log of issue #126 is kept as long as the audit log.
    this.db.prepare('DELETE FROM error_events WHERE time < ?').run(cutoff);
    this.db
      .prepare('DELETE FROM player_activity WHERE day + ? <= ?')
      .run(day, cutoff);
  }

  suspension(uid: string, now: number): Suspension | undefined {
    return this.db
      .prepare(
        'SELECT reason, until FROM suspensions WHERE player = ? AND (until IS NULL OR until > ?)',
      )
      .get(uid, now) as Suspension | undefined;
  }

  suspend(uid: string, reason: string, until: number | null): void {
    this.db
      .prepare(
        `
      INSERT INTO suspensions VALUES (?, ?, ?)
      ON CONFLICT(player) DO UPDATE SET reason = excluded.reason, until = excluded.until
    `,
      )
      .run(uid, reason, until);
  }

  unsuspend(uid: string): void {
    this.db.prepare('DELETE FROM suspensions WHERE player = ?').run(uid);
  }

  botCheck(uid: string): BotCheckRow | null {
    const row = this.db
      .prepare('SELECT since, stage FROM bot_checks WHERE player = ?')
      .get(uid) as BotCheckRow | undefined;
    return row ?? null;
  }

  setBotCheck(uid: string, check: BotCheckRow | null): void {
    if (check === null)
      this.db.prepare('DELETE FROM bot_checks WHERE player = ?').run(uid);
    else
      this.db
        .prepare(
          `INSERT INTO bot_checks (player, since, stage) VALUES (?, ?, ?)
           ON CONFLICT(player) DO UPDATE SET since = excluded.since,
             stage = excluded.stage`,
        )
        .run(uid, check.since, check.stage);
  }

  gameActions(actor: string, from: number): { time: number; action: string }[] {
    return this.db
      .prepare(
        `SELECT time, action FROM audit_events
         WHERE actor = ? AND category = 'game' AND time >= ?
         ORDER BY time, id`,
      )
      .all(actor, from) as { time: number; action: string }[];
  }

  forgetDeletedNames(): void {
    this.db
      .prepare(
        `UPDATE audit_events SET detail = json_remove(detail, '$.name')
         WHERE action = 'deleteAccount' AND json_extract(detail, '$.name') IS NOT NULL`,
      )
      .run();
  }
}

/** The `admin` repository on `Ctx`. */
export const repository = {
  key: 'admin',
  make: (db: Db): Admin => new SqliteAdmin(db),
} as const satisfies RepositoryModule;

/** The settings, the audit, the suspensions, the activity and the checks of #181 are not bound to a round. */
export const roundReset = [
  {
    keeps: [
      'settings',
      'audit_events',
      'suspensions',
      'player_activity',
      'bot_checks',
    ],
  },
] satisfies readonly RoundReset[];

/** What the deletion of an account does to the tables of this module (#578). */
export const accountDeletion = [
  {
    table: 'settings',
    handling: 'keepAnonymised',
    reason: 'server-wide values, no account in them',
  },
  {
    table: 'audit_events',
    handling: 'deleteWhere',
    order: 40,
    where: 'actor = @id OR target = @id',
    holds: { actor: 'id', target: 'id' },
    reason:
      "what the account did and what was done to it (#191); the entry of an admin's deletion is written after, with the name until the round ends (#541)",
  },
  {
    table: 'suspensions',
    handling: 'cascade',
    reason: 'the suspension of the account',
  },
  {
    table: 'player_activity',
    handling: 'cascade',
    reason: 'the activity of the account',
  },
  {
    table: 'bot_checks',
    handling: 'cascade',
    reason: 'the bot check of the account',
  },
] satisfies readonly AccountDeletion[];
