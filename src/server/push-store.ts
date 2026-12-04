import type { AccountDeletion } from './db/account-deletion.ts';
import type { PushTopic } from '../core/push.ts';
import type { Planet } from '../core/types.ts';
import type { Ctx } from './game/context.ts';
import type { RoundReset } from './db/round-reset.ts';

/** The view a push opens in the game. */
export type PushKind =
  'buildings' | 'research' | 'shipyard' | 'fleet' | 'messages' | 'guilds';

/** A push to queue for every device of a player. */
export interface PushJob {
  /** The view it opens. */
  kind: PushKind;
  /** The kind the player switches on and off (#192). */
  topic: PushTopic;
  /** Unique per event and kind; a second job with the same key is ignored. */
  key: string;
  due: number;
  /** The text of the notification; null shows the title of the view. */
  body?: string | null;
}

export function queuePush(ctx: Ctx, uid: string, job: PushJob): void {
  ctx.db
    .prepare(
      `
    INSERT OR IGNORE INTO push_jobs (endpoint, kind, event_key, due, retry_at, body, topic)
    SELECT endpoint, ?, ?, ?, ?, ?, ? FROM push_subscriptions WHERE user_id = ?
  `,
    )
    .run(job.kind, job.key, job.due, job.due, job.body ?? null, job.topic, uid);
}

/** A push when an order of a planet or the research is finished. */
export const orderPush = (
  kind: 'buildings' | 'research' | 'shipyard',
  key: string,
  due: number,
): PushJob => ({ kind, topic: kind, key, due });

export function cancelScheduledPush(
  ctx: Ctx,
  uid: string,
  kind: PushKind,
  keyPattern: string | null = null,
): void {
  ctx.db
    .prepare(
      `
    DELETE FROM push_jobs WHERE kind = ? AND due > ?
    AND (? IS NULL OR event_key GLOB ?)
    AND endpoint IN (SELECT endpoint FROM push_subscriptions WHERE user_id = ?)
  `,
    )
    .run(kind, ctx.wall(), keyPattern, keyPattern, uid);
}

export function scheduleShipyard(ctx: Ctx, p: Planet): void {
  if (p.sqT === null) return;
  const end = p.sq.reduce((time, item) => time + item.unit * item.n, p.sqT);
  cancelScheduledPush(ctx, p.owner, 'shipyard', `${p.id}:*`);
  queuePush(ctx, p.owner, orderPush('shipyard', `${p.id}:${end}`, end));
}

/** The queue of the pushes belongs to the old round. */
export const roundReset = [
  { order: 90, clears: ['push_jobs'] },
] satisfies readonly RoundReset[];

/** What the deletion of an account does to the tables of this module (#578). */
export const accountDeletion = [
  {
    table: 'push_jobs',
    handling: 'deleteWhere',
    order: 5,
    where: `kind = 'messages' AND event_key IN (SELECT id FROM reports WHERE EXISTS
  (SELECT 1 FROM json_each(CASE WHEN json_valid(body) THEN body END, '$.participants') WHERE value = @id))`,
    reason:
      'the pushes of the account go with its subscriptions; the push of a report that names it, before the report',
  },
] satisfies readonly AccountDeletion[];
