// The rate limit per account for game actions and play time reports (#328,
// #232): one counter for both. The brake of #468 comes on top for a braked
// account and counts only the actions the player starts (`change` and
// `click`, the play actions of #335): its play time reports and what the page
// sends by itself keep the general limit, so the page keeps working and the
// check still sees its play time (S1 [V]).
import { countsAsPlayAction } from '../../core/action-kind.ts';
import {
  BRAKE_REFUSAL,
  type Brake,
  brakeOf,
  brakeTold,
} from '../../core/bot-brake.ts';
import { BRAKE_ACTION } from '../../core/bot-hints.ts';
import { record } from '../audit.ts';
import { isDatabaseBusy } from '../db/database.ts';
import type { User } from '../db/repos/players.ts';
import { botSettings } from '../game/bot-settings.ts';
import { type Ctx, GameError } from '../game/context.ts';
import { RateLimiter } from './rate-limit.ts';

/**
 * At most 120 actions and play time reports together per account and minute
 * (owner, 2026-11-19, #328, #232). A fixed value, no round setting: the owner
 * chose it. The window is the one of
 * `RateLimiter`: fixed, it starts with the first action and ends a minute
 * later.
 */
export const ACTIONS_PER_MINUTE = 120;
/**
 * At most 120 reads per account and minute (#621) [V]: the state, the news,
 * the list of passkeys, the push keys and the activity sample. Its own
 * counter, so the poll of the page (every 4 s, 15 a minute per tab) does not
 * use up the actions. The window is that of `RateLimiter`.
 */
export const READS_PER_MINUTE = 120;
const WINDOW_MS = 60000;
/** The audit log hears of a limited account at most once per hour (owner, 2026-11-19, #328). */
const AUDIT_EVERY_MS = 3600000;
/** The action name of the audit entry; the admin finds it under „Abgelehnt“. */
const LIMIT_AUDIT_ACTION = 'rateLimit';
// [V] Wording of the issue.
const REFUSAL = 'Zu viele Aktionen in kurzer Zeit. Bitte warte einen Moment.';

/**
 * The refusal of the limit of actions or of the brake (#328, #468): a refusal
 * of the game, which the action keys keep in memory but never store (#551,
 * review of #557: a flood of fresh keys must not write a row each).
 */
export class LimitRefusal extends GameError {}

export interface ActionLimit {
  /** Counts one action or report of `u` and refuses it above the limit. */
  check(u: User, requestId: string): void;
  /** Counts one read of `u` (#621) and refuses it above the limit of reads. */
  read(u: User, requestId: string): void;
  /**
   * Counts one play action `type` of a braked `u` (#468) and refuses it above
   * the brake's limit per minute or within its minimum gap since the last
   * action it took; an account without a brake and an action the page sends
   * by itself pass.
   */
  brake(u: User, requestId: string, type: string): void;
  sweep(): void;
}

/**
 * The note of a refusal in the audit log, at most once an hour per account
 * (owner, 2026-11-19, #328): one per kind, the limit and the brake.
 */
function auditNote(ctx: Ctx, action: string) {
  // When the audit log last heard of an account. A miss asks the audit log
  // once, so the hour holds across a restart.
  const noted = new Map<string, number>();
  const lastNote = (id: string): number | undefined => {
    if (noted.has(id)) return noted.get(id);
    const t = ctx.admin.lastAuditTime(id, action);
    if (t !== undefined) noted.set(id, t);
    return t;
  };
  return {
    note(u: User, requestId: string, detail: Record<string, number>): void {
      const t = ctx.wall();
      // Never noted: infinitely long ago.
      const last = lastNote(u.id) ?? -Infinity;
      if (t - last < AUDIT_EVERY_MS) return;
      try {
        record(
          ctx,
          { category: 'game', action, actor: u.id, requestId, detail },
          'rejected',
        );
        noted.set(u.id, t);
      } catch (error) {
        // A busy log must not turn the refusal into a retry; the next
        // refusal writes the entry.
        if (!isDatabaseBusy(error)) throw error;
      }
    },
    sweep(): void {
      const t = ctx.wall();
      for (const [id, at] of noted)
        if (t - at >= AUDIT_EVERY_MS) noted.delete(id);
    },
  };
}

/** The window and the last taken action of the braked accounts (#468). */
export function brakeCounter(now: () => number) {
  const windows = new Map<string, { n: number; until: number }>();
  const taken = new Map<string, number>();
  return {
    /** Counts one action; true when the brake `b` refuses it. */
    refuses(id: string, b: Brake): boolean {
      const t = now();
      let w = windows.get(id);
      if (!w || w.until <= t) {
        w = { n: 0, until: t + WINDOW_MS };
        windows.set(id, w);
      }
      w.n++;
      const last = taken.get(id) ?? -Infinity;
      if (w.n > b.perMinute || t - last < b.gapMs) return true;
      taken.set(id, t);
      return false;
    },
    sweep(): void {
      const t = now();
      for (const [id, w] of windows) if (w.until <= t) windows.delete(id);
      // No gap is longer than a minute (src/core/bot-brake.ts).
      for (const [id, at] of taken) if (t - at >= WINDOW_MS) taken.delete(id);
    },
    /** The windows and the last actions held, for the sweep's test. */
    get size(): number {
      return windows.size + taken.size;
    },
  };
}

export function actionLimit(
  ctx: Ctx,
  braked = brakeCounter(ctx.wall),
): ActionLimit {
  const counts = new RateLimiter(ACTIONS_PER_MINUTE, WINDOW_MS, ctx.wall);
  const reads = new RateLimiter(READS_PER_MINUTE, WINDOW_MS, ctx.wall);
  const limitNote = auditNote(ctx, LIMIT_AUDIT_ACTION);
  const brakeNote = auditNote(ctx, BRAKE_ACTION);
  return {
    check(u, requestId) {
      if (!counts.limited(u.id)) return;
      limitNote.note(u, requestId, {
        limit: ACTIONS_PER_MINUTE,
        windowSeconds: WINDOW_MS / 1000,
      });
      throw new LimitRefusal(REFUSAL);
    },
    read(u, requestId) {
      if (!reads.limited(u.id)) return;
      limitNote.note(u, requestId, {
        limit: READS_PER_MINUTE,
        windowSeconds: WINDOW_MS / 1000,
      });
      throw new LimitRefusal(REFUSAL);
    },
    brake(u, requestId, type) {
      if (!countsAsPlayAction(type)) return;
      const check = ctx.admin.botCheck(u.id);
      if (!check) return;
      const values = botSettings(ctx);
      const b = brakeOf(check.stage, values);
      if (!b || !braked.refuses(u.id, b)) return;
      brakeNote.note(u, requestId, {
        limit: b.perMinute,
        gapSeconds: b.gapMs / 1000,
      });
      // Only with „Nachricht bei Bremse“ does the refusal name the brake.
      throw new LimitRefusal(brakeTold(values) ? BRAKE_REFUSAL : REFUSAL);
    },
    sweep() {
      counts.sweep();
      reads.sweep();
      limitNote.sweep();
      brakeNote.sweep();
      braked.sweep();
    },
  };
}
