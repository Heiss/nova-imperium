import type { AccountDeletion } from './db/account-deletion.ts';
import { createHash } from 'node:crypto';
import { generateVAPIDKeys, sendNotification } from 'web-push';
import { settle } from '../core/settle.ts';
import { fail, universe, type Ctx } from './game/context.ts';
import {
  orderPush,
  queuePush,
  scheduleShipyard,
  type PushKind,
} from './push-store.ts';
import type { RoundReset } from './db/round-reset.ts';
import type { ServerFeature } from './game/feature.ts';
import { noteServerError } from './error-log.ts';

const TITLES: Record<PushKind, string> = {
  buildings: 'Das Werk ist vollbracht',
  research: 'Forschung abgeschlossen',
  shipyard: 'Auftrag der Schiffsschmiede abgeschlossen',
  fleet: 'Flottenereignis',
  messages: 'Neue Nachricht',
  // The guild chat of #169 (owner, 2026-11-15); its pushes name their text.
  guilds: 'Neue Nachricht im Gilden-Chat',
};
const TTL = 3600;
const MAX_ATTEMPTS = 4;

interface Subscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

interface Job extends Subscription {
  kind: PushKind;
  event_key: string;
  due: number;
  attempts: number;
  body: string | null;
}

function supportedHost(host: string): boolean {
  return (
    host === 'fcm.googleapis.com' ||
    host === 'updates.push.services.mozilla.com' ||
    host.endsWith('.push.apple.com') ||
    host.endsWith('.notify.windows.com')
  );
}

function allowedEndpoint(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048)
    return fail('Ungültige Push-Adresse.');
  const url = URL.parse(value);
  if (
    url?.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    url.hash
  )
    return fail('Ungültige Push-Adresse.');
  if (!supportedHost(url.hostname))
    return fail('Dieser Push-Dienst wird nicht unterstützt.');
  return url.href;
}

function subscriptionKey(value: unknown, length: number): string {
  if (
    typeof value !== 'string' ||
    !/^[\w-]+$/.test(value) ||
    Buffer.from(value, 'base64url').length !== length
  )
    return fail('Ungültiger Push-Schlüssel.');
  return value;
}

export function savePushSubscription(
  ctx: Ctx,
  uid: string,
  body: Record<string, unknown>,
): void {
  const endpoint = allowedEndpoint(body.endpoint);
  const keys = body.keys as Record<string, unknown> | undefined;
  const p256dh = subscriptionKey(keys?.p256dh, 65);
  const auth = subscriptionKey(keys?.auth, 16);
  ctx.tx(() => {
    const db = ctx.db;
    const count = db
      .prepare(
        'SELECT count(*) AS n FROM push_subscriptions WHERE user_id = ? AND endpoint != ?',
      )
      .get(uid, endpoint) as { n: number };
    if (count.n >= 10) fail('Zu viele Geräte für dieses Konto.');
    const changed = db
      .prepare(
        `
    INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth) VALUES (?, ?, ?, ?)
    ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth
      WHERE user_id = excluded.user_id
  `,
      )
      .run(endpoint, uid, p256dh, ctx.vault.seal(auth, devicePlace(endpoint)));
    if (!changed.changes)
      fail('Diese Push-Anmeldung gehört zu einem anderen Konto.');
    scheduleCurrentOrders(ctx, uid);
  });
}

function scheduleCurrentOrders(ctx: Ctx, uid: string): void {
  const now = ctx.wall();
  const research = ctx.players.get(uid)?.rq;
  if (research && research.end > now)
    queuePush(
      ctx,
      uid,
      orderPush('research', String(research.start), research.end),
    );
  for (const planet of ctx.planets.ofOwner(uid)) {
    const p = settle(planet, now, universe(ctx));
    if (p.bq)
      queuePush(
        ctx,
        uid,
        orderPush('buildings', `${p.id}:${p.bq.start}`, p.bq.end),
      );
    scheduleShipyard(ctx, p);
  }
}

export function deletePushSubscription(
  ctx: Ctx,
  uid: string,
  endpoint: unknown,
): void {
  ctx.db
    .prepare(
      'DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?',
    )
    .run(allowedEndpoint(endpoint), uid);
}

/** Where the private key is sealed, and the auth secret of a device (#620). */
export const VAPID_PLACE = 'push_keys:1';
export const devicePlace = (endpoint: string): string =>
  `push_subscriptions:${endpoint}`;

export function vapidKeys(ctx: Ctx): { publicKey: string; privateKey: string } {
  const db = ctx.db;
  return ctx.tx(() => {
    const existing = db
      .prepare(
        'SELECT public_key AS publicKey, private_key AS privateKey FROM push_keys WHERE id = 1',
      )
      .get() as { publicKey: string; privateKey: string } | undefined;
    if (existing)
      return {
        ...existing,
        privateKey: ctx.vault.open(existing.privateKey, VAPID_PLACE),
      };
    const keys = generateVAPIDKeys();
    db.prepare('INSERT INTO push_keys VALUES (1, ?, ?)').run(
      keys.publicKey,
      ctx.vault.seal(keys.privateKey, VAPID_PLACE),
    );
    return keys;
  });
}

