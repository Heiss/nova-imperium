// The HTTP interface: a JSON API under /api, the client files, /healthz.
import { randomBytes, randomUUID } from 'node:crypto';
import { audited, record, type AuditEntry } from '../audit.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import * as auth from '../auth.ts';
import * as security from '../account-security.ts';
import * as passkeys from '../passkeys.ts';
import type { Config } from '../config.ts';
import { deleteAccount } from '../delete-account.ts';
import { noteServerError } from '../error-log.ts';
import { isDatabaseBusy } from '../db/database.ts';
import type { User } from '../db/repos/players.ts';
import { requireAdmin } from '../game/admin.ts';
import { STALE_BUILD, STALE_TEXT, sentBuild, staleBuild } from './build.ts';
import { contracts as activity } from './contracts/activity.ts';
import { route } from './route.ts';
import { type Ctx, GameError } from '../game/context.ts';
import { answerOf } from '../game/actions.ts';
import { ACTIONS, ADMIN_ACTIONS, runAction } from '../game/dispatch.ts';
import { recordActivity } from '../game/activity.ts';
import { mainPlanet } from '../game/main-planet.ts';
import { pmOpenOf } from '../game/private-messages.ts';
import { playerNamed } from '../game/player-named.ts';
import { stateFor } from '../game/state.ts';
import { type Mailer, invitationMail } from '../mail.ts';
import { sendQueued } from '../mail-queue.ts';
import {
  deletePushSubscription,
  savePushSubscription,
  vapidKeys,
} from '../web-push.ts';
import {
  type ActionKeys,
  actionKeys,
  freshState,
  KEEPS_DATA,
  keyOf,
  type Seal,
} from './action-keys.ts';
import { requestWatch, type RequestWatch } from './account-watch.ts';
import { actionLimit, type ActionLimit } from './action-limit.ts';
import { RateLimiter } from './rate-limit.ts';
import { BodyTooLarge, clientIp, cookies, readJson } from './request.ts';
import { SECURITY_HEADERS } from './security.ts';
import { adminRoutes } from './admin.ts';
import { CSP_REPORT_ROUTE, errorRoutes } from './errors.ts';
import { playtimeRoutes } from './playtime.ts';
import { cachedStatic, loadStatic } from './static.ts';
import { hasAuthenticator } from '../authenticator.ts';
import { authenticatorRoutes } from './authenticator.ts';
import { beginAppLogin, beginLogin, loginCodeRoutes } from './login-code.ts';
import type { News } from '../news.ts';

export interface AppDeps {
  ctx: Ctx;
  cfg: Config;
  mailer: Mailer | null;
  publicDir: string;
  log?: (msg: string, e?: unknown) => void;
  /** „Neuigkeiten“ from CHANGELOG.md (news.ts). */
  news?: News;
  /** The salt of the account watch (address-salt.ts); a random one in tests (#540). */
  salt?: Uint8Array;
  /** The build id of the client; a call of another build is a 409 (build.ts). */
  build?: string | null;
}

export const COOKIE = 'nova_session';

export interface Call {
  requestId: string;
  req: IncomingMessage;
  res: ServerResponse;
  body: Record<string, unknown>;
  token: string | undefined;
}

export type Reply = {
  status?: number;
  json?: unknown;
  /** One Set-Cookie header, or several (the session and the end of a sign-in). */
  cookie?: string | string[];
  /** A download instead of JSON (the ZIP of the admin tab „Fehler“). */
  file?: { type: string; name: string; body: Uint8Array };
  /** The action changed the game and its `data` is part of its outcome: the table of action keys keeps it too (#551, KEEPS_DATA). */
  keepData?: boolean;
  /**
   * Fields of the `json` that the table of action keys leaves out when it keeps
   * the outcome: a secret the answer carries (the link of an invitation), which a
   * repeat after a restart does not get again but does not need to run for.
   */
  unkept?: readonly string[];
};
/** Refuses a request that exceeds the rate limit. */
export type Guard = (req: IncomingMessage) => void;
/** Starts a session for a signed-in user. */
export type Enter = (u: User, remember?: boolean) => Reply;
export type Handler = (call: Call) => Reply | Promise<Reply>;

function send(
  res: ServerResponse,
  status: number,
  type: string,
  body: string | Uint8Array,
  extra: Record<string, string | string[]> = {},
): void {
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'content-type': type,
    ...extra,
  });
  res.end(body);
}

