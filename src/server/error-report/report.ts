// The error reports to GitHub (#549; owner, 2026-11-30 and 2026-12-01): an
// admin connects the GitHub App once; every admin shares the connection, but
// its token is never shown and is used only here. Server and browser errors
// of the log (never problem reports) are grouped by the fingerprint of their
// kind; a new kind gets an issue in the repository of the game (or a comment
// on the issue another instance already opened), a kind that occurred again
// a comment, at most one an hour. An instance reports at most 20 new kinds a
// day [V]; every report carries its anonymous mark. With the admin switch
// „Fehler automatisch an GitHub melden“ the hourly sweep reports; without it
// an admin reports a kind by hand from the tab „Fehler“.
import { randomUUID } from 'node:crypto';
import { DAY, record } from '../audit.ts';
import { type Ctx, fail } from '../game/context.ts';
import type { RoundReset } from '../db/round-reset.ts';
import {
  type GithubApi,
  GithubError,
  type Poll,
  type Tokens,
} from './github.ts';
import {
  browserFamily,
  fingerprintOf,
  issueBody,
  issueTitle,
  kindOf,
  namesPattern,
  publicText,
  type ReportFacts,
  repeatComment,
} from './text.ts';
import { seal, unseal } from './token.ts';

/** What the reports need from the server: the App (null until the owner set it up) and the key of its token. */
export interface ReportDeps {
  github: GithubApi | null;
  /** The key the token is sealed with (`tokenKey` of the data folder), read when needed. */
  key: () => string;
}

const HOUR = 3_600_000;
/** New kinds of error an instance reports per UTC day [V: 20] (owner, 2026-12-01). */
export const NEW_KINDS_PER_DAY = 20;
/** The token is renewed this long before it expires. */
const RENEW_MS = 60_000;
/** The key of the admin switch in `settings`. */
const AUTO_KEY = 'errorReportAuto';

/** The state of the reports as the admin's tab „Fehler“ shows it; never a token. */
export interface ReportStatus {
  /** Whether the owner set up the App (its client ID). */
  configured: boolean;
  /** The connection: since when and by whom; null without one. */
  connected: { since: number; by: string | null } | null;
  /** „Fehler automatisch an GitHub melden“. */
  auto: boolean;
}

export function reportStatus(ctx: Ctx, deps: ReportDeps): ReportStatus {
  const row = ctx.db
    .prepare(
      `SELECT c.since, u.name AS by FROM github_connection c
       LEFT JOIN users u ON u.id = c.by WHERE c.id = 1`,
    )
    .get() as { since: number; by: string | null } | undefined;
  return {
    configured: deps.github !== null,
    connected: row ? { since: row.since, by: row.by } : null,
    auto: ctx.admin.setting(AUTO_KEY) === 1,
  };
}

/** The anonymous mark of this instance, made once (owner, 2026-12-01). */
export function instanceMark(ctx: Ctx): string {
  const row = ctx.db
    .prepare('SELECT mark FROM instance_mark WHERE id = 1')
    .get() as { mark: string } | undefined;
  if (row) return row.mark;
  const mark = randomUUID();
  ctx.db
    .prepare('INSERT INTO instance_mark (id, mark) VALUES (1, ?)')
    .run(mark);
  return mark;
}

const app = (deps: ReportDeps): GithubApi =>
  deps.github ?? fail('Die GitHub-App ist nicht eingerichtet.');

// The admins who are connecting: the device code GitHub gave, until when
// it holds and when the next poll may ask. In memory: a restart asks to
// connect again.
interface Connecting {
  device: string;
  until: number;
  interval: number;
  next: number;
}
const pending = new Map<string, Connecting>();

/** What the admin sees while connecting: the code to type, where, and until when. */
export interface Connection {
  code: string;
  url: string;
  until: number;
}

/** „Mit GitHub verbinden“: a code for the admin `uid` to type on GitHub (device flow). */
export async function startConnection(
  ctx: Ctx,
  deps: ReportDeps,
  uid: string,
): Promise<Connection> {
  const d = await app(deps).start();
  const now = ctx.now();
  const until = now + d.expiresIn * 1000;
  const interval = d.interval * 1000;
  pending.set(uid, { device: d.device, until, interval, next: now + interval });
  return { code: d.user, url: d.url, until };
}

/** One poll of the admin's page: connected, or how many ms to wait before the next. */
export async function pollConnection(
  ctx: Ctx,
  deps: ReportDeps,
  uid: string,
): Promise<{ connected: boolean; wait: number }> {
  const github = app(deps);
  const p = pending.get(uid);
  const now = ctx.now();
  if (!p || p.until <= now) {
    pending.delete(uid);
    return fail('Der Code ist abgelaufen. Bitte noch einmal verbinden.');
  }
  if (now < p.next) return { connected: false, wait: p.next - now };
  let answer: Poll;
  try {
    answer = await github.poll(p.device);
  } catch (error) {
    pending.delete(uid);
    throw error;
  }
  if (typeof answer === 'string') {
    // GitHub's „slow_down“: five seconds more between the polls.
    if (answer === 'slower') p.interval += 5000;
    p.next = now + p.interval;
    return { connected: false, wait: p.interval };
  }
  pending.delete(uid);
  store(ctx, deps, answer, uid, now);
  return { connected: true, wait: 0 };
}

