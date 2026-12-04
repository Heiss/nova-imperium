// A repeated action runs once (#450, owner, 2026-11-27, 292a; the shape is
// [V]): the browser sends a key with every action, once per click or submit,
// in the header `Idempotency-Key`. The server keeps the outcome of each key
// per player for a short time in memory, and a request with a key it has
// already run gets the outcome of the first run without running again. A
// request without a key, or with an invalid one, runs as before (the
// transition; #408 makes the key required). A key counts per route: the same
// key on two routes runs on both. Only outcomes that are final are
// kept: an answer, or a refusal of the game. A busy database, a server
// error, a missing session and every other failure are forgotten, so a
// resend runs again.
// Stored (owner, 2026-12-01, #551): a final outcome is also written to the
// table `action_keys` and kept there 10 minutes, so a restart between an
// action and its repetition does not run it twice; the memory stays as a
// cache in front of it. What the table keeps is only what a repeat needs
// (review of #557): an answer whose body has nothing but `ok`, `msg`,
// `error`, `code`, `recipients` and the mark of its `state`, or the message of a refusal
// of the game. Never stored are an answer with a body of its own (an
// invitation link, a page of messages, a report: what an action read or a
// token), a cookie or a file, the refusals of the limit of actions and of
// the brake, and an outcome above MAX_OUTCOME characters; those stay in
// memory only, as before #551. An invitation that was mailed is kept as
// `{ ok, msg, mailed }` without its link (`unkept`; owner, 2026-12-03, Q32):
// a repeat after a restart makes no second invitation and sends no second
// mail, and its answer has no link (the server keeps only a hash of the token:
// an admin who lost the answer invites again, which revokes the first).
// At most KEYS_PER_PLAYER rows per player.
//
// What a repeat does after a restart for what stays in memory only (measured
// with a restart of the server on the same database, owner, 2026-12-03, Q32):
//   - an invitation that was not mailed (no SMTP, mail error): runs again, a
//     second invitation, the first one revoked, no mail goes out; its link is
//     all the admin has, so it is not stored without it;
//   - a read with `data` (a page of messages, a report of the round): answers
//     again, nothing is written but a further audit entry and journal event;
//   - the refusal of the limit of actions and of the brake: the action never
//     ran, so the repeat runs it once, as a first run; the counters of the
//     limit are in memory too and only an operator restarts the server (owner,
//     2026-12-03), so they stay there;
//   - an outcome above MAX_OUTCOME: runs again (no handler is known to answer
//     so much; `scan` keeps its answer without `data`).
// An invitation whose mail is still being sent when the server dies has no
// outcome yet, in memory or in the table, and runs again as well.
// The answer of a game action is written inside the action's own
// transaction (owner, 2026-12-01, #551): the run gets a `seal` and calls it
// right before its commit, so the action and its key commit together or not
// at all. A refusal rolls the action back; it is written after the run, as
// before, and so is an outcome of a run that does not seal (an
// invitation, which awaits its mail); a failure to write one of those is
// logged and the answer goes out as it is. The admin writes seal like a
// game action (owner, 2026-12-01, #551 Q3): their key commits with the
// write and its audit entry (`audited`).
import type { IncomingMessage } from 'node:http';
import type { ActionKeyRows } from '../db/repos/action-keys.ts';
import { GameError } from '../game/context.ts';
import { ACTIONS_PER_MINUTE, LimitRefusal } from './action-limit.ts';
import type { Reply } from './app.ts';

/** The header of the key; Node gives header names in lower case. */
const KEY_HEADER = 'idempotency-key';

/** How long a key is kept in memory after its run ended, in milliseconds (60 s, [V]). */
export const KEPT_MS = 60_000;

/** How long a key is kept in the database after its run ended (10 minutes, #551 [V]). */
export const STORED_MS = 10 * 60_000;

/**
 * The keys kept per player at most, the oldest finished one goes first
 * ([V]): the actions of a minute and as many again for the admin writes,
 * which have no limit of their own. A run in progress is never dropped.
 */
export const KEYS_PER_PLAYER = 2 * ACTIONS_PER_MINUTE;