const json = (
  res: ServerResponse,
  status: number,
  value: unknown,
  cookie?: string | string[],
): void =>
  send(res, status, 'application/json; charset=utf-8', JSON.stringify(value), {
    'cache-control': 'no-store',
    ...(cookie ? { 'set-cookie': cookie } : {}),
  });

export function sessionCookie(
  cfg: Config,
  token: string | null,
  remember = true,
): string {
  const secure = cfg.secureCookies ? '; Secure' : '';
  const life = token ? cfg.sessionDays * 86400 : 0;
  const age = token && !remember ? '' : `; Max-Age=${life}`;
  return `${COOKIE}=${token ?? ''}; HttpOnly; Path=/; SameSite=Lax${age}${secure}`;
}

/**
 * Cross-site requests are refused: JSON only, and the Origin must be ours. A
 * POST without `Origin` is refused like a foreign one (#328, owner,
 * 2026-11-19): a browser sends the header on every fetch POST, so only a
 * script outside the page leaves it out. GET and HEAD are not checked.
 */
export function crossSite(req: IncomingMessage, cfg: Config): boolean {
  if (req.method !== 'POST') return false;
  const type = String(req.headers['content-type'] ?? '');
  if (!type.toLowerCase().startsWith('application/json')) return true;
  return req.headers.origin !== cfg.publicUrl;
}

class Unauthorized extends Error {}

function sessionUserOf(ctx: Ctx, call: Call): User {
  const u = auth.sessionUser(ctx, call.token);
  if (!u) throw new Unauthorized();
  return u;
}

async function sendReset(d: AppDeps, email: unknown): Promise<void> {
  if (!d.mailer) return;
  const reset = security.issueReset(d.ctx, email);
  if (!reset) return;
  await d.mailer({
    to: reset.email,
    subject: 'Passwort für Nova Imperium zurücksetzen',
    text: `Neues Passwort festlegen: ${d.cfg.publicUrl}/#reset=${reset.token}\n\nDer Link gilt einmal und für 30 Minuten. Wenn du das nicht angefordert hast, ignoriere diese E-Mail.`,
  });
}

/** „Passwort vergessen“: the link goes by mail in the background. */
function forgotReply(d: AppDeps, email: unknown): Reply {
  if (!d.mailer)
    throw new GameError(
      'Passwort-Wiederherstellung per E-Mail ist nicht eingerichtet.',
    );
  setImmediate(() => {
    void sendReset(d, email).catch((error: unknown) => {
      d.log?.('Password reset mail failed');
      noteServerError(
        d.ctx,
        { action: 'mail', error, version: d.news?.version },
        d.log,
      );
    });
  });
  return { json: { ok: true } };
}

function passwordRoutes(d: AppDeps, guard: Guard): Record<string, Handler> {
  const { ctx, cfg } = d;
  const minimum = cfg.passwordMinLength;
  const signedOut = (): Reply => ({
    json: { ok: true },
    cookie: sessionCookie(cfg, null),
  });
  return {
    'POST /api/password/forgot': ({ req, body }) => {
      guard(req);
      return forgotReply(d, body.email);
    },
    'POST /api/password/reset': ({ req, body }) => {
      guard(req);
      // With an authenticator app its code too (104, #401).
      security.resetPassword(
        ctx,
        body.token,
        body.password,
        minimum,
        body.code,
      );
      return signedOut();
    },
    'POST /api/password/change': (call) => {
      guard(call.req);
      const user = sessionUserOf(ctx, call);
      const { password, confirmation, current } = call.body;
      if (password !== confirmation)
        throw new GameError('Die neuen Passwörter stimmen nicht überein.');
      security.changePassword(ctx, user, current, password, minimum);
      return signedOut();
    },
    'POST /api/account/delete': (call) => {
      guard(call.req);
      deleteAccount(ctx, sessionUserOf(ctx, call), call.body.password);
      return signedOut();
    },
  };
}

/** Refuses a client address over the limit of attempts. */
const limitGuard =
  (limiter: RateLimiter, cfg: Config): Guard =>
  (req) => {
    if (limiter.limited(clientIp(req, cfg.trustProxy)))
      throw new GameError('Zu viele Versuche – bitte später nochmal.');
  };