function pending(ctx: Ctx, now: number): Job[] {
  ctx.db.prepare('DELETE FROM push_jobs WHERE due <= ?').run(now - TTL * 1000);
  // A due push of a kind its player switched off is dropped (#192).
  ctx.db
    .prepare(
      `
    DELETE FROM push_jobs WHERE retry_at <= ? AND topic IN (
      SELECT o.topic FROM push_off o JOIN push_subscriptions s USING (user_id)
      WHERE s.endpoint = push_jobs.endpoint
    )
  `,
    )
    .run(now);
  const jobs = ctx.db
    .prepare(
      `
    SELECT j.*, s.p256dh, s.auth FROM push_jobs j
    JOIN push_subscriptions s USING (endpoint)
    WHERE j.retry_at <= ? ORDER BY j.retry_at LIMIT 20
  `,
    )
    .all(now) as Job[];
  return jobs.map((job) => ({
    ...job,
    auth: ctx.vault.open(job.auth, devicePlace(job.endpoint)),
  }));
}

function discard(ctx: Ctx, job: Job): void {
  ctx.db
    .prepare(
      'DELETE FROM push_jobs WHERE endpoint = ? AND kind = ? AND event_key = ?',
    )
    .run(job.endpoint, job.kind, job.event_key);
}

function retry(ctx: Ctx, job: Job, error: unknown): void {
  const status = (error as { statusCode?: number } | null)?.statusCode;
  if (status === 404 || status === 410) {
    ctx.db
      .prepare('DELETE FROM push_subscriptions WHERE endpoint = ?')
      .run(job.endpoint);
  } else if (
    job.attempts + 1 >= MAX_ATTEMPTS ||
    (status && status >= 400 && status < 500 && status !== 429)
  ) {
    discard(ctx, job);
  } else {
    ctx.db
      .prepare(
        `
      UPDATE push_jobs SET attempts = attempts + 1, retry_at = ?
      WHERE endpoint = ? AND kind = ? AND event_key = ?
    `,
      )
      .run(
        ctx.wall() + 30_000 * 2 ** job.attempts,
        job.endpoint,
        job.kind,
        job.event_key,
      );
  }
}

type SendPush = (job: Subscription, payload: string) => Promise<unknown>;

function pushSender(ctx: Ctx, subject: string): SendPush {
  const vapidDetails = { subject, ...vapidKeys(ctx) };
  return (job, payload) =>
    sendNotification(
      {
        endpoint: allowedEndpoint(job.endpoint),
        keys: { p256dh: job.p256dh, auth: job.auth },
      },
      payload,
      { vapidDetails, TTL, timeout: 5000 },
    );
}

export async function deliverPush(ctx: Ctx, send: SendPush): Promise<void> {
  for (const job of pending(ctx, ctx.wall())) {
    const tag = createHash('sha256')
      .update(`${job.kind}:${job.event_key}`)
      .digest('hex');
    try {
      await send(
        job,
        JSON.stringify({
          title: job.body ?? TITLES[job.kind],
          view: job.kind,
          tag,
        }),
      );
      discard(ctx, job);
    } catch (error) {
      retry(ctx, job, error);
    }
  }
}

export function startPushDelivery(
  ctx: Ctx,
  subject: string,
  onFailure: (error: unknown) => void,
): () => Promise<void> {
  const send = pushSender(ctx, subject);
  let pending: Promise<void> | null = null;
  const timer = setInterval(() => {
    pending ??= deliverPush(ctx, send)
      .catch(onFailure)
      .finally(() => {
        pending = null;
      });
  }, 5000);
  return async () => {
    clearInterval(timer);
    await pending;
  };
}

/** The keys of the server and the subscriptions of the browsers live through the rounds. */
export const roundReset = [
  { keeps: ['push_keys', 'push_subscriptions'] },
] satisfies readonly RoundReset[];

/** What the deletion of an account does to the tables of this module (#578). */
export const accountDeletion = [
  {
    table: 'push_keys',
    handling: 'keepAnonymised',
    reason: 'the keys of the server',
  },
  {
    table: 'push_subscriptions',
    handling: 'cascade',
    reason: 'the push subscriptions of the account',
  },
] satisfies readonly AccountDeletion[];

/**
 * A failed Web Push delivery: the console keeps its short line, because push
 * errors can name endpoints; the error log gets the scrubbed error.
 */
export function pushFailure(
  context: Ctx,
  logger: (message: string, error?: unknown) => void,
  version: string | null,
): (error: unknown) => void {
  return (error) => {
    logger('Web Push delivery failed');
    noteServerError(context, { action: 'push', error, version }, logger);
  };
}

export const serverFeature = {
  // The delivery of the push messages while the server runs, if it is on (#614).
  starts: [
    {
      order: 40,
      name: 'push delivery',
      start: ({ context, config, logger, version }) =>
        config.webPush
          ? startPushDelivery(
              context,
              config.publicUrl,
              pushFailure(context, logger, version),
            )
          : undefined,
    },
  ],
} satisfies ServerFeature;
