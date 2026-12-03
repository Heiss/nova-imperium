import { afterEach, describe, expect, it, vi } from 'vitest';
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
  RESEND_NOTICE_AFTER_MS,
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

  /** A fetch that never answers: every try ends by its time. It remembers the key of each. */
  function silent(over: Partial<TransportDeps> = {}) {
    const resending = vi.fn();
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
    const { deps: wiring } = setup();
    // The real pause, so that fake timers measure the whole call.
    const deps = {
      ...wiring,
      fetch: fetch as unknown as typeof globalThis.fetch,
      wait: (pause: number) =>
        new Promise<void>((done) => setTimeout(done, pause)),
      resending,
      ...over,
    };
    return { request: createApi(deps), fetch, keys, signals, deps, resending };
  }

  it('sends it up to 3 times more, after 2, 5 and 10 s, the repetitions with 8 s each, and the same key', async () => {
    vi.useFakeTimers();
    const { request, fetch, keys, signals, deps, resending } = silent();
    expect(RESEND_AFTER_MS).toEqual([2000, 5000, 10000]);
    expect(RESEND_TIMEOUT_MS).toBe(8000);
    const outcome = request('/api/action', { type: 'build' }).catch(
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
    const error = await outcome;
    expect((error as ApiError).message).toBe(NO_ANSWER);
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

  it('answers with what a later try gets, and sends no more', async () => {
    vi.useFakeTimers();
    let tries = 0;
    const found = setup();
    const fetch = vi.fn(
      (_address: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          if (++tries === 3) return resolve(answer(200, { result: 'done' }));
          init!.signal!.addEventListener('abort', () =>
            reject(new DOMException('stopped', 'AbortError')),
          );
        }),
    );
    const request = createApi({
      ...found.deps,
      fetch: fetch as unknown as typeof globalThis.fetch,
      wait: (pause) => new Promise<void>((done) => setTimeout(done, pause)),
    });
    const outcome = request('/api/action', { type: 'build' });
    await vi.advanceTimersByTimeAsync(15000 + 2000 + 8000 + 5000);
    expect(await outcome).toEqual({ result: 'done' });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('does not send a poll again: a poll has no key and the next one comes anyway', async () => {
    vi.useFakeTimers();
    const { request, fetch } = silent();
    const outcome = request('/api/state').catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(8000 + 60000);
    expect(((await outcome) as ApiError).message).toBe(NO_ANSWER);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('does not send again what got an answer, a refusal, or a failure of the network', async () => {
    const refused = setup(answer(400, { error: 'refused' }));
    await expect(refused.api('/api/x', { value: 1 })).rejects.toThrow(
      'refused',
    );
    expect(refused.fetch).toHaveBeenCalledTimes(1);

    // An answer that is no JSON has a status: it is an answer, not a lost one.
    const garbled = setup(answer(502, 'bad gateway'));
    await expect(garbled.api('/api/x', { value: 1 })).rejects.toBeInstanceOf(
      ApiError,
    );
    expect(garbled.fetch).toHaveBeenCalledTimes(1);

    const down = new TypeError('network');
    const offline = setup(down);
    await expect(offline.api('/api/x', { value: 1 })).rejects.toBe(down);
    expect(offline.fetch).toHaveBeenCalledTimes(1);
    expect(offline.deps.wait).not.toHaveBeenCalled();
  });

  it('stops once the server is known to be unreachable, at the first loss and between tries', async () => {
    vi.useFakeTimers();
    let reachable = true;
    const { request, fetch, resending } = silent({
      reachable: () => reachable,
    });
    const outcome = request('/api/action', { type: 'build' }).catch(
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(15000 + 2000);
    expect(fetch).toHaveBeenCalledTimes(2);
    // The browser goes offline during the second try.
    reachable = false;
    await vi.advanceTimersByTimeAsync(15000 + 60000);
    expect(((await outcome) as ApiError).message).toBe(NO_ANSWER);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(resending).toHaveBeenCalledTimes(1);
  });

  it('keeps the button locked until the last try: the call is one promise', async () => {
    vi.useFakeTimers();
    const { request } = silent();
    let settled = false;
    void request('/api/action', { type: 'build' })
      .catch(() => undefined)
      .then(() => {
        settled = true;
      });
    await vi.advanceTimersByTimeAsync(56000 - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
  });

  it('shows one notice once a repetition has run 3 s, updates it for the next, and removes it when the call ends', async () => {
    vi.useFakeTimers();
    const resendEnded = vi.fn();
    const { request, resending } = silent({ resendEnded });
    expect(RESEND_NOTICE_AFTER_MS).toBe(3000);
    const outcome = request('/api/action', { type: 'build' }).catch(
      (error: unknown) => error,
    );
    // Repetition 1 starts at 17 s: its notice at 20 s, not before; none for the first try.
    await vi.advanceTimersByTimeAsync(20000 - 1);
    expect(resending).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(resending.mock.calls).toEqual([[1, 3]]);
    // Repetition 2 starts at 30 s: the notice is updated at 33 s, and stays in the pause before.
    await vi.advanceTimersByTimeAsync(33000 - 20000 - 1);
    expect(resending).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(resending.mock.calls).toEqual([
      [1, 3],
      [2, 3],
    ]);
    // Repetition 3 starts at 48 s: 51 s.
    await vi.advanceTimersByTimeAsync(51000 - 33000);
    expect(resending.mock.calls.at(-1)).toEqual([3, 3]);
    expect(resendEnded).not.toHaveBeenCalled();
    // The call ends at 56 s: the notice goes, then the caller has the error.
    await vi.advanceTimersByTimeAsync(5000);
    expect(((await outcome) as ApiError).message).toBe(NO_ANSWER);
    expect(resendEnded).toHaveBeenCalledTimes(1);
    expect(resending).toHaveBeenCalledTimes(3);
  });

  it('shows nothing when the repetition is answered within 3 s, and clears nothing', async () => {
    vi.useFakeTimers();
    let tries = 0;
    const found = setup();
    const resending = vi.fn();
    const resendEnded = vi.fn();
    const fetch = vi.fn(
      (_address: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          if (++tries === 2)
            return void setTimeout(
              () => resolve(answer(200, { result: 'done' })),
              RESEND_NOTICE_AFTER_MS - 1,
            );
          init!.signal!.addEventListener('abort', () =>
            reject(new DOMException('stopped', 'AbortError')),
          );
        }),
    );
    const request = createApi({
      ...found.deps,
      fetch: fetch as unknown as typeof globalThis.fetch,
      wait: (pause) => new Promise<void>((done) => setTimeout(done, pause)),
      resending,
      resendEnded,
    });
    const outcome = request('/api/action', { type: 'build' });
    await vi.advanceTimersByTimeAsync(15000 + 2000 + 3000);
    expect(await outcome).toEqual({ result: 'done' });
    expect(resending).not.toHaveBeenCalled();
    expect(resendEnded).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('removes the notice at once when a repetition is answered after it was shown', async () => {
    vi.useFakeTimers();
    let tries = 0;
    const found = setup();
    const events: string[] = [];
    const fetch = vi.fn(
      (_address: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          if (++tries === 2)
            return void setTimeout(
              () => resolve(answer(200, { result: 'done' })),
              6000,
            );
          init!.signal!.addEventListener('abort', () =>
            reject(new DOMException('stopped', 'AbortError')),
          );
        }),
    );
    const request = createApi({
      ...found.deps,
      fetch: fetch as unknown as typeof globalThis.fetch,
      wait: (pause) => new Promise<void>((done) => setTimeout(done, pause)),
      resending: () => void events.push('shown'),
      resendEnded: () => void events.push('gone'),
    });
    const outcome = request('/api/action', { type: 'build' });
    await vi.advanceTimersByTimeAsync(15000 + 2000 + 6000);
    expect(await outcome).toEqual({ result: 'done' });
    expect(events).toEqual(['shown', 'gone']);
  });

  it('shows no notice for a poll or a first try, and a call that showed none does not take one away', async () => {
    vi.useFakeTimers();
    const resendEnded = vi.fn();
    const { request, resending } = silent({ resendEnded });
    const outcome = request('/api/state').catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(8000 + 30000);
    expect(((await outcome) as ApiError).message).toBe(NO_ANSWER);
    expect(resending).not.toHaveBeenCalled();
    expect(resendEnded).not.toHaveBeenCalled();
    const found = setup(answer(200, { fine: true }));
    const done = vi.fn();
    const answered = createApi({ ...found.deps, resendEnded: done });
    await answered('/api/x', { value: 1 });
    expect(done).not.toHaveBeenCalled();
  });

  it('keeps the notice of a call that repeats when another call ends meanwhile', async () => {
    vi.useFakeTimers();
    const events: string[] = [];
    const { request, deps } = silent({
      resending: () => void events.push('shown'),
      resendEnded: () => void events.push('gone'),
    });
    const lost = request('/api/action', { type: 'build' }).catch(
      () => undefined,
    );
    await vi.advanceTimersByTimeAsync(15000 + 2000 + 3000);
    expect(events).toEqual(['shown']);
    // A poll with its own answer ends while the action repeats: nothing is taken away.
    const other = createApi({
      ...deps,
      fetch: (async () => answer(200, { fine: true })) as typeof fetch,
    });
    await other('/api/state');
    expect(events).toEqual(['shown']);
    await vi.advanceTimersByTimeAsync(60000);
    await lost;
    expect(events.at(-1)).toBe('gone');
  });
});