/** Health check, invitations, registration, login and logout. */
function accountRoutes(
  d: AppDeps,
  guard: Guard,
  actions: ActionLimit,
): Record<string, Handler> {
  const { ctx, cfg } = d;
  const enter = (u: User, remember = true): Reply => ({
    json: { ok: true, state: stateFor(ctx, u) },
    cookie: sessionCookie(
      cfg,
      auth.startSession(ctx, cfg, u.id, remember),
      remember,
    ),
  });
  return {
    // Whether Web Push is on decides if the options show the push kinds (#192).
    'GET /api/account/policy': () => ({
      json: { passwordMinLength: cfg.passwordMinLength, webPush: cfg.webPush },
    }),
    'GET /healthz': () => {
      ctx.db.prepare('SELECT 1').get();
      return { json: { ok: true } };
    },
    'POST /api/invite/check': ({ req, body }) => {
      guard(req);
      const email = auth.openInvitation(ctx, body.token).email;
      return { json: { email, galaxies: ctx.admin.universe().galaxies } };
    },
    ...loginRoutes(d, guard, enter),
    ...passwordRoutes(d, guard),
    ...passkeyRoutes(d, guard, enter, actions),
    'POST /api/logout': (call) => logoutReply(ctx, cfg, call),
  };
}

/** The passkeys of the account: a read, counted against the limit of reads (#621). */
const passkeyList =
  (d: AppDeps, actions: ActionLimit): Handler =>
  (call) => {
    const user = sessionUserOf(d.ctx, call);
    actions.read(user, call.requestId);
    return { json: { keys: passkeys.passkeysOf(d.ctx, user) } };
  };

function passkeyRoutes(
  d: AppDeps,
  guard: Guard,
  enter: Enter,
  actions: ActionLimit,
): Record<string, Handler> {
  const { ctx, cfg } = d;
  return {
    'POST /api/passkeys/list': passkeyList(d, actions),
    'POST /api/passkeys/register/options': async (call) => {
      guard(call.req);
      const user = sessionUserOf(ctx, call);
      const options = passkeys.registerPasskeyOptions(
        ctx,
        cfg,
        user,
        call.token!,
        call.body.password,
      );
      return { json: await options };
    },
    'POST /api/passkeys/register': async (call) => {
      guard(call.req);
      const user = sessionUserOf(ctx, call);
      await passkeys.registerPasskey(ctx, cfg, user, call.token!, call.body);
      return { json: { ok: true } };
    },
    'POST /api/passkeys/remove': (call) => {
      const user = sessionUserOf(ctx, call);
      passkeys.removePasskey(ctx, user, call.body.id, call.body.password);
      return { json: { ok: true } };
    },
    'POST /api/passkeys/login/options': async ({ req }) => {
      guard(req);
      return { json: await passkeys.passkeyLoginOptions(ctx, cfg) };
    },
    'POST /api/passkeys/login': async ({ req, body, requestId }) => {
      guard(req);
      const user = await passkeys.verifyPasskeyLogin(ctx, cfg, body);
      return finishPasskeyLogin(
        ctx,
        user,
        requestId,
        body.remember === true,
        enter,
      );
    },
  };
}

function finishPasskeyLogin(
  ctx: Ctx,
  user: User,
  requestId: string,
  remember: boolean,
  enter: Enter,
): Reply {
  return audited(
    ctx,
    { category: 'account', action: 'loginPasskey', actor: user.id, requestId },
    () => enter(user, remember),
  );
}

function loginRoutes(
  d: AppDeps,
  guard: Guard,
  enter: Enter,
): Record<string, Handler> {
  const { ctx, cfg } = d;
  return {
    'POST /api/register': ({ req, body, requestId }) => {
      guard(req);
      const registration = body as unknown as auth.Registration;
      const user = ctx.tx(() => {
        const u = auth.register(ctx, registration, cfg.passwordMinLength);
        record(ctx, {
          category: 'account',
          action: 'register',
          actor: u.id,
          requestId,
        });
        return u;
      });
      return cfg.emailLoginCodes
        ? { json: { ok: true, loginRequired: true } }
        : enter(user);
    },
    'POST /api/login': ({ req, body, requestId }) => {
      guard(req);
      const actor = playerNamed(ctx, body.name)?.id;
      // An account with an authenticator app is asked for its code whatever
      // the setting says, and never for a mail code (102a, #401).
      const app = actor !== undefined && hasAuthenticator(ctx, actor);
      const second = app || cfg.emailLoginCodes;
      const action = second ? 'loginPassword' : 'login';
      const user = audited(
        ctx,
        { category: 'account', action, actor, requestId },
        () => auth.login(ctx, body.name, body.password),
      );
      const remember = body.remember !== false;
      if (app) return beginAppLogin(d, user, remember);
      return second
        ? beginLogin(d, user, requestId, remember)
        : enter(user, remember);
    },
    ...loginCodeRoutes(d, guard, enter),
  };
}