function store(
  ctx: Ctx,
  deps: ReportDeps,
  t: Tokens,
  by: string | null,
  since: number,
): void {
  ctx.db
    .prepare(
      `INSERT INTO github_connection (id, tokens, expires, by, since)
       VALUES (1, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET tokens = excluded.tokens,
         expires = excluded.expires, by = excluded.by, since = excluded.since`,
    )
    .run(
      seal(
        JSON.stringify({ access: t.access, refresh: t.refresh }),
        deps.key(),
      ),
      t.expires,
      by,
      since,
    );
}

/** „Trennen“: the token is deleted. */
export function disconnect(ctx: Ctx): void {
  ctx.db.prepare('DELETE FROM github_connection WHERE id = 1').run();
}

/** „Fehler automatisch an GitHub melden“ on or off. */
export const setAuto = (ctx: Ctx, on: boolean): void =>
  ctx.admin.putSettings([[AUTO_KEY, on ? 1 : 0]]);

/** The access token of the connection, renewed when it is about to expire; null without a usable one. */
async function accessToken(ctx: Ctx, deps: ReportDeps): Promise<string | null> {
  const row = ctx.db
    .prepare(
      'SELECT tokens, expires, by, since FROM github_connection WHERE id = 1',
    )
    .get() as
    | {
        tokens: string;
        expires: number | null;
        by: string | null;
        since: number;
      }
    | undefined;
  const open = row && unseal(row.tokens, deps.key());
  if (!row || !open) return null;
  const t = JSON.parse(open) as { access: string; refresh: string | null };
  if (row.expires === null || row.expires - ctx.now() > RENEW_MS)
    return t.access;
  if (!t.refresh) return lose(ctx, 'expired');
  let renewed: Tokens;
  try {
    renewed = await app(deps).refresh(t.refresh);
  } catch (error) {
    // GitHub refused the renewal (the refresh token expired or was revoked):
    // the connection is gone. Any other failure (GitHub down) keeps it.
    if (error instanceof GithubError && REFUSED.includes(error.status))
      return lose(ctx, 'refused');
    throw error;
  }
  store(ctx, deps, renewed, row.by, row.since);
  return renewed.access;
}

/** The answers of GitHub that refuse a renewal for good [V]. */
const REFUSED = [400, 401];

/**
 * The connection is gone (#561, owner's Q9 of #549): its row is deleted with
 * an audit entry in one transaction, so the tab shows „Mit GitHub verbinden“
 * again and the hourly sweep stops. The entry holds the reason, no token.
 */
function lose(ctx: Ctx, reason: 'expired' | 'refused'): null {
  ctx.tx(() => {
    disconnect(ctx);
    record(ctx, {
      category: 'admin.write',
      action: 'githubLost',
      detail: { reason },
    });
  });
  return null;
}

interface EventRow {
  kind: 'server' | 'client';
  time: number;
  first: number;
  action: string;
  page: string;
  version: string;
  browser: string;
  message: string;
  detail: string;
  count: number;
}

/** One kind of error with its public facts and its rows. */
interface Kind {
  facts: ReportFacts;
  rows: EventRow[];
}

/** The words of the database that name a person (#549). */
function names(ctx: Ctx): RegExp | null {
  const rows = ctx.db
    .prepare(
      `SELECT name FROM users UNION SELECT name FROM guilds
       UNION SELECT tag FROM guilds UNION SELECT name FROM planets`,
    )
    .all() as { name: string }[];
  return namesPattern(rows.map((r) => r.name));
}

/** The kinds of the server and browser errors of the log, by fingerprint. */
export function errorKinds(ctx: Ctx): Map<string, Kind> {
  const rows = ctx.db
    .prepare(
      `SELECT kind, time, first, action, page, version, browser, message,
        detail, count FROM error_events
       WHERE kind IN ('server', 'client') ORDER BY first, id`,
    )
    .all() as EventRow[];
  const words = names(ctx);
  const mark = instanceMark(ctx);
  const kinds = new Map<string, Kind>();
  for (const r of rows) {
    const message = publicText(r.message, words);
    const stack = publicText(r.detail, words);
    const k = kindOf(message, stack);
    const fingerprint = fingerprintOf(k);
    const kind = kinds.get(fingerprint) ?? {
      facts: {
        fingerprint,
        kind: r.kind,
        name: k.name,
        place: publicText(r.kind === 'server' ? r.action : r.page, words),
        message,
        stack,
        versions: [],
        browsers: [],
        first: r.first,
        last: r.time,
        instance: mark,
      },
      rows: [],
    };
    kinds.set(fingerprint, kind);
    kind.rows.push(r);
    const f = kind.facts;
    f.first = Math.min(f.first, r.first);
    f.last = Math.max(f.last, r.time);
    const version = f.versions.find(([v]) => v === r.version);
    if (version) version[1] += r.count;
    else f.versions.push([r.version, r.count]);
    const family = browserFamily(r.browser);
    if (family && !f.browsers.includes(family)) f.browsers.push(family);
  }
  return kinds;
}

