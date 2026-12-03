// What the game logic needs from outside: the repositories with their unit of
// work, the clock, chance and ids. Tests pass a fixed clock and a seeded
// generator.
import { noVault, type Vault } from '../data-key.ts';
import { randomBytes } from 'node:crypto';
import type { Rng } from '../../core/battle.ts';
import type { Coords, Resources, Universe } from '../../core/types.ts';
import type { Db } from '../db/database.ts';
import type { Repositories } from '../db/repos/index.ts';
import type { Report } from '../db/repos/reports.ts';
import type { Store } from '../db/store.ts';
import { queuePush, type PushJob } from '../push-store.ts';
import { journaled } from './journal.ts';

export interface Ctx extends Repositories {
  /** The unit of work: one immediate SQLite transaction. Repositories never open one. */
  tx: <T>(fn: () => T) => T;
  /** For the SQL that has no repository yet (#117). */
  db: Db;
  now: () => number;
  rng: Rng;
  id: () => string;
  /** Seals the secrets of the database (#620). */
  vault: Vault;
}

const randomId = (): string => randomBytes(9).toString('base64url');

export function createCtx(
  store: Store,
  over: Partial<Pick<Ctx, 'now' | 'rng' | 'id' | 'vault'>> = {},
): Ctx {
  const ctx: Ctx = {
    ...store.repos,
    db: store.db,
    tx: (fn) => store.tx(fn),
    now: Date.now,
    rng: Math.random,
    id: randomId,
    vault: noVault,
    ...over,
  };
  // The places and reports note what they commit for the journal of the round (#235).
  return Object.assign(ctx, journaled(ctx, store.repos));
}

/** A mistake of the player: the message is shown to them. */
export class GameError extends Error {}

export const fail = (message: string): never => {
  throw new GameError(message);
};

export const universe = (ctx: Ctx): Universe => ctx.admin.universe();

export const int = (v: unknown, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, Math.floor(Number(v) || 0)));

// What no text of the server keeps (#618): the C0 and C1 controls, the
// bidirectional overrides, isolates and marks (they reverse the display of
// what follows), the zero-width and invisible characters and the soft hyphen
// (they hide a difference between two names) and the line and paragraph
// separators (a name is one line).
// The class (inside `[]`) of what no text keeps besides the C0 controls: the
// C1 controls, the soft hyphen, the zero-width, directional and separator
// characters. The error log takes it too (`UNSEEN`, #626): one place.
const UNSEEN_CLASS =
  '\\u007f-\\u009f\\u00ad\\u200b-\\u200f\\u2028-\\u202e\\u2060\\u2066-\\u2069\\ufeff';
const CONTROL = new RegExp(`[\\u0000-\\u001f${UNSEEN_CLASS}]`, 'g');
/**
 * The characters no text keeps besides the C0 controls, for a text that treats
 * those on its own (the error log, #626). Only for `String.replace`: the flag
 * `g` makes `test` and `exec` carry `lastIndex` from one call to the next.
 */
export const UNSEEN = new RegExp(`[${UNSEEN_CLASS}]`, 'g');
/** A text without control, bidirectional and invisible characters, trimmed. */
export const clean = (v: unknown): string =>
  String(v ?? '')
    .replace(CONTROL, '')
    .trim();
export const str = (v: unknown, max: number): string => clean(v).slice(0, max);

// The same, but the line break stays (the separators U+2028 and U+2029 become
// one, below), and so do the zero-width joiner and non-joiner (U+200C, U+200D),
// which emoji and some scripts need [V].
const CONTROL_BUT_BREAK =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;
/**
 * A text of several lines (the text of a private message, option 1a of the
 * owner's decision 84): "\r\n" and "\r" become "\n", the line breaks stay,
 * every other control, bidirectional and invisible character goes (#618),
 * trimmed. No limit of breaks in a row.
 */
export const cleanLines = (v: unknown): string =>
  String(v ?? '')
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(CONTROL_BUT_BREAK, '')
    .trim();

export const coords = (c: Coords): string => `[${c.g}:${c.s}:${c.p}]`;
export const fmt = (n: number): string =>
  Math.floor(n || 0).toLocaleString('de-DE');
export const resLine = (r: Resources): string =>
  `Adamant ${fmt(r.m)} · Psikristall ${fmt(r.c)} · Promethium ${fmt(r.d)}`;

/**
 * A report as a producer writes it. `participants` are the ids of the
 * players the report names besides its recipient (owner, 2026-12-01, #578):
 * the deletion of an account finds its reports only by them, never by a
 * title or a name; a report that names nobody else gives `[]`.
 */
export type ReportInput = Pick<Report, 'time' | 'type' | 'title'> & {
  participants: readonly string[];
} & Record<string, unknown>;

/** The push of a report: its kind (#192), the view („Nachrichten“ unless named) and its text. */
export type ReportPush = Pick<PushJob, 'topic'> &
  Partial<Pick<PushJob, 'kind' | 'body'>>;

export function addReport(
  ctx: Ctx,
  uid: string,
  report: ReportInput,
  push: ReportPush,
): void {
  if (!ctx.players.get(uid)) return;
  const id = ctx.id();
  ctx.reports.addReport(
    uid,
    { ...report, id } as Report,
    universe(ctx).maxReports,
  );
  queuePush(ctx, uid, { kind: 'messages', ...push, key: id, due: ctx.now() });
}