function logoutReply(ctx: Ctx, cfg: Config, { token, requestId }: Call): Reply {
  const u = auth.sessionUser(ctx, token);
  if (u)
    audited(
      ctx,
      { category: 'account', action: 'logout', actor: u.id, requestId },
      () => auth.endSession(ctx, token),
    );
  return { json: { ok: true }, cookie: sessionCookie(cfg, null) };
}

function pushRoutes(d: AppDeps, actions: ActionLimit): Record<string, Handler> {
  const user = (call: Call): User => {
    const u = sessionUserOf(d.ctx, call);
    actions.read(u, call.requestId);
    if (!d.cfg.webPush)
      throw new GameError(
        'Browser-Benachrichtigungen sind auf diesem Server deaktiviert. Die Serverkonfiguration benötigt NOVA_WEB_PUSH=1 und eine HTTPS-Adresse.',
      );
    return u;
  };
  return {
    'GET /api/push/key': (call) => {
      user(call);
      return { json: { publicKey: vapidKeys(d.ctx).publicKey } };
    },
    'POST /api/push/subscribe': (call) => {
      savePushSubscription(d.ctx, user(call).id, call.body);
      return { json: { ok: true } };
    },
    'POST /api/push/unsubscribe': (call) => {
      const user = sessionUserOf(d.ctx, call);
      actions.read(user, call.requestId);
      deletePushSubscription(d.ctx, user.id, call.body.endpoint);
      return { json: { ok: true } };
    },
  };
}

const DATABASE_BUSY =
  'Die Datenbank ist gerade beschäftigt. Bitte versuche es gleich noch einmal.';

/** The body of the answer to an action, with the state given. */
const answerBody = (answer: ReturnType<typeof answerOf>, state: unknown) => ({
  ok: true,
  msg: answer.msg,
  ...(answer.data ? { data: answer.data } : {}),
  state,
});

function actionReply(ctx: Ctx, u: User, call: Call, seal: Seal): Reply {
  const keepData = KEEPS_DATA.includes(String(call.body.type));
  let answer: ReturnType<typeof answerOf>;
  try {
    recordActivity(ctx, u, 'action');
    // The key of the action is written inside its transaction (#551): the
    // answer without its state, which a repeat builds anew.
    answer = answerOf(
      playerAction(ctx, u, call, (result) =>
        seal({
          json: answerBody(answerOf(result), undefined),
          keepData,
        }),
      ),
    );
    // The end of a vacation records the activity from this action on (#223).
    if (u.vacation !== null)
      recordActivity(ctx, ctx.players.get(u.id)!, 'action');
  } catch (error) {
    if (!isDatabaseBusy(error)) throw error;
    // The audited action did not commit. Only this response permits an automatic retry.
    return {
      status: 503,
      json: { error: DATABASE_BUSY, code: 'ACTION_DB_BUSY' },
    };
  }
  return { json: answerBody(answer, actionState(ctx, u, call)), keepData };
}

/** The state an action answers with, for the place the request shows. */
const actionState = (ctx: Ctx, u: User, call: Call) =>
  stateFor(
    ctx,
    ctx.players.get(u.id)!,
    call.body.planet,
    pmOpenOf(call.body),
    // The system of the open Sternenkarte (151a).
    call.body.galaxy,
  );

/**
 * The actions that ask for the password (#224): limited per address like
 * the deletion of the account.
 */
const PASSWORD_ACTIONS: ReadonlySet<string> = new Set(['abandon']);

/** POST /api/action: a game, guild or admin action. */
function actionRoute(
  ctx: Ctx,
  guard: Guard,
  actions: ActionLimit,
  keys: ActionKeys,
  watch: RequestWatch,
): Handler {
  return (call) => {
    // String() like runAction, so `["abandon"]` is limited too.
    if (PASSWORD_ACTIONS.has(String(call.body.type))) guard(call.req);
    const user = sessionUserOf(ctx, call);
    // A repeat of a kept key runs nothing and is not counted (#450, 6A).
    return keys.once(
      user.id,
      keyOf(call.req),
      (seal) => {
        // Per account; every action counts, refused ones too (#328); a
        // braked account is braked on top (#468), but never in an action of
        // the admin (review of #501).
        actions.check(user, call.requestId);
        // The account watch counts each action within the limit, refused
        // ones too (#540).
        watch.action(user, call.req, call.token);
        const type = String(call.body.type);
        if (!ADMIN_ACTIONS.has(type)) actions.brake(user, call.requestId, type);
        return actionReply(ctx, user, call, seal);
      },
      (reply) => freshState(reply, () => actionState(ctx, user, call)),
    );
  };
}

