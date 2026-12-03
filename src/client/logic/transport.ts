// The transport of the client (#118, package 8; formerly in main.ts): every
// call to the server goes through `api()`. A 401 ends the session, a
// maintenance answer shows the banner, and a busy database is tried once
// more for an action. Every call with a body carries a key of its own in the
// header `Idempotency-Key`, the same on its resend, so the server runs a
// repeated request once (#450); the routes the server does not wrap (sign-in,
// passkeys, password, push, reports, deleting the account) ignore it. The browser, the banner and the error log are handed
// in, so the rules are tested without a page. Every call carries the id of
// the build in the header `x-nova-build`; the server answers a call of an
// older build with 409, and the page loads again (#560). This module is the
// only one that reaches the network (eslint.config.js).
import { isKeyedRoute } from '../../core/keyed-routes.ts';
import { apiFailure, type ClientError, failedCall } from './error-report.ts';
import { maintenanceNotice } from './maintenance.ts';

/** The error of a 401: the caller stops, the login is on the page. */
export class AuthError extends Error {}

/**
 * The refusal or failure of one call, with the id the server gave that call:
 * „Problem melden“ of its error message names it, whatever other call
 * answered meanwhile.
 */
export class ApiError extends Error {
  readonly requestId: string | null;
  /** The HTTP status of the refusal, null when it is none of an answer. */
  readonly status: number | null;
  constructor(
    message: string,
    requestId: string | null,
    status: number | null = null,
  ) {
    super(message);
    this.requestId = requestId;
    this.status = status;
  }
}

/** The id of the call an error comes from, or null when it is none of a call. */
export const requestIdOf = (error: unknown): string | null =>
  error instanceof ApiError ? error.requestId : null;

/** The pause before a busy action is sent once more, in milliseconds. */
export const RETRY_AFTER_MS = 300;

/**
 * How long a call may take until its answer is read, by its kind (#482, D2;
 * owner, 2026-11-28): a poll (a call without a body) 8 s, an action (a call
 * with a body) 15 s. The time runs for each try, the one more try of a busy
 * action has its own. The browser stops waiting; the server finishes what it
 * began, which the key of #450 answers on a repeat.
 */
const POLL_TIMEOUT_MS = 8000;
const ACTION_TIMEOUT_MS = 15000;

/**
 * A lost answer of an action is sent once more with the same key (#482, D3;
 * owner, 2026-11-28): up to three times, after 2, 5 and 10 s, each repetition
 * under a time of 8 s of its own (the first try keeps its 15 s): the call
 * ends 56 s after it began at the latest. The server runs the action once whatever arrives (#450). Only
 * a call that got no answer at all is sent again (a stop by the time); an
 * answer of any kind, a refusal and a failure of the network are not, and a
 * page that knows it is offline sends nothing (`reachable`): clicks are not
 * kept for later (O27, okf/architecture/realtime.md).
 */
export const RESEND_AFTER_MS: readonly number[] = [2000, 5000, 10000];

/** The time of each repeated try: 8 s, as the owner's comment of 2026-11-28 says (the first try keeps the 15 s of an action). */
export const RESEND_TIMEOUT_MS = 8000;

/** The first try that has had no answer for this long shows the notice „Wird gesendet …“ (#482, D3; owner, 2026-12-03). */
export const SENDING_NOTICE_AFTER_MS = 3000;

/** What a call that gets no answer in time says (the words of an answer that is no JSON). */
export const NO_ANSWER = 'Keine Antwort vom Server.';

export interface TransportDeps {
  fetch: typeof fetch;
  /** Reports a failed call to the error log. */
  report: (error: ClientError) => void;
  /** The server is in maintenance: shows the banner. */
  maintenance: (text: string) => void;
  /** The session is gone: shows the login, then throws to stop the caller. */
  signedOut: (error: unknown) => never;
  /** The id the server gave this request, for „Problem melden“. */
  requestId: (id: string) => void;
  wait: (ms: number) => Promise<void>;
  /** A new key for one call with a body (#450): `crypto.randomUUID()`. */
  key: () => string;
  /** Whether the server may be reached: false while the browser is offline, so a lost action is not sent again. Default: always. */
  reachable?: () => boolean;
  /** The first try of an action has had no answer for 3 s: the one notice of the call shows that it is being sent. */
  sending?: () => void;
  /** A repetition of a lost action starts: its number and how many there are at most. The same notice shows it. */
  resending?: (attempt: number, of: number) => void;
  /** The call that showed the notice has ended, with an answer or without: the notice goes. */
  resendEnded?: () => void;
  /** The id of this build (#560), sent with every call. */
  build: string;
  /** The server serves another build: loads the page again. */
  reload: () => void;
}

