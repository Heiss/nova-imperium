// The push kinds a player switched off (issue #192). The switches belong to
// the account and apply to all of its devices; a kind not in `push_off` is
// on. Delivery drops a due push of a kind that is off (web-push.ts).
import type { AccountDeletion } from './db/account-deletion.ts';
import { isPushTopic, PUSH_TOPICS, type PushTopic } from '../core/push.ts';
import type { Handler } from './game/actions.ts';
import { type Ctx, fail } from './game/context.ts';
import type { ServerFeature } from './game/feature.ts';
import type { RoundReset } from './db/round-reset.ts';

/** The kinds the player switched off, in the order of the options. */
export function pushOff(ctx: Ctx, uid: string): PushTopic[] {
  const rows = ctx.db
    .prepare('SELECT topic FROM push_off WHERE user_id = ?')
    .all(uid) as { topic: string }[];
  const off = new Set(rows.map((r) => r.topic));
  return PUSH_TOPICS.filter((t) => off.has(t));
}

/** The list of a request: known kinds only, else a refusal. */
const topics = (x: unknown): PushTopic[] =>
  Array.isArray(x) && x.every(isPushTopic) ? x : fail('Ungültig.');

/** Stores which kinds are off; every other kind is on. */
export const pushOptions: Handler<'pushOptions'> = (ctx, u, d) => {
  const off = new Set(topics(d.off));
  ctx.db.prepare('DELETE FROM push_off WHERE user_id = ?').run(u.id);
  const add = ctx.db.prepare(
    'INSERT INTO push_off (user_id, topic) VALUES (?, ?)',
  );
  for (const topic of off) add.run(u.id, topic);
  return 'Gespeichert.';
};

export const serverFeature = {
  actions: { pushOptions },
} satisfies ServerFeature;

export const roundReset = [
  { keeps: ['push_off'] },
] satisfies readonly RoundReset[];

/** What the deletion of an account does to the tables of this module (#578). */
export const accountDeletion = [
  {
    table: 'push_off',
    handling: 'cascade',
    reason: 'the push options of the account',
  },
] satisfies readonly AccountDeletion[];