/** The state of the signed-in account, with the open parts of the views in the query. */
function stateRoute(ctx: Ctx, read: (call: Call) => User): Handler {
  return (call) => {
    const query = new URL(call.req.url ?? '/', 'http://localhost').searchParams;
    const user = read(call);
    return {
      json: stateFor(
        ctx,
        user,
        query.get('planet'),
        // The open conversation of the private messages (Q32).
        pmOpenOf({
          pm: query.get('pm') ?? undefined,
          pmAfter: query.get('pmAfter') ?? undefined,
        }),
        // The system of the open Sternenkarte (151a).
        query.get('galaxy'),
      ),
    };
  };
}

/** The game and the admin functions; all need a session. */
function gameRoutes(
  d: AppDeps,
  guard: Guard,
  actions: ActionLimit,
  keys: ActionKeys,
  watch: RequestWatch,
): Record<string, Handler> {
  const { ctx } = d;
  /** The signed-in account of a read, counted against the limit of reads (#621). */
  const read = (call: Call): User => {
    const user = sessionUserOf(ctx, call);
    actions.read(user, call.requestId);
    return user;
  };
  return {
    'GET /api/state': stateRoute(ctx, read),
    'GET /api/news': (call) => {
      read(call);
      return { json: d.news ?? { version: null, versions: [] } };
    },
    // An interaction and an action are manual actions in the account (#229).
    // The play time of #232 has its own route (http/playtime.ts).
    ...Object.fromEntries([
      route(activity.sample, read, (_call, _input, user) => {
        recordActivity(ctx, user, 'action');
        return { ok: true };
      }),
    ]),
    'POST /api/action': actionRoute(ctx, guard, actions, keys, watch),
    ...adminRoutes(
      d,
      (call) => sessionUserOf(ctx, call),
      (call, u) => invite(d, u, call.body.email, call.requestId),
      keys,
    ),
  };
}

function playerAction(
  ctx: Ctx,
  u: User,
  call: Call,
  beforeCommit: (result: ReturnType<typeof runAction>) => void = () => {},
): ReturnType<typeof runAction> {
  const name = String(call.body.type);
  const action = Object.hasOwn(ACTIONS, name) ? name : 'unknown';
  const category = ADMIN_ACTIONS.has(action) ? 'admin.write' : 'game';
  const entry: AuditEntry = {
    category,
    action,
    actor: u.id,
    requestId: call.requestId,
  };
  return audited(ctx, entry, () => {
    if (category === 'game') {
      const id = call.body.planet;
      const selected = typeof id === 'string' ? ctx.planets.get(id) : null;
      entry.detail = {
        planet: selected?.owner === u.id ? selected.id : mainPlanet(ctx, u)?.id,
      };
    }
    const before =
      action === 'settings' && u.admin ? ctx.admin.universe() : null;
    const msg = runAction(ctx, u.id, call.body, entry);
    if (before) entry.detail = { before, after: ctx.admin.universe() };
    beforeCommit(msg);
    return msg;
  });
}

/** Creates the invitation, then tries the mail. The link is always returned for copying. */
async function invite(
  d: AppDeps,
  u: User,
  email: unknown,
  requestId?: string,
): Promise<Reply> {
  requireAdmin(u);
  const entry = {
    category: 'admin.write',
    action: 'invite',
    actor: u.id,
    requestId,
    detail: {},
  } as const;
  const { invitation, link } = audited(d.ctx, entry, () => {
    const created = auth.createInvitation(d.ctx, d.cfg, u.id, email);
    Object.assign(entry.detail, { invitation: created.invitation.id });
    return created;
  });
  let mailed = false;
  let mailError: string | null = d.mailer
    ? null
    : 'Kein SMTP eingerichtet: bitte den Link selbst weitergeben.';
  if (d.mailer) {
    try {
      await d.mailer(
        invitationMail(invitation.email, link, invitation.expires, u.name),
      );
      mailed = true;
    } catch (e) {
      d.log?.('Invitation mail failed', e);
      mailError =
        'Die Mail konnte nicht gesendet werden: bitte den Link selbst weitergeben.';
    }
  }
  const msg = mailed ? `Einladung an ${invitation.email} gesendet.` : mailError;
  return {
    json: { ok: true, msg, link, mailed, state: stateFor(d.ctx, u) },
    // A mailed invitation is kept without its link, so a repeat after a restart
    // sends no second mail and makes no second invitation (#551, Q32 [V]); one
    // that was not mailed is the only place of its link and stays in memory.
    ...(mailed && { unkept: ['link'] }),
  };
}