/** The header of the build id and the code of its 409 (src/server/http/build.ts). */
export const BUILD_HEADER = 'x-nova-build';
export const STALE_BUILD = 'STALE_BUILD';

/** Whether an answer is the 409 of an older build. */
const isStale = (response: Response, body: Body): boolean =>
  response.status === 409 && body.code === STALE_BUILD;

type Body = Record<string, unknown>;

/** Whether the answer is the busy database of an action that may be sent once more. */
const isRetryableAction = (
  response: Response,
  body: Body,
  retry: boolean,
): boolean =>
  retry && response.status === 503 && body.code === 'ACTION_DB_BUSY';

/** Rejects with the words of no answer when the call is stopped. */
const stopped = (signal: AbortSignal): Promise<never> =>
  new Promise((_resolve, reject) => {
    const fail = () => reject(new ApiError(NO_ANSWER, null));
    if (signal.aborted) fail();
    else signal.addEventListener('abort', fail, { once: true });
  });

/**
 * Whether a call got no answer at all: stopped by its time, or the fetch
 * itself failed (a TypeError: a connection reset, #482 Q37) while the browser
 * is online. A refusal, an answer of any kind and a failure of the build check
 * are answers.
 */
const isLostAnswer = (error: unknown): boolean =>
  error instanceof TypeError ||
  (error instanceof ApiError &&
    error.status === null &&
    error.message === NO_ANSWER);

/** The pause before the next try of a lost call to a keyed route, or null when it is not sent again. */
function resendPause(
  deps: TransportDeps,
  keyed: boolean,
  error: unknown,
  tried: number,
): number | null {
  if (!keyed || !isLostAnswer(error)) return null;
  // Offline: nothing is sent, the call ends at once (O27, realtime.md).
  if (deps.reachable?.() === false) return null;
  return RESEND_AFTER_MS[tried] ?? null;
}

/** The error of a refusal: the server's words, a server error with its id in the text. */
function apiError(response: Response, error: unknown): ApiError {
  const id = response.headers.get('x-request-id');
  const shown = response.status >= 500 && id ? ` Vorgang: ${id}` : '';
  return new ApiError(String(error ?? 'Fehler') + shown, id, response.status);
}

/** One request: a GET, or a POST with its body and its key (#450). */
async function request(
  deps: TransportDeps,
  url: string,
  body: unknown,
  key: string | undefined,
  signal: AbortSignal,
): Promise<Response> {
  try {
    return await deps.fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: key
        ? {
            'content-type': 'application/json',
            'idempotency-key': key,
            [BUILD_HEADER]: deps.build,
          }
        : { [BUILD_HEADER]: deps.build },
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
      signal,
    });
  } catch (error) {
    deps.report(apiFailure(url, null));
    // Our own stop is no answer in time, in words; any other failure stays as it is.
    if (signal.aborted) throw new ApiError(NO_ANSWER, null);
    throw error;
  }
}

/** One try of a call under its time: the answer and the reading of its body. */
async function attempt(
  deps: TransportDeps,
  address: string,
  body: unknown,
  retryBusy: boolean,
  callKey: string | undefined,
  limit: number = body ? ACTION_TIMEOUT_MS : POLL_TIMEOUT_MS,
): Promise<Body> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), limit);
  try {
    return await answered(
      deps,
      [address, body, limit],
      retryBusy,
      callKey,
      stop.signal,
    );
  } finally {
    clearTimeout(timer);
  }
}

async function answered(
  deps: TransportDeps,
  [address, body, limit]: [string, unknown, number],
  retryBusy: boolean,
  callKey: string | undefined,
  signal: AbortSignal,
): Promise<Body> {
  const r = await request(deps, address, body, callKey, signal);
  const id = r.headers.get('x-request-id');
  if (id) deps.requestId(id);
  // The body is read under the same stop, also when the reading does not end by itself.
  const j = (await Promise.race([
    r.json().catch(() => ({ error: NO_ANSWER })),
    stopped(signal),
  ])) as Body;
  const notice = maintenanceNotice(
    r.status,
    r.headers.get('nova-maintenance'),
    j,
  );
  if (notice) {
    deps.maintenance(notice);
    throw new Error(notice);
  }
  if (r.status === 401) deps.signedOut(j.error);
  if (isStale(r, j)) deps.reload();
  if (isRetryableAction(r, j, retryBusy)) {
    await deps.wait(RETRY_AFTER_MS);
    // The same key: the server runs the action once whatever arrives. The
    // time is that of the try it belongs to: 15 s in the first, 8 s in a repetition.
    return attempt(deps, address, body, false, callKey, limit);
  }
  if (!r.ok) {
    if (failedCall(r.status))
      deps.report(apiFailure(address, r.status, r.headers.get('x-request-id')));
    throw apiError(r, j.error);
  }
  return j;
}