/** A key as the browser makes it: `crypto.randomUUID()`, or up to 64 such characters. */
const VALID = /^[A-Za-z0-9-]{1,64}$/;

/** The key of a request with its route, or null without a valid key. */
export function keyOf(
  req: Pick<IncomingMessage, 'headers' | 'url'>,
): string | null {
  const key = req.headers[KEY_HEADER];
  if (typeof key !== 'string' || !VALID.test(key)) return null;
  return `${new URL(req.url ?? '', 'http://localhost').pathname} ${key}`;
}

/** What a run ended with: its answer, or the error it threw. */
type Outcome = { reply: Reply } | { error: unknown };

interface Kept {
  /** When the run ended, or when it began while it is in progress. */
  at: number;
  outcome: Outcome | Promise<Outcome>;
}

/** Whether an outcome is final, so a repeat may get it again. */
const final = (o: Outcome): boolean =>
  'reply' in o ? (o.reply.status ?? 200) < 500 : o.error instanceof GameError;

/** The answer of an outcome, or its error thrown again. */
function unwrap(o: Outcome): Reply {
  if ('reply' in o) return o.reply;
  throw o.error;
}

/**
 * An outcome as it is kept: an answer without its state, which a repeat
 * builds anew. The field `state` stays, empty, as the mark for `freshState`.
 */
function slim(o: Outcome): Outcome {
  if (!('reply' in o)) return o;
  const body = o.reply.json as Record<string, unknown> | undefined;
  return body && 'state' in body
    ? { reply: { ...o.reply, json: { ...body, state: undefined } } }
    : o;
}

/**
 * The answer of a repeat with the state of now (#450, 4A): the outcome is
 * the first run's, but the browser never gets an older state than it has.
 */
export function freshState(reply: Reply, state: () => unknown): Reply {
  const body = reply.json as Record<string, unknown> | undefined;
  return body && 'state' in body
    ? { ...reply, json: { ...body, state: state() } }
    : reply;
}

/**
 * Writes the answer of a run to the table, called by the run inside its own
 * transaction right before the commit (#551); a failure throws and rolls
 * the action back.
 */
export type Seal = (reply: Reply) => void;

export interface ActionKeys {
  /**
   * Runs `run` for the player's key once: a repeat of a kept key gets the
   * outcome of the first run, `fresh` given the chance to renew its answer
   * (the state of the game). Without a key it just runs.
   */
  once(
    player: string,
    key: string | null,
    run: (seal: Seal) => Reply | Promise<Reply>,
    fresh?: (reply: Reply) => Reply,
  ): Reply | Promise<Reply>;
  /** How many players and keys are kept now (for the tests of the memory). */
  size(): { players: number; keys: number };
  /** Drops the stored keys past their time (the hourly sweep, #551). */
  sweep(): void;
}

/** The kept keys of every player, with the clock and the table. */
interface Store {
  players: Map<string, Map<string, Kept>>;
  now: () => number;
  stored?: ActionKeyRows;
  log: (message: string) => void;
}

/** The route and the key of a kept key (`keyOf`: the path, a space, the key). */
function split(routeKey: string): { route: string; key: string } {
  const at = routeKey.lastIndexOf(' ');
  return { route: routeKey.slice(0, at), key: routeKey.slice(at + 1) };
}

/** The fields of an answer the table keeps: the outcome of an action, never what it read (review of #557). */
export const STORED_FIELDS: ReadonlySet<string> = new Set([
  'ok',
  'msg',
  'state',
  'error',
  'code',
  // How many players a server message reached: the outcome of the admin
  // write „Servernachricht“, which a repeat must not send again (#551 Q3) [V].
  'recipients',
  // The new state of the check of a player the admin switched: the outcome of
  // the admin write „Automatisierung prüfen“, which a repeat must not switch
  // and audit again (#551 Q3, review of #557) [V].
  'botCheck',
  // Whether the mail of an invitation went out; with it the stored outcome of
  // an invitation says „sent“ without the link (`unkept`, #551 Q32 [V]).
  'mailed',
]);

/**
 * The actions that change the game and answer `data`: it is part of their
 * outcome, so the table keeps it (within MAX_OUTCOME; longer, the answer is
 * kept without it, and a repeat still runs nothing twice). The other actions
 * that answer `data` only read, and what they read is never stored (review of
 * #557); `action-keys.answers.test.ts` makes every action with `data` take a
 * side [V].
 */