/** How many pairs of build ids one server logs (a forged id of the right shape is a new pair). */
const STALE_PAIRS = 50;

/** The pairs of build ids whose first stale call is logged already, per app: they start again with the server. */
const staleLogged = new WeakMap<AppDeps, Set<string>>();

/**
 * Counted for the operator (#482 D1, Q39; owner, 2026-12-03, relay decision
 * (a)): the first call of an older build, per pair of the page's build id and
 * the served one, is a line of the log that `docker logs` shows, the next
 * calls of that pair are not (a tab of the old build asks every 4 s until it
 * has loaded the page again): the lines count the builds still open after a
 * deploy, not the polls. The pairs are kept in memory until the server
 * restarts; an id that has not the shape of one is `unknown`, and at most
 * STALE_PAIRS pairs are kept, so a client that forges ids of the right shape
 * can neither grow the set nor the log: the line after the last pair says so.
 */
function logStaleOnce(
  deps: AppDeps,
  request: IncomingMessage,
  path: string,
): void {
  if (!deps.log) return;
  let seen = staleLogged.get(deps);
  if (!seen) staleLogged.set(deps, (seen = new Set()));
  const pair = `${sentBuild(request)} ${deps.build}`;
  if (seen.has(pair) || seen.size > STALE_PAIRS) return;
  seen.add(pair);
  deps.log(
    seen.size > STALE_PAIRS
      ? `Stale build: more than ${STALE_PAIRS} pairs of builds seen, no more lines until the server restarts`
      : `Stale build: ${request.method} ${path.slice(0, 80)} (page ${sentBuild(request)}, served ${deps.build})`,
  );
}

/** The refusal of a request before its handler runs: from another site, or from a build gone stale (#560). */
function refusedBeforeHandler(
  d: AppDeps,
  req: IncomingMessage,
  route: string,
  path: string,
): { status: number; json: object } | null {
  if (route !== CSP_REPORT_ROUTE && crossSite(req, d.cfg))
    return { status: 403, json: { error: 'Anfrage abgelehnt.' } };
  if (path.startsWith('/api/') && staleBuild(d.build ?? null, req)) {
    logStaleOnce(d, req, path);
    return { status: 409, json: { error: STALE_TEXT, code: STALE_BUILD } };
  }
  return null;
}

async function handleApi(
  table: readonly [string, Handler][],
  d: AppDeps,
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  requestId: string,
): Promise<void> {
  const route = `${req.method} ${path}`;
  const handler = table.find(([registered]) => registered === route)?.[1];
  if (!handler) return json(res, 404, { error: 'Nicht gefunden.' });
  const no = refusedBeforeHandler(d, req, route, path);
  if (no) return json(res, no.status, no.json);
  const body = req.method === 'POST' ? await readJson(req) : {};
  const reply = await handler({
    requestId,
    req,
    res,
    body,
    token: cookies(req.headers.cookie).get(COOKIE),
  });
  if (reply.file)
    return send(res, 200, reply.file.type, reply.file.body, {
      'cache-control': 'no-store',
      'content-disposition': `attachment; filename="${reply.file.name}"`,
    });
  json(res, reply.status ?? 200, reply.json, reply.cookie);
}

/**
 * 413, and the connection is closed once the answer is out: the rest of the
 * body is not read, so no client holds the socket until the timeout (#621).
 */
function tooLarge(
  req: IncomingMessage,
  res: ServerResponse,
  e: BodyTooLarge,
): void {
  send(
    res,
    413,
    'application/json; charset=utf-8',
    JSON.stringify({ error: e.message }),
    {
      'cache-control': 'no-store',
      connection: 'close',
    },
  );
  res.once('finish', () => req.socket.destroy());
}