/** What one report did. */
export interface ReportResult {
  created: number;
  commented: number;
  /** Kinds left for later: the hour of their last comment is not over, or the day's limit is reached. */
  waiting: number;
}

interface Reported {
  issue: number;
  covered: number;
  written: number;
}

/** The occurrences of a kind after `after`. */
const countAfter = (kind: Kind, after: number): number =>
  kind.rows.filter((r) => r.time > after).reduce((n, r) => n + r.count, 0);

type Outcome = 'created' | 'commented' | 'waiting' | 'none';

/** A kind this instance reported before: a comment on what is new, at most one an hour. */
async function repeat(
  ctx: Ctx,
  github: GithubApi,
  token: string,
  kind: Kind,
  done: Reported,
): Promise<{ outcome: Outcome; issue: number }> {
  const again = countAfter(kind, done.covered);
  if (!again) return { outcome: 'none', issue: done.issue };
  if (ctx.now() - done.written < HOUR)
    return { outcome: 'waiting', issue: done.issue };
  await github.comment(token, done.issue, repeatComment(kind.facts, again));
  return { outcome: 'commented', issue: done.issue };
}

/** A kind new to this instance: within the day's limit, a comment on the issue another instance opened, or a new issue. */
async function first(
  ctx: Ctx,
  github: GithubApi,
  token: string,
  kind: Kind,
): Promise<{ outcome: Outcome; issue: number }> {
  const now = ctx.now();
  const today = ctx.db
    .prepare('SELECT COUNT(*) AS n FROM error_reports WHERE first >= ?')
    .get(now - (now % DAY)) as { n: number };
  if (today.n >= NEW_KINDS_PER_DAY) return { outcome: 'waiting', issue: 0 };
  const f = kind.facts;
  const found = await github.find(token, f.fingerprint);
  if (found === null)
    return {
      outcome: 'created',
      issue: await github.create(token, issueTitle(f), issueBody(f)),
    };
  await github.comment(
    token,
    found,
    repeatComment(f, countAfter(kind, -Infinity)),
  );
  return { outcome: 'commented', issue: found };
}

/** One kind reported, remembered and written into the audit log. */
async function reportKind(
  ctx: Ctx,
  github: GithubApi,
  token: string,
  kind: Kind,
  actor: string | null,
): Promise<Outcome> {
  const f = kind.facts;
  const done = ctx.db
    .prepare(
      'SELECT issue, covered, written FROM error_reports WHERE fingerprint = ?',
    )
    .get(f.fingerprint) as Reported | undefined;
  const { outcome, issue } = done
    ? await repeat(ctx, github, token, kind, done)
    : await first(ctx, github, token, kind);
  if (outcome === 'none' || outcome === 'waiting') return outcome;
  const now = ctx.now();
  ctx.db
    .prepare(
      `INSERT INTO error_reports (fingerprint, issue, first, covered, written)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(fingerprint) DO UPDATE SET covered = excluded.covered,
         written = excluded.written`,
    )
    .run(f.fingerprint, issue, now, f.last, now);
  record(ctx, {
    category: 'admin.write',
    action: 'errorReport',
    actor,
    detail: { fingerprint: f.fingerprint, issue, made: outcome === 'created' },
  });
  return outcome;
}

// One report at a time, so a kind never gets two issues from this instance.
let running: Promise<unknown> = Promise.resolve();

/**
 * Reports every kind of the log with something new under `actor` (the
 * admin who pressed the button; null for the switch). Refuses without a
 * connection; a refusal of GitHub ends the report and is thrown on.
 */
export function reportErrors(
  ctx: Ctx,
  deps: ReportDeps,
  actor: string | null,
): Promise<ReportResult> {
  const run = running.then(async () => {
    const github = app(deps);
    const token =
      (await accessToken(ctx, deps)) ??
      fail('GitHub ist nicht verbunden. Bitte noch einmal verbinden.');
    const result: ReportResult = { created: 0, commented: 0, waiting: 0 };
    for (const kind of errorKinds(ctx).values()) {
      const done = await reportKind(ctx, github, token, kind, actor);
      if (done !== 'none') result[done]++;
    }
    return result;
  });
  running = run.catch(() => undefined);
  return run;
}

/** The connection, the reports and the mark are kept over a new round. */
export const roundReset = [
  { keeps: ['github_connection', 'error_reports', 'instance_mark'] },
] satisfies readonly RoundReset[];