export const KEEPS_DATA: readonly string[] = ['scan'];

/** The longest outcome the table keeps, in characters ([V]). */
export const MAX_OUTCOME = 2000;

/** Whether the body of an answer has only the fields the table keeps (none is such a body too); `data` too for an action that keeps it. */
const thin = (json: unknown, keepData = false): boolean =>
  Object.keys(json ?? {}).every(
    (k) => STORED_FIELDS.has(k) || (keepData && k === 'data'),
  );

/** The body of an answer without the fields it names as `unkept`; as it is without any. */
function leaving(
  json: unknown,
  unkept: readonly string[] = [],
): Record<string, unknown> | undefined {
  const body = json as Record<string, unknown> | undefined;
  if (!unkept.length || !body || typeof body !== 'object') return body;
  return Object.fromEntries(
    Object.entries(body).filter(([field]) => !unkept.includes(field)),
  );
}

/** The text of an outcome, or null above MAX_OUTCOME. */
const sized = (text: string): string | null =>
  text.length <= MAX_OUTCOME ? text : null;

/**
 * An outcome as the table stores it, or null for one it does not: a refusal
 * of the limit or the brake, an answer with a body of its own, a cookie or a
 * file. The empty `state` of a slim answer is stored as null, so the mark
 * for `freshState` survives JSON. The `data` of an action that keeps it
 * stays while it is short enough; else the answer is kept without it.
 */
function encode(o: Outcome): string | null {
  if ('error' in o)
    return o.error instanceof LimitRefusal
      ? null
      : sized(JSON.stringify({ refused: (o.error as Error).message }));
  const { file, cookie, json, keepData, unkept, ...rest } = o.reply;
  const body = leaving(json, unkept);
  if (file || cookie || !thin(body, keepData)) return null;
  const stored = (answer: Record<string, unknown> | undefined) => ({
    ...rest,
    json: answer && 'state' in answer ? { ...answer, state: null } : answer,
  });
  const whole = sized(JSON.stringify({ reply: stored(body) }));
  if (whole !== null || !keepData || !body) return whole;
  const without = { ...body };
  delete without.data;
  return sized(JSON.stringify({ reply: stored(without) }));
}

/** An outcome of the table, or null for a row that cannot be read. */
function decode(text: string): Outcome | null {
  try {
    const o = JSON.parse(text) as { reply?: Reply; refused?: unknown };
    if (typeof o.refused === 'string')
      return { error: new GameError(o.refused) };
    return o.reply && typeof o.reply === 'object' ? { reply: o.reply } : null;
  } catch {
    return null;
  }
}

/**
 * Writes a final outcome to the table, at most KEYS_PER_PLAYER rows per
 * player. Best effort: the action has run and committed, so a failure here
 * is logged and its answer goes out as it is (review of #557).
 */
function persist(s: Store, player: string, routeKey: string, o: Outcome): void {
  const text = encode(o);
  if (!s.stored || text === null) return;
  const { route, key } = split(routeKey);
  try {
    s.stored.put(player, route, key, text, s.now(), KEYS_PER_PLAYER);
  } catch (error) {
    s.log(`Action key not stored: ${(error as Error).message}`);
  }
}

/** The outcome the table keeps of a key after a restart, or null. */
function storedOutcome(
  s: Store,
  player: string,
  routeKey: string,
): Outcome | null {
  if (!s.stored) return null;
  const { route, key } = split(routeKey);
  const text = s.stored.get(player, route, key, s.now() - STORED_MS);
  return text === null ? null : decode(text);
}

const inProgress = (kept: Kept): boolean => kept.outcome instanceof Promise;

/**
 * Drops the keys past their time and the players left without one, of every
 * player; a run in progress stays.
 */
function sweep(store: Store): void {
  const oldest = store.now() - KEPT_MS;
  for (const [player, keys] of store.players) {
    for (const [key, kept] of keys)
      if (!inProgress(kept) && kept.at <= oldest) keys.delete(key);
    if (keys.size === 0) store.players.delete(player);
  }
}

