import { afterEach, describe, expect, it, vi } from 'vitest';
import { KEYED_ROUTES } from '../../core/keyed-routes.ts';
import {
  ApiError,
  BUILD_HEADER,
  createApi,
  createQuiet,
  createRaw,
  requestIdOf,
  NO_ANSWER,
  STALE_BUILD,
  RETRY_AFTER_MS,
  RESEND_AFTER_MS,
  SENDING_NOTICE_AFTER_MS,
  RESEND_TIMEOUT_MS,
  type TransportDeps,
} from './transport.ts';

const answer = (
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers,
  });

function setup(...answers: (Response | Error)[]) {
  const queue = [...answers];
  let keys = 0;
  const fetch = vi.fn(async () => {
    const next = queue.shift()!;
    if (next instanceof Error) throw next;
    return next;
  });
  const deps = {
    fetch: fetch as unknown as typeof globalThis.fetch,
    report: vi.fn(),
    maintenance: vi.fn(),
    signedOut: vi.fn((error: unknown): never => {
      throw new Error(`signed out: ${String(error)}`);
    }),
    requestId: vi.fn(),
    wait: vi.fn(async () => undefined),
    // The keys of #450 in turn: k1, k2, …
    key: vi.fn(() => `k${++keys}`),
    build: 'b1',
    reload: vi.fn(),
  } satisfies TransportDeps;
  return { api: createApi(deps), fetch, deps };
}

describe('a call', () => {
  it('gets without a body and posts with one, with the cookie and the build (#560)', async () => {
    const { api, fetch } = setup(
      answer(200, { ok: 1 }),
      answer(200, { ok: 2 }),
    );
    expect(await api('/api/state')).toEqual({ ok: 1 });
    expect(await api('/api/x', { a: 1 })).toEqual({ ok: 2 });
    expect(fetch.mock.calls).toEqual([
      [
        '/api/state',
        {
          method: 'GET',
          headers: { 'x-nova-build': 'b1' },
          body: undefined,
          credentials: 'same-origin',
          signal: expect.any(AbortSignal),
        },
      ],
      [
        '/api/x',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'idempotency-key': 'k1',
            'x-nova-build': 'b1',
          },
          body: '{"a":1}',
          credentials: 'same-origin',
          signal: expect.any(AbortSignal),
        },
      ],
    ]);
  });

  it('hands the request id on and tells no id when there is none', async () => {
    const { api, deps } = setup(
      answer(200, {}, { 'x-request-id': 'r1' }),
      answer(200, {}),
    );
    await api('/a');
    await api('/b');
    expect(deps.requestId.mock.calls).toEqual([['r1']]);
  });

  it('throws the words of the server for a refusal and reports no 4xx', async () => {
    const { api, deps } = setup(answer(400, { error: 'Zu wenig Metall.' }));
    await expect(api('/api/act', {})).rejects.toThrow('Zu wenig Metall.');
    expect(deps.report).not.toHaveBeenCalled();
  });

  it('says „Fehler“ when the refusal has no words', async () => {
    const { api } = setup(answer(404, {}));
    await expect(api('/api/act', {})).rejects.toThrow(/^Fehler$/);
  });

  it('answers a body that is no JSON with „Keine Antwort vom Server.“', async () => {
    const { api } = setup(answer(502, 'bad gateway'));
    await expect(api('/api/state')).rejects.toThrow(
      'Keine Antwort vom Server.',
    );
  });

  it('reports a server error with its id and names the id in the error', async () => {
    const { api, deps } = setup(
      answer(500, { error: 'Interner Fehler.' }, { 'x-request-id': 'abc' }),
    );
    await expect(api('/api/act', {})).rejects.toThrow(
      'Interner Fehler. Vorgang: abc',
    );
    expect(deps.report).toHaveBeenCalledWith({
      kind: 'api',
      message: 'HTTP 500: /api/act',
      detail: '',
      requestId: 'abc',
    });
  });

  it('keeps the id of a failed call with its error while another call answers before its body is read', async () => {
    let release!: (body: unknown) => void;
    const failed = {
      status: 500,
      ok: false,
      headers: new Headers({ 'x-request-id': 'failed-id' }),
      json: () => new Promise((resolve) => (release = resolve)),
    } as unknown as Response;
    const { api, deps } = setup(
      failed,
      answer(200, { state: 1 }, { 'x-request-id': 'poll-id' }),
    );
    let last = '';
    deps.requestId.mockImplementation((id: string) => (last = id));
    const action = api('/api/action', { type: 'build' }).catch(
      (error: unknown) => error,
    );
    await vi.waitFor(() => expect(last).toBe('failed-id'));
    // The poll of the state answers while the body of the failure is read.
    expect(await api('/api/state')).toEqual({ state: 1 });
    expect(last).toBe('poll-id');
    release({ error: 'Interner Fehler.' });
    const error = await action;
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).message).toBe(
      'Interner Fehler. Vorgang: failed-id',
    );
    expect(requestIdOf(error)).toBe('failed-id');
  });

  it('gives a refusal its id without naming it in the text, and an error of no call none', async () => {
    const { api } = setup(
      answer(400, { error: 'Zu wenig Rohstoffe.' }, { 'x-request-id': 'r9' }),
      answer(409, { error: 'Schon da.' }),
    );
    const refused = await api('/api/action', {}).catch((e: unknown) => e);
    expect((refused as Error).message).toBe('Zu wenig Rohstoffe.');
    expect(requestIdOf(refused)).toBe('r9');
    expect(
      requestIdOf(await api('/api/action', {}).catch((e: unknown) => e)),
    ).toBeNull();
    expect(requestIdOf(new Error('x'))).toBeNull();
    expect(requestIdOf('x')).toBeNull();
  });

  it('reports a call without an answer and passes the failure on', async () => {
    const down = new TypeError('network');
    const { api, deps } = setup(down);
    await expect(api('/api/state?planet=p1')).rejects.toBe(down);
    expect(deps.report).toHaveBeenCalledWith({
      kind: 'api',
      message: 'No answer: /api/state',
      detail: '',
      requestId: null,
    });
  });
});