function fault(
  d: AppDeps,
  req: IncomingMessage,
  res: ServerResponse,
  e: unknown,
  { requestId, path }: { requestId: string; path: string },
): void {
  if (e instanceof BodyTooLarge) return tooLarge(req, res, e);
  if (e instanceof GameError) return json(res, 400, { error: e.message });
  if (e instanceof Unauthorized)
    return json(res, 401, { error: 'Bitte einloggen.' });
  if (isDatabaseBusy(e)) return json(res, 503, { error: DATABASE_BUSY });
  d.log?.(`Request failed [${requestId}]`, e);
  recordFault(d, req, e, { requestId, path });
  json(res, 500, { error: 'Serverfehler.' });
}

/** An unexpected error of a request goes into the error log (issue #126). */
function recordFault(
  d: AppDeps,
  req: IncomingMessage,
  error: unknown,
  { requestId, path }: { requestId: string; path: string },
): void {
  let user: User | null = null;
  try {
    user = auth.sessionUser(d.ctx, cookies(req.headers.cookie).get(COOKIE));
  } catch {
    // Without a working database the error is recorded without a player.
  }
  noteServerError(
    d.ctx,
    {
      action: `${req.method} ${path}`,
      error,
      requestId,
      player: user?.id ?? null,
      version: d.news?.version,
    },
    d.log,
  );
}

/** The handler of one request: the API table, else the static files. */
function requestHandler(
  d: AppDeps,
  table: readonly [string, Handler][],
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const path = (req.url ?? '/').split('?')[0]!;
    const requestId = randomUUID();
    try {
      if (path.startsWith('/api/') || path === '/healthz') {
        res.setHeader('x-request-id', requestId);
        return await handleApi(table, d, req, res, path, requestId);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD')
        return json(res, 405, { error: 'Nicht erlaubt.' });
      const file = cachedStatic(
        await loadStatic(d.publicDir, path),
        path,
        req.headers['if-none-match'],
      );
      send(res, file.status, file.type, file.body, file.headers);
    } catch (e) {
      fault(d, req, res, e, { requestId, path });
    }
  };
}

/**
 * The play time routes. A report counts against the same limit per account
 * as an action, one shared counter (#328, #232, owner, 2026-11-19); the
 * limit sits here, the play time code is unchanged.
 */
function countedPlaytime(
  d: AppDeps,
  actions: ActionLimit,
): Record<string, Handler> {
  const routes = playtimeRoutes(d, (call) => sessionUserOf(d.ctx, call));
  const report = routes['POST /api/playtime']!;
  routes['POST /api/playtime'] = (call) => {
    actions.check(sessionUserOf(d.ctx, call), call.requestId);
    return report(call);
  };
  return routes;
}

export function createApp(d: AppDeps): {
  handle: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
  sweep: () => void;
} {
  const limiter = new RateLimiter(
    d.cfg.rateLimitAttempts,
    d.cfg.rateLimitMinutes * 60000,
    d.ctx.wall,
  );
  const guard = limitGuard(limiter, d.cfg);
  const actions = actionLimit(d.ctx);
  // The keys are stored, so a restart keeps them (#551).
  const keys = actionKeys(d.ctx.wall, d.ctx.actionKeys, d.log);
  const errors = errorRoutes(d, (call) => sessionUserOf(d.ctx, call));
  const watch = requestWatch({
    context: d.ctx,
    trustProxy: d.cfg.trustProxy,
    salt: d.salt ?? randomBytes(32),
    logger: d.log,
  });
  const table = Object.entries({
    ...accountRoutes(d, guard, actions),
    ...authenticatorRoutes(d, guard, (call) => sessionUserOf(d.ctx, call)),
    ...gameRoutes(d, guard, actions, keys, watch),
    ...pushRoutes(d, actions),
    ...errors.routes,
    ...countedPlaytime(d, actions),
  });
  return {
    handle: requestHandler(d, table),
    sweep: () => {
      limiter.sweep();
      actions.sweep();
      keys.sweep();
      errors.sweep();
      security.purgeAccountTokens(d.ctx);
      passkeys.purgePasskeyChallenges(d.ctx);
      watch.sweep();
      // The mails that could not be sent at once (#541).
      sendQueued(d.ctx, d.mailer).catch((error: unknown) =>
        noteServerError(d.ctx, { action: 'mailQueue', error }, d.log),
      );
    },
  };
}