function keep(store: Store, player: string, key: string, kept: Kept): void {
  const keys = store.players.get(player) ?? new Map<string, Kept>();
  store.players.set(player, keys);
  keys.set(key, kept);
  for (const [old, entry] of keys) {
    if (keys.size <= KEYS_PER_PLAYER) break;
    if (!inProgress(entry)) keys.delete(old);
  }
}

/** Forgets a run in progress, but never a later run of its key. */
function forget(store: Store, player: string, key: string, kept: Kept): void {
  const keys = store.players.get(player);
  if (keys?.get(key) === kept) keys.delete(key);
}

function replay(
  outcome: Outcome | Promise<Outcome>,
  fresh: (reply: Reply) => Reply,
): Reply | Promise<Reply> {
  if (outcome instanceof Promise) return outcome.then((o) => fresh(unwrap(o)));
  return fresh(unwrap(outcome));
}

/**
 * Keeps an outcome that is final, in memory and, unless the run sealed it
 * inside its transaction, in the table.
 */
function settle(
  s: Store,
  player: string,
  key: string,
  o: Outcome,
  sealed: boolean,
): void {
  if (!final(o)) return;
  const kept = slim(o);
  keep(s, player, key, { at: s.now(), outcome: kept });
  if (!sealed) persist(s, player, key, kept);
}

/**
 * The seal of a run: writes its answer as the table keeps it, inside the
 * run's transaction; nothing for an answer the table does not keep.
 */
function sealOf(
  s: Store,
  player: string,
  routeKey: string,
  sealed: () => void,
): Seal {
  return (reply) => {
    const text = encode(slim({ reply }));
    if (!s.stored || text === null) return;
    const { route, key } = split(routeKey);
    s.stored.put(player, route, key, text, s.now(), KEYS_PER_PLAYER);
    sealed();
  };
}

/** The first run of a key: its outcome is kept when it is final. */
function first(
  store: Store,
  player: string,
  key: string,
  run: (seal: Seal) => Reply | Promise<Reply>,
): Reply | Promise<Reply> {
  let sealed = false;
  let result: Reply | Promise<Reply>;
  try {
    result = run(sealOf(store, player, key, () => (sealed = true)));
  } catch (error) {
    // A thrown run rolled back, its seal too.
    settle(store, player, key, { error }, false);
    throw error;
  }
  if (!(result instanceof Promise)) {
    settle(store, player, key, { reply: result }, sealed);
    return result;
  }
  // A run that awaits (the mail of an invitation): a repeat meanwhile waits
  // for it, and a run that ends without a final outcome is forgotten. Its
  // time counts from its end.
  const pending = result.then(
    (reply): Outcome => ({ reply }),
    (error: unknown): Outcome => ({ error }),
  );
  const kept: Kept = { at: store.now(), outcome: pending };
  keep(store, player, key, kept);
  return pending.then((o) => {
    if (final(o)) {
      kept.at = store.now();
      kept.outcome = slim(o);
      if (!sealed) persist(store, player, key, kept.outcome);
    } else forget(store, player, key, kept);
    return unwrap(o);
  });
}

/**
 * The keys of the players, in memory and, given the table, stored (#551).
 * After a restart a key the memory no longer has is read from the table.
 */
export function actionKeys(
  now: () => number,
  stored?: ActionKeyRows,
  log: (message: string) => void = () => {},
): ActionKeys {
  const store: Store = { players: new Map(), now, stored, log };
  return {
    once(player, key, run, fresh = (reply) => reply) {
      // Without a key there is nothing to keep, and nothing to seal.
      if (key === null) return run(() => {});
      sweep(store);
      const kept = store.players.get(player)?.get(key);
      if (kept) return replay(kept.outcome, fresh);
      const found = storedOutcome(store, player, key);
      if (!found) return first(store, player, key, run);
      keep(store, player, key, { at: now(), outcome: found });
      return replay(found, fresh);
    },
    sweep() {
      store.stored?.purge(now() - STORED_MS);
    },
    size() {
      let keys = 0;
      for (const kept of store.players.values()) keys += kept.size;
      return { players: store.players.size, keys };
    },
  };
}