describe('the session is gone', () => {
  it('hands the 401 to signedOut, which stops the caller', async () => {
    const { api, deps } = setup(answer(401, { error: 'Bitte einloggen.' }));
    await expect(api('/api/state')).rejects.toThrow(
      'signed out: Bitte einloggen.',
    );
    expect(deps.signedOut).toHaveBeenCalledWith('Bitte einloggen.');
    expect(deps.report).not.toHaveBeenCalled();
  });

  it('does not retry and does not report a 401', async () => {
    const { api, fetch } = setup(answer(401, {}));
    await expect(api('/api/act', {})).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('maintenance', () => {
  it('shows the banner with the text of the server and stops', async () => {
    const { api, deps } = setup(
      answer(
        503,
        { error: 'Wir wechseln die Datenbank.' },
        {
          'nova-maintenance': '1',
        },
      ),
    );
    await expect(api('/api/state')).rejects.toThrow(
      'Wir wechseln die Datenbank.',
    );
    expect(deps.maintenance).toHaveBeenCalledWith(
      'Wir wechseln die Datenbank.',
    );
    expect(deps.report).not.toHaveBeenCalled();
  });

  it('shows the fallback text for a maintenance answer without words', async () => {
    const { api, deps } = setup(answer(503, {}, { 'nova-maintenance': '1' }));
    await expect(api('/api/state')).rejects.toThrow();
    expect(deps.maintenance.mock.calls[0]![0]).toMatch(/gewartet/);
  });

  it('takes a 503 without the header for a server error', async () => {
    const { api, deps } = setup(answer(503, { error: 'Down.' }));
    await expect(api('/api/state')).rejects.toThrow('Down.');
    expect(deps.maintenance).not.toHaveBeenCalled();
    expect(deps.report).toHaveBeenCalledTimes(1);
  });
});

describe('the retry of an action', () => {
  const busy = () => answer(503, { code: 'ACTION_DB_BUSY', error: 'Busy.' });
  /** The key header of each request. */
  const keysSent = (fetch: ReturnType<typeof setup>['fetch']) =>
    fetch.mock.calls.map(
      (c) =>
        (
          (c as unknown as [string, RequestInit])[1].headers as Record<
            string,
            string
          >
        )['idempotency-key'],
    );

  it('sends the busy action again with the same key (#450)', async () => {
    const { api, fetch, deps } = setup(busy(), answer(200, { done: true }));
    await api('/api/action', { type: 'x' });
    expect(keysSent(fetch)).toEqual(['k1', 'k1']);
    expect(deps.key).toHaveBeenCalledTimes(1);
  });

  it('gives every call with a body a key of its own, a get none (#450)', async () => {
    const { api, fetch } = setup(
      answer(200, {}),
      answer(200, {}),
      answer(200, {}),
      answer(200, {}),
    );
    await api('/api/action', { type: 'x' });
    await api('/api/action', { type: 'x' });
    await api('/api/state');
    await api('/api/admin/announce', {});
    expect(keysSent(fetch)).toEqual(['k1', 'k2', undefined, 'k3']);
  });

  it('sends a busy action once more after a pause and returns that answer', async () => {
    const { api, fetch, deps } = setup(busy(), answer(200, { done: true }));
    expect(await api('/api/act', { type: 'x' })).toEqual({ done: true });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(deps.wait).toHaveBeenCalledWith(RETRY_AFTER_MS);
    expect(deps.report).not.toHaveBeenCalled();
  });

  it('tries only once more, then reports the failure', async () => {
    const { api, fetch, deps } = setup(busy(), busy());
    await expect(api('/api/act', {})).rejects.toThrow('Busy.');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(deps.report).toHaveBeenCalledTimes(1);
  });

  it('does not retry when the caller asked not to', async () => {
    const { api, fetch } = setup(busy());
    await expect(api('/api/act', {}, false)).rejects.toThrow('Busy.');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('does not retry another 503 or another code', async () => {
    const { api, fetch } = setup(
      answer(503, { code: 'OTHER', error: 'Nein.' }),
    );
    await expect(api('/api/act', {})).rejects.toThrow('Nein.');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('retries after a 401 never, even in the middle of a retry', async () => {
    const { api, deps } = setup(busy(), answer(401, { error: 'Weg.' }));
    await expect(api('/api/act', {})).rejects.toThrow('signed out: Weg.');
    expect(deps.signedOut).toHaveBeenCalledTimes(1);
  });
});

describe('the build (#560)', () => {
  const stale = () =>
    answer(409, { error: 'Neue Version.', code: STALE_BUILD });

  it('loads the page again on the 409 of an older build, and fails the call', async () => {
    const { api, deps } = setup(stale());
    await expect(api('/api/state')).rejects.toMatchObject({
      message: 'Neue Version.',
      status: 409,
    });
    expect(deps.reload).toHaveBeenCalledTimes(1);
    // An older build is no error of the page: nothing in the error log.
    expect(deps.report).not.toHaveBeenCalled();
  });

  it('does not load again on another 409', async () => {
    const { api, deps } = setup(answer(409, { error: 'Schon vergeben.' }));
    await expect(api('/api/x', { a: 1 })).rejects.toThrow('Schon vergeben.');
    expect(deps.reload).not.toHaveBeenCalled();
  });

  it('sends the header and code it shares with the server', () => {
    expect(BUILD_HEADER).toBe('x-nova-build');
    expect(STALE_BUILD).toBe('STALE_BUILD');
  });
});

describe('the quiet call (#560)', () => {
  const network = (...answers: (Response | Error)[]) => {
    const { fetch, deps } = setup(...answers);
    return {
      fetch,
      deps,
      quiet: createQuiet(deps),
      lasting: createQuiet(deps, true),
    };
  };

  it('posts its body with the build, without a key, and answers the JSON', async () => {
    const { quiet, fetch } = network(answer(200, { ok: true }));
    expect(await quiet('/api/activity', { a: 1 })).toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledWith('/api/activity', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-nova-build': 'b1' },
      body: '{"a":1}',
      credentials: 'same-origin',
      keepalive: false,
    });
  });

  it('posts the empty object without a body, and outlives the page when asked', async () => {
    const { lasting, fetch } = network(answer(200, {}));
    await lasting('/api/playtime');
    expect(fetch).toHaveBeenCalledWith(
      '/api/playtime',
      expect.objectContaining({ body: '{}', keepalive: true }),
    );
  });

  it('reads the answer to its end, also one that is no JSON object', async () => {
    const { quiet } = network(
      answer(200, 'kaputt'),
      answer(200, [1]),
      answer(200, 'null'),
    );
    expect(await quiet('/api/a')).toEqual({});
    expect(await quiet('/api/a')).toEqual({});
    expect(await quiet('/api/a')).toEqual({});
  });

  it('fails a refusal with its status, and shows, reports and ends nothing', async () => {
    const { quiet, deps } = network(
      answer(401, { error: 'Bitte einloggen.' }),
      answer(500, ''),
    );
    await expect(quiet('/api/errors', {})).rejects.toMatchObject({
      message: 'Bitte einloggen.',
      status: 401,
    });
    await expect(quiet('/api/errors', {})).rejects.toMatchObject({
      message: 'Fehler',
      status: 500,
    });
    expect(deps.signedOut).not.toHaveBeenCalled();
    expect(deps.report).not.toHaveBeenCalled();
    expect(deps.maintenance).not.toHaveBeenCalled();
    expect(deps.reload).not.toHaveBeenCalled();
  });

  it('loads the page again on the 409 of an older build', async () => {
    const { quiet, deps } = network(
      answer(409, { error: 'Neue Version.', code: STALE_BUILD }),
    );
    await expect(quiet('/api/activity')).rejects.toThrow('Neue Version.');
    expect(deps.reload).toHaveBeenCalledTimes(1);
  });
});

describe('the raw call (#560)', () => {
  it('gets with the build and answers the response itself', async () => {
    const { fetch, deps } = setup(answer(200, { status: 'ok' }));
    const response = await createRaw(deps)('/healthz', { cache: 'no-store' });
    expect(await response.json()).toEqual({ status: 'ok' });
    expect(fetch).toHaveBeenCalledWith('/healthz', {
      method: 'GET',
      headers: { 'x-nova-build': 'b1' },
      body: undefined,
      credentials: 'same-origin',
      cache: 'no-store',
    });
  });

  it('posts a body as JSON, without a cache setting', async () => {
    const { fetch, deps } = setup(answer(200, {}));
    await createRaw(deps)('/api/admin/errors/download', { body: { a: 1 } });
    expect(fetch).toHaveBeenCalledWith('/api/admin/errors/download', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-nova-build': 'b1' },
      body: '{"a":1}',
      credentials: 'same-origin',
    });
    await expect(
      createRaw(setup(answer(200, {})).deps)('/x'),
    ).resolves.toBeDefined();
  });

  it('loads the page again on the 409 of an older build, and leaves the body readable', async () => {
    const { deps } = setup(
      answer(409, { error: 'Neue Version.', code: STALE_BUILD }),
      answer(409, { error: 'Anders.' }),
      answer(500, 'kaputt'),
    );
    const raw = createRaw(deps);
    const r = await raw('/api/admin/errors/download', { body: {} });
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ code: STALE_BUILD });
    expect(deps.reload).toHaveBeenCalledTimes(1);
    await raw('/api/x', { body: {} });
    await raw('/api/x', { body: {} });
    expect(deps.reload).toHaveBeenCalledTimes(1);
  });
});

describe('the time a call may take (#482, D2)', () => {
  afterEach(() => vi.useRealTimers());

  /** A fetch that answers when `answer` says so and fails when the call is stopped. */
  function slow(
    answer?: () => Promise<Response>,
    over: Partial<TransportDeps> = {},
  ) {
    const signals: AbortSignal[] = [];
    const fetch = vi.fn(
      (_address: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          const signal = init!.signal!;
          signals.push(signal);
          signal.addEventListener('abort', () =>
            reject(new DOMException('stopped', 'AbortError')),
          );
          if (answer) void answer().then(resolve, reject);
        }),
    );
    const { deps: wiring } = setup();
    const request = createApi({
      ...wiring,
      fetch: fetch as unknown as typeof globalThis.fetch,
      ...over,
    });
    return { request, fetch, signals, wiring };
  }

  /** The time of one try is the subject here: an action is not sent again (D3 has its own tests). */
  const OFFLINE: Partial<TransportDeps> = { reachable: () => false };

  it('stops a poll after 8 s and answers with the words of no answer', async () => {
    vi.useFakeTimers();
    const { request, signals, wiring } = slow();
    const outcome = request('/api/state').catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(8000 - 1);
    expect(signals[0]!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signals[0]!.aborted).toBe(true);
    const error = await outcome;
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).message).toBe(NO_ANSWER);
    expect(requestIdOf(error)).toBeNull();
    expect(wiring.report).toHaveBeenCalledWith({
      kind: 'api',
      message: 'No answer: /api/state',
      detail: '',
      requestId: null,
    });
  });

  it('gives an action 15 s', async () => {
    vi.useFakeTimers();
    const { request, signals } = slow(undefined, OFFLINE);
    const outcome = request('/api/action', { type: 'build' }).catch(
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(8000);
    expect(signals[0]!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(15000 - 8000 - 1);
    expect(signals[0]!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signals[0]!.aborted).toBe(true);
    expect(((await outcome) as ApiError).message).toBe(NO_ANSWER);
  });

  it('stops when the body of the answer does not come in time', async () => {
    vi.useFakeTimers();
    const { request } = slow(async () => {
      const response = answer(200, { fine: true });
      // The headers are there, the body never is.
      Object.defineProperty(response, 'json', {
        value: () => new Promise(() => undefined),
      });
      return response;
    });
    const outcome = request('/api/state').catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(8000);
    expect(((await outcome) as ApiError).message).toBe(NO_ANSWER);
  });

  it('leaves no timer behind after an answer in time, and does not stop it', async () => {
    vi.useFakeTimers();
    const { request, signals } = slow(async () => answer(200, { fine: true }));
    expect(await request('/api/state')).toEqual({ fine: true });
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(15000 * 2);
    expect(signals[0]!.aborted).toBe(false);
  });

  it('gives the busy action sent once more a time of its own', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const { request, signals } = slow(
      () =>
        ++calls === 1
          ? Promise.resolve(
              answer(503, { code: 'ACTION_DB_BUSY', error: 'busy' }),
            )
          : new Promise(() => undefined),
      OFFLINE,
    );
    const outcome = request('/api/action', { type: 'build' }).catch(
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(15000 - 1);
    expect(signals).toHaveLength(2);
    expect(signals[1]!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signals[1]!.aborted).toBe(true);
    expect(((await outcome) as ApiError).message).toBe(NO_ANSWER);
  });

  it('keeps the error of any other failure as it is', async () => {
    const down = new TypeError('network');
    const found = setup(down);
    await expect(found.api('/api/state')).rejects.toBe(down);
  });
});

describe('a lost action is sent again (#482, D3)', () => {
  afterEach(() => vi.useRealTimers());

  const ACTION = '/api/action';

  /** A fetch that never answers: every try ends by its time. It remembers the key of each. */
  function silent(over: Partial<TransportDeps> = {}) {
    const keys: (string | undefined)[] = [];
    const signals: AbortSignal[] = [];
    const fetch = vi.fn(
      (_address: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          keys.push(
            (init!.headers as Record<string, string>)['idempotency-key'],
          );
          signals.push(init!.signal!);
          init!.signal!.addEventListener('abort', () =>
            reject(new DOMException('stopped', 'AbortError')),
          );
        }),
    );
    return { fetch, keys, signals, ...wired(fetch, over) };
  }

  /** The transport over `fetch`, with the real pause and mocks for the notice. */
  function wired(
    fetch: ReturnType<typeof vi.fn>,
    over: Partial<TransportDeps> = {},
  ) {
    const { deps: wiring } = setup();
    const sending = vi.fn();
    const resending = vi.fn();
    const resendEnded = vi.fn();
    const wait = vi.fn(
      (pause: number) => new Promise<void>((done) => setTimeout(done, pause)),
    );
    const deps = {
      ...wiring,
      fetch: fetch as unknown as typeof globalThis.fetch,
      wait,
      sending,
      resending,
      resendEnded,
      ...over,
    };
    return {
      request: createApi(deps),
      deps,
      wait,
      sending,
      resending,
      resendEnded,
    };
  }

  /** A fetch that fails at once, as a connection that was reset. */
  const resetting = () => {
    const error = new TypeError('network');
    return {
      error,
      fetch: vi.fn(async () => {
        throw error;
      }),
    };
  };

  it('sends it up to 3 times more, after 2, 5 and 10 s, the repetitions with 8 s each, and the same key', async () => {
    vi.useFakeTimers();
    const { request, fetch, keys, signals, deps, resending } = silent();
    expect(RESEND_AFTER_MS).toEqual([2000, 5000, 10000]);
    expect(RESEND_TIMEOUT_MS).toBe(8000);
    const outcome = request(ACTION, { type: 'build' }).catch(
      (error: unknown) => error,
    );
    // Try 1 keeps the 15 s of an action: 0-15 s, then 2 s of pause, try 2 at 17 s.
    await vi.advanceTimersByTimeAsync(15000 - 1);
    expect(signals[0]!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signals[0]!.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(2000 - 1);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    // Try 2 has 8 s (until 25 s), 5 s of pause: try 3 at 30 s.
    await vi.advanceTimersByTimeAsync(8000 - 1);
    expect(signals[1]!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signals[1]!.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(5000 - 1);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(3);
    // Try 3 until 38 s, 10 s of pause: try 4 at 48 s.
    await vi.advanceTimersByTimeAsync(8000 + 10000 - 1);
    expect(signals[2]!.aborted).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(4);
    // Try 4 until 56 s: the end of the call, not a second later.
    await vi.advanceTimersByTimeAsync(8000 - 1);
    expect(signals[3]!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signals[3]!.aborted).toBe(true);
    expect(((await outcome) as ApiError).message).toBe(NO_ANSWER);
    // No fifth try, and one key for all four (#450): the server runs the action once.
    await vi.advanceTimersByTimeAsync(60000);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(new Set(keys)).toEqual(new Set(['k1']));
    expect(deps.key).toHaveBeenCalledTimes(1);
    expect(resending.mock.calls).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });

  it('shows one notice: „sending“ 3 s after the click, the number of the repetition from its start, gone at the end', async () => {
    vi.useFakeTimers();
    const { request, sending, resending, resendEnded } = silent();
    expect(SENDING_NOTICE_AFTER_MS).toBe(3000);
    const outcome = request(ACTION, { type: 'build' }).catch(
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(3000 - 1);
    expect(sending).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(sending).toHaveBeenCalledTimes(1);
    expect(resending).not.toHaveBeenCalled();
    // Repetition 1 starts at 17 s, 2 at 30 s, 3 at 48 s: the notice is updated then.
    await vi.advanceTimersByTimeAsync(17000 - 3000 - 1);
    expect(resending).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(resending.mock.calls).toEqual([[1, 3]]);
    await vi.advanceTimersByTimeAsync(30000 - 17000);
    expect(resending.mock.calls).toEqual([
      [1, 3],
      [2, 3],
    ]);
    await vi.advanceTimersByTimeAsync(48000 - 30000);
    expect(resending.mock.calls.at(-1)).toEqual([3, 3]);
    expect(resendEnded).not.toHaveBeenCalled();
    // The call ends at 56 s: the notice goes, then the caller has the error.
    await vi.advanceTimersByTimeAsync(8000);
    expect(((await outcome) as ApiError).message).toBe(NO_ANSWER);
    expect(resendEnded).toHaveBeenCalledTimes(1);
    expect(sending).toHaveBeenCalledTimes(1);
  });

  it('shows nothing for an answer within 3 s, and the notice goes with a later answer', async () => {
    vi.useFakeTimers();
    for (const [after, expected] of [
      [SENDING_NOTICE_AFTER_MS - 1, []],
      [SENDING_NOTICE_AFTER_MS + 1000, ['sending', 'gone']],
    ] as const) {
      const events: string[] = [];
      const fetch = vi.fn(
        () =>
          new Promise<Response>((resolve) =>
            setTimeout(() => resolve(answer(200, { result: 'done' })), after),
          ),
      );
      const { request } = wired(fetch, {
        sending: () => void events.push('sending'),
        resendEnded: () => void events.push('gone'),
      });
      const outcome = request(ACTION, { type: 'build' });
      await vi.advanceTimersByTimeAsync(after);
      expect(await outcome).toEqual({ result: 'done' });
      expect(events).toEqual(expected);
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it('answers with what a repetition gets, and sends no more', async () => {
    vi.useFakeTimers();
    let tries = 0;
    const events: string[] = [];
    const fetch = vi.fn(
      (_address: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          if (++tries === 3) return resolve(answer(200, { result: 'done' }));
          init!.signal!.addEventListener('abort', () =>
            reject(new DOMException('stopped', 'AbortError')),
          );
        }),
    );
    const { request } = wired(fetch, {
      sending: () => void events.push('sending'),
      resending: (attempt) => void events.push(`repetition ${attempt}`),
      resendEnded: () => void events.push('gone'),
    });
    const outcome = request(ACTION, { type: 'build' });
    await vi.advanceTimersByTimeAsync(15000 + 2000 + 8000 + 5000);
    expect(await outcome).toEqual({ result: 'done' });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(events).toEqual(['sending', 'repetition 1', 'repetition 2', 'gone']);
  });

  it('sends only a call to a route whose server runs it once per key', async () => {
    vi.useFakeTimers();
    for (const address of [
      '/api/state',
      '/api/login',
      '/api/register',
      '/api/password/change',
      '/api/login/resend',
      '/api/account/delete',
    ]) {
      const { request, fetch, sending, resending, resendEnded } = silent();
      const outcome = request(address, { value: 1 }).catch(
        (error: unknown) => error,
      );
      await vi.advanceTimersByTimeAsync(15000 + 60000);
      expect(((await outcome) as ApiError).message).toBe(NO_ANSWER);
      expect(fetch, address).toHaveBeenCalledTimes(1);
      expect([sending, resending, resendEnded]).toSatisfy((mocks: unknown[]) =>
        mocks.every(
          (mock) =>
            (mock as { mock: { calls: unknown[] } }).mock.calls.length === 0,
        ),
      );
    }
    for (const address of [
      ...KEYED_ROUTES,
      '/api/action?x=1',
      '/api/admin/invite#top',
    ]) {
      const { request, fetch } = silent();
      void request(address, { value: 1 }).catch(() => undefined);
      await vi.advanceTimersByTimeAsync(15000 + 2000 + 1);
      expect(fetch, address).toHaveBeenCalledTimes(2);
    }
  });

  it('does not send a poll again', async () => {
    vi.useFakeTimers();
    const { request, fetch, sending } = silent();
    const outcome = request('/api/state').catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(8000 + 60000);
    expect(((await outcome) as ApiError).message).toBe(NO_ANSWER);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sending).not.toHaveBeenCalled();
  });

  it('does not send again what got an answer or a refusal', async () => {
    for (const reply of [
      answer(400, { error: 'refused' }),
      answer(502, 'bad gateway'),
    ]) {
      const found = setup(reply);
      await expect(found.api(ACTION, { value: 1 })).rejects.toBeInstanceOf(
        ApiError,
      );
      expect(found.fetch).toHaveBeenCalledTimes(1);
      expect(found.deps.wait).not.toHaveBeenCalled();
    }
  });

  it('sends a reset connection while online again like a lost answer, and ends with its error', async () => {
    vi.useFakeTimers();
    const { error, fetch } = resetting();
    const { request, wait } = wired(fetch);
    const outcome = request(ACTION, { type: 'build' }).catch(
      (failure: unknown) => failure,
    );
    await vi.advanceTimersByTimeAsync(2000 + 5000 + 10000 + 60000);
    expect(await outcome).toBe(error);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(wait.mock.calls).toEqual([[2000], [5000], [10000]]);
    expect(
      fetch.mock.calls.map(
        (call) =>
          (
            (call as unknown[])[1] as RequestInit & {
              headers: Record<string, string>;
            }
          ).headers['idempotency-key'],
      ),
    ).toEqual(['k1', 'k1', 'k1', 'k1']);
  });

  it('does not send a reset connection again while the device is offline, and ends at once', async () => {
    const { error, fetch } = resetting();
    const { request, wait } = wired(fetch, { reachable: () => false });
    await expect(request(ACTION, { type: 'build' })).rejects.toBe(error);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
  });

  it('stops when the device goes offline between two tries', async () => {
    vi.useFakeTimers();
    let online = true;
    const { error, fetch } = resetting();
    const { request, resending } = wired(fetch, { reachable: () => online });
    const outcome = request(ACTION, { type: 'build' }).catch(
      (failure: unknown) => failure,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(1);
    // The first pause (2 s) is on: the device goes offline during it.
    online = false;
    await vi.advanceTimersByTimeAsync(60000);
    expect(await outcome).toBe(error);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(resending).not.toHaveBeenCalled();
  });

  it('stops a lost call when the device goes offline during a repetition', async () => {
    vi.useFakeTimers();
    let online = true;
    const { request, fetch, resending } = silent({
      reachable: () => online,
    });
    const outcome = request(ACTION, { type: 'build' }).catch(
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(15000 + 2000);
    expect(fetch).toHaveBeenCalledTimes(2);
    online = false;
    await vi.advanceTimersByTimeAsync(15000 + 60000);
    expect(((await outcome) as ApiError).message).toBe(NO_ANSWER);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(resending).toHaveBeenCalledTimes(1);
  });

  it('gives the busy one more try of a call the time of the try it belongs to: 15 s in the first, 8 s in a repetition', async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    let calls = 0;
    const busy = () => answer(503, { code: 'ACTION_DB_BUSY', error: 'busy' });
    const fetch = vi.fn(
      (_address: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          signals.push(init!.signal!);
          init!.signal!.addEventListener('abort', () =>
            reject(new DOMException('stopped', 'AbortError')),
          );
          // Calls 1 and 3 are busy at once, 2 and 4 never answer.
          if (++calls % 2 === 1) resolve(busy());
        }),
    );
    const { request } = wired(fetch);
    const outcome = request(ACTION, { type: 'build' }).catch(
      (error: unknown) => error,
    );
    // The first try: busy at 0 s, the other try after 0.3 s runs 15 s: stopped at 15.3 s.
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS + 15000 - 1);
    expect(signals).toHaveLength(2);
    expect(signals[1]!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signals[1]!.aborted).toBe(true);
    // The repetition starts 2 s later and is busy at once too: its other try has 8 s.
    await vi.advanceTimersByTimeAsync(2000 + RETRY_AFTER_MS + 8000 - 1);
    expect(signals).toHaveLength(4);
    expect(signals[3]!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signals[3]!.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(60000);
    await outcome;
  });

  it('keeps the button locked until the last try: the call is one promise', async () => {
    vi.useFakeTimers();
    const { request } = silent();
    let settled = false;
    void request(ACTION, { type: 'build' })
      .catch(() => undefined)
      .then(() => {
        settled = true;
      });
    await vi.advanceTimersByTimeAsync(56000 - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
  });

  it('keeps the notice of a call that repeats when another call ends meanwhile', async () => {
    vi.useFakeTimers();
    const events: string[] = [];
    const { request, deps } = silent({
      sending: () => void events.push('shown'),
      resending: () => void events.push('shown'),
      resendEnded: () => void events.push('gone'),
    });
    const lost = request(ACTION, { type: 'build' }).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(15000 + 2000 + 100);
    expect(events).toEqual(['shown', 'shown']);
    // A poll with its own answer ends while the action repeats: nothing is taken away.
    const other = createApi({
      ...deps,
      fetch: (async () => answer(200, { fine: true })) as typeof fetch,
    });
    await other('/api/state');
    expect(events).toEqual(['shown', 'shown']);
    await vi.advanceTimersByTimeAsync(60000);
    await lost;
    expect(events.at(-1)).toBe('gone');
  });
});

describe('what the retry and the reload leave alone (#772)', () => {
  afterEach(() => vi.useRealTimers());

  it('reloads only for the code of an older build on a 409', async () => {
    const harness = setup(
      answer(400, { code: STALE_BUILD, error: 'x' }),
      answer(500, { code: STALE_BUILD, error: 'x' }),
    );
    await expect(harness.api('/api/a', { count: 1 })).rejects.toBeInstanceOf(
      ApiError,
    );
    await expect(harness.api('/api/a', { count: 1 })).rejects.toBeInstanceOf(
      ApiError,
    );
    expect(harness.deps.reload).not.toHaveBeenCalled();
  });

  it('sends a busy action again only after a 503', async () => {
    const harness = setup(
      answer(500, { code: 'ACTION_DB_BUSY', error: 'busy' }),
    );
    await expect(
      harness.api('/api/action', { type: 'build' }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(harness.fetch).toHaveBeenCalledTimes(1);
    expect(harness.deps.wait).not.toHaveBeenCalled();
  });

  it('sends a lost call to a route that is not keyed once, and says nothing', async () => {
    const harness = setup(new TypeError('network'));
    await expect(
      harness.api('/api/login', { name: 'anna' }),
    ).rejects.toBeInstanceOf(TypeError);
    expect(harness.fetch).toHaveBeenCalledTimes(1);
    expect(harness.deps.wait).not.toHaveBeenCalled();
  });

  it('sends a lost action again without a notice to show when the caller gave none', async () => {
    const harness = setup(new TypeError('network'), answer(200, { ok: true }));
    expect(await harness.api('/api/action', { type: 'build' })).toEqual({
      ok: true,
    });
    expect(harness.fetch).toHaveBeenCalledTimes(2);
  });

  it('stops reading an answer whose time ran out before it came', async () => {
    vi.useFakeTimers();
    let arrive: (response: Response) => void = () => undefined;
    const fetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          arrive = resolve;
        }),
    );
    const { deps } = setup();
    const call = createApi({
      ...deps,
      fetch: fetch as unknown as typeof globalThis.fetch,
    });
    const outcome = call('/api/state').catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(8000);
    arrive(answer(200, { ok: true }));
    const error = await outcome;
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).message).toBe(NO_ANSWER);
  });

  it('listens once for the stop of the call while it reads the answer', async () => {
    const listened: unknown[][] = [];
    const fetch = vi.fn(async (_address: string, init?: RequestInit) => {
      const signal = init!.signal!;
      const original = signal.addEventListener.bind(signal);
      signal.addEventListener = ((...args: unknown[]) => {
        listened.push(args);
        return (original as (...rest: unknown[]) => void)(...args);
      }) as typeof signal.addEventListener;
      return answer(200, { ok: true });
    });
    const { deps } = setup();
    const call = createApi({
      ...deps,
      fetch: fetch as unknown as typeof globalThis.fetch,
    });
    await call('/api/state');
    expect(listened).toEqual([['abort', expect.any(Function), { once: true }]]);
  });

  it('takes a JSON value that is no object for an empty answer', async () => {
    const { deps } = setup(answer(200, '"abc"'), answer(200, '5'));
    const quiet = createQuiet(deps);
    expect(await quiet('/api/a')).toEqual({});
    expect(await quiet('/api/a')).toEqual({});
  });
});