/** The call `api(url, body?)`: a GET, or a POST with a body; the answer is the JSON. */
export function createApi(
  deps: TransportDeps,
): (url: string, body?: unknown, retryBusy?: boolean) => Promise<Body> {
  return async (url, body, retryBusy = true) => {
    // One key per call with a body, made before the first try and kept for every resend.
    const callKey = body ? deps.key() : undefined;
    // Whether this call showed the notice: only it takes it away (a poll that ends meanwhile must not).
    const noticed = { shown: false };
    const keyed = callKey !== undefined && isKeyedRoute(url);
    const sending = keyed ? noticeAfterClick(deps, noticed) : undefined;
    try {
      return await tries(deps, noticed, [url, body], retryBusy, [
        callKey,
        keyed,
      ]);
    } finally {
      clearTimeout(sending);
      if (noticed.shown) deps.resendEnded?.();
    }
  };
}

/** The first try and, for a lost call to a keyed route, its repetitions with their pauses. */
async function tries(
  deps: TransportDeps,
  noticed: { shown: boolean },
  call: [string, unknown],
  retryBusy: boolean,
  [callKey, keyed]: [string | undefined, boolean],
): Promise<Body> {
  for (let tried = 0; ; tried++) {
    try {
      return await tryOnce(deps, noticed, call, retryBusy, callKey, tried);
    } catch (error) {
      const pause = resendPause(deps, keyed, error, tried);
      if (pause === null) throw error;
      await deps.wait(pause);
      // Gone offline during the pause: no further try.
      if (deps.reachable?.() === false) throw error;
    }
  }
}

/** The notice „Wird gesendet …“ once the first try has had no answer for 3 s (#482, D3; owner, 2026-12-03). */
function noticeAfterClick(
  deps: TransportDeps,
  noticed: { shown: boolean },
): ReturnType<typeof setTimeout> {
  return setTimeout(() => {
    noticed.shown = true;
    deps.sending?.();
  }, SENDING_NOTICE_AFTER_MS);
}

/**
 * The try after `tried` tries: the first has the time of its kind, a
 * repetition 8 s and, from its start, the notice of its number (the one notice
 * of the call, updated).
 */
function tryOnce(
  deps: TransportDeps,
  noticed: { shown: boolean },
  [address, body]: [string, unknown],
  retryBusy: boolean,
  callKey: string | undefined,
  tried: number,
): Promise<Body> {
  if (tried === 0) return attempt(deps, address, body, retryBusy, callKey);
  noticed.shown = true;
  deps.resending?.(tried, RESEND_AFTER_MS.length);
  return attempt(deps, address, body, retryBusy, callKey, RESEND_TIMEOUT_MS);
}

/** The answer's JSON, or the empty object when it has none. */
const jsonOf = async (response: Response): Promise<Body> => {
  const body: unknown = await response.json().catch(() => ({}));
  return typeof body === 'object' && body !== null && !Array.isArray(body)
    ? Object.fromEntries(Object.entries(body))
    : {};
};

/**
 * The quiet call: a POST that tells the server something on the side (the
 * activity sample, the play time, the error log). It shows nothing, reports
 * nothing and ends no session, so a failing report cannot loop; only the 409
 * of an older build loads the page again. `keepalive` lets it outlive the
 * page (instead of `sendBeacon`, which sends no header).
 */
export function createQuiet(
  deps: Pick<TransportDeps, 'fetch' | 'build' | 'reload'>,
  keepalive = false,
): (url: string, body?: unknown) => Promise<Body> {
  return async (url, body = {}) => {
    const r = await deps.fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [BUILD_HEADER]: deps.build,
      },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      keepalive,
    });
    const j = await jsonOf(r);
    if (isStale(r, j)) deps.reload();
    if (!r.ok) throw new ApiError(String(j.error ?? 'Fehler'), null, r.status);
    return j;
  };
}

/**
 * The raw call: the answer itself, for a download or the health check. It
 * carries the build id; the 409 of an older build loads the page again.
 */
export function createRaw(
  deps: Pick<TransportDeps, 'fetch' | 'build' | 'reload'>,
): (
  url: string,
  init?: { body?: unknown; cache?: RequestCache },
) => Promise<Response> {
  return async (url, init = {}) => {
    const post = init.body !== undefined;
    const r = await deps.fetch(url, {
      method: post ? 'POST' : 'GET',
      headers: post
        ? { 'content-type': 'application/json', [BUILD_HEADER]: deps.build }
        : { [BUILD_HEADER]: deps.build },
      body: post ? JSON.stringify(init.body) : undefined,
      credentials: 'same-origin',
      ...(init.cache ? { cache: init.cache } : {}),
    });
    if (r.status === 409 && isStale(r, await jsonOf(r.clone()))) deps.reload();
    return r;
  };
}
