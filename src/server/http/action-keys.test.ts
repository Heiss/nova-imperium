// A repeated action runs once (#450): the key of a request, the outcome kept
// per player for its time, and what is not kept.
import { describe, expect, it, vi } from 'vitest';
import { GameError } from '../game/context.ts';
import {
  actionKeys,
  freshState,
  KEPT_MS,
  KEYS_PER_PLAYER,
  keyOf,
  MAX_OUTCOME,
  STORED_MS,
} from './action-keys.ts';
import { ACTIONS_PER_MINUTE, LimitRefusal } from './action-limit.ts';
import type { Reply } from './app.ts';

const req = (key?: string | string[], url = '/api/action') => ({
  headers: key === undefined ? {} : { 'idempotency-key': key },
  url,
});

function setup() {
  let t = 1_000_000;
  const keys = actionKeys(() => t);
  return {
    keys,
    later: (ms: number) => {
      t += ms;
    },
  };
}

/** A thin answer, as an action gives it: `ok` and its message (the table keeps only such, #551). */
const ok = (n: number): Reply => ({ json: { ok: true, msg: `m${n}` } });

describe('the key of a request (#450)', () => {
  it('is the header Idempotency-Key, 1 to 64 letters, digits or dashes', () => {
    const uuid = '0b9c2f44-6f1e-4c55-9d0a-2a8f3c1e7b11';
    expect(keyOf(req(uuid))).toBe(`/api/action ${uuid}`);
    expect(keyOf(req('a'))).toBe('/api/action a');
    expect(keyOf(req('x'.repeat(64)))).toBe(`/api/action ${'x'.repeat(64)}`);
    for (const bad of ['', 'x'.repeat(65), 'a b', 'ä', 'a;b', 'a_b'])
      expect(keyOf(req(bad)), bad).toBeNull();
    expect(keyOf(req())).toBeNull();
    expect(keyOf(req(['a', 'b']))).toBeNull();
  });

  it('counts per route, without the query', () => {
    expect(keyOf(req('k', '/api/admin/announce'))).toBe(
      '/api/admin/announce k',
    );
    expect(keyOf(req('k', '/api/action?x=1'))).toBe('/api/action k');
    expect(keyOf({ headers: { 'idempotency-key': 'k' } })).toBe('/ k');
  });
});

describe('a kept key (#450)', () => {
  it('runs the same key once; the repeat gets the first answer', () => {
    const { keys } = setup();
    const run = vi.fn(() => ok(1));
    expect(keys.once('u1', 'k', run)).toEqual(ok(1));
    expect(keys.once('u1', 'k', run)).toEqual(ok(1));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('runs two keys twice, and every request without a key', () => {
    const { keys } = setup();
    const run = vi.fn(() => ok(1));
    void keys.once('u1', 'a', run);
    void keys.once('u1', 'b', run);
    void keys.once('u1', null, run);
    void keys.once('u1', null, run);
    expect(run).toHaveBeenCalledTimes(4);
  });

  it('keeps the keys of each player apart', () => {
    const { keys } = setup();
    void keys.once('u1', 'k', () => ok(1));
    expect(keys.once('u2', 'k', () => ok(2))).toEqual(ok(2));
    expect(keys.once('u1', 'k', () => ok(3))).toEqual(ok(1));
  });

  it('forgets a key after its time', () => {
    const { keys, later } = setup();
    void keys.once('u1', 'k', () => ok(1));
    later(KEPT_MS - 1);
    expect(keys.once('u1', 'k', () => ok(2))).toEqual(ok(1));
    later(1);
    expect(keys.once('u1', 'k', () => ok(3))).toEqual(ok(3));
    expect(KEPT_MS).toBe(60_000);
  });

  it('keeps twice the actions of a minute per player, the oldest goes first', () => {
    const { keys } = setup();
    expect(KEYS_PER_PLAYER).toBe(2 * ACTIONS_PER_MINUTE);
    for (let i = 0; i <= KEYS_PER_PLAYER; i++)
      void keys.once('u1', `k${i}`, () => ok(i));
    // k0 is gone, k1 to k240 stay.
    expect(keys.once('u1', 'k0', () => ok(-1))).toEqual(ok(-1));
    expect(keys.once('u1', 'k2', () => ok(-2))).toEqual(ok(2));
    expect(keys.once('u1', `k${KEYS_PER_PLAYER}`, () => ok(-3))).toEqual(
      ok(KEYS_PER_PLAYER),
    );
  });

  it('never drops a run in progress for the cap', async () => {
    const { keys } = setup();
    let done!: (r: Reply) => void;
    const slow = vi.fn(
      () =>
        new Promise<Reply>((resolve) => {
          done = resolve;
        }),
    );
    const first = keys.once('u1', 'slow', slow);
    for (let i = 0; i < KEYS_PER_PLAYER; i++)
      void keys.once('u1', `k${i}`, () => ok(i));
    // The finished k0 went instead of the slow run.
    expect(keys.once('u1', 'k0', () => ok(-1))).toEqual(ok(-1));
    expect(keys.size().keys).toBe(KEYS_PER_PLAYER);
    const repeat = keys.once('u1', 'slow', slow);
    done(ok(7));
    await expect(first).resolves.toEqual(ok(7));
    await expect(repeat).resolves.toEqual(ok(7));
    expect(slow).toHaveBeenCalledTimes(1);
  });

  it('counts the time of a run in progress from its end', async () => {
    const { keys, later } = setup();
    let done!: (r: Reply) => void;
    const slow = vi.fn(
      () =>
        new Promise<Reply>((resolve) => {
          done = resolve;
        }),
    );
    const first = keys.once('u1', 'slow', slow);
    later(2 * KEPT_MS);
    // Still in progress: a repeat waits for it and runs nothing.
    const repeat = keys.once('u1', 'slow', slow);
    done(ok(7));
    await first;
    await expect(repeat).resolves.toEqual(ok(7));
    later(KEPT_MS - 1);
    expect(keys.once('u1', 'slow', () => ok(8))).toEqual(ok(7));
    later(1);
    expect(keys.once('u1', 'slow', () => ok(9))).toEqual(ok(9));
    expect(slow).toHaveBeenCalledTimes(1);
  });

  it('drops the keys past their time and the players without keys, of every player', () => {
    const { keys, later } = setup();
    void keys.once('u1', 'a', () => ok(1));
    void keys.once('u1', 'b', () => ok(1));
    void keys.once('u2', 'a', () => ok(2));
    expect(keys.size()).toEqual({ players: 2, keys: 3 });
    later(KEPT_MS);
    void keys.once('u3', 'a', () => ok(3));
    expect(keys.size()).toEqual({ players: 1, keys: 1 });
    // A request without a key does not touch the memory.
    later(KEPT_MS);
    void keys.once('u3', null, () => ok(4));
    expect(keys.size()).toEqual({ players: 1, keys: 1 });
  });

  it('keeps an answer without its state; a repeat gets it from `fresh` only', () => {
    const { keys } = setup();
    const withState: Reply = { json: { ok: true, state: { big: 1 } } };
    expect(keys.once('u1', 'k', () => withState)).toBe(withState);
    expect(keys.once('u1', 'k', () => ok(2))).toEqual({
      json: { ok: true, state: undefined },
    });
    expect(
      keys.once(
        'u1',
        'k',
        () => ok(3),
        (r) => freshState(r, () => 'now'),
      ),
    ).toEqual({ json: { ok: true, state: 'now' } });
  });

  it('keeps the answer of a run in progress without its state', async () => {
    const { keys } = setup();
    const withState: Reply = { json: { ok: true, state: { big: 1 } } };
    await expect(
      keys.once('u1', 'k', () => Promise.resolve(withState)),
    ).resolves.toBe(withState);
    expect(keys.once('u1', 'k', () => ok(2))).toEqual({
      json: { ok: true, state: undefined },
    });
  });

  it('gives a refusal of the game again, without running', () => {
    const { keys } = setup();
    const run = vi.fn((): Reply => {
      throw new GameError('Nicht genug Rohstoffe.');
    });
    expect(() => keys.once('u1', 'k', run)).toThrow('Nicht genug Rohstoffe.');
    expect(() => keys.once('u1', 'k', run)).toThrow('Nicht genug Rohstoffe.');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('forgets an outcome that is not final, so a resend runs again', () => {
    const { keys } = setup();
    const busy = vi.fn((): Reply => ({ status: 503, json: { code: 'x' } }));
    void keys.once('u1', 'busy', busy);
    void keys.once('u1', 'busy', busy);
    expect(busy).toHaveBeenCalledTimes(2);
    const crash = vi.fn((): Reply => {
      throw new Error('disk full');
    });
    expect(() => keys.once('u1', 'crash', crash)).toThrow('disk full');
    expect(() => keys.once('u1', 'crash', crash)).toThrow('disk full');
    expect(crash).toHaveBeenCalledTimes(2);
    // A refusal below 500 is final: an answer of 400 is kept.
    const refused = vi.fn((): Reply => ({ status: 499, json: {} }));
    void keys.once('u1', 'refused', refused);
    void keys.once('u1', 'refused', refused);
    expect(refused).toHaveBeenCalledTimes(1);
    const server = vi.fn((): Reply => ({ status: 500, json: {} }));
    void keys.once('u1', 'server', server);
    void keys.once('u1', 'server', server);
    expect(server).toHaveBeenCalledTimes(2);
  });

  it('renews the answer of a repeat only, with `fresh`', () => {
    const { keys } = setup();
    const fresh = vi.fn((r: Reply) => ({ ...r, status: 201 }));
    expect(keys.once('u1', 'k', () => ok(1), fresh)).toEqual(ok(1));
    expect(fresh).not.toHaveBeenCalled();
    expect(keys.once('u1', 'k', () => ok(2), fresh)).toEqual({
      ...ok(1),
      status: 201,
    });
  });

  it('lets a repeat wait for a first run still in progress', async () => {
    const { keys } = setup();
    let done!: (r: Reply) => void;
    const run = vi.fn(
      () =>
        new Promise<Reply>((resolve) => {
          done = resolve;
        }),
    );
    const first = keys.once('u1', 'k', run);
    const second = keys.once('u1', 'k', run);
    expect(run).toHaveBeenCalledTimes(1);
    done(ok(7));
    await expect(first).resolves.toEqual(ok(7));
    await expect(second).resolves.toEqual(ok(7));
    await expect(keys.once('u1', 'k', run)).toEqual(ok(7));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('keeps a refusal of a run in progress, and forgets a failure', async () => {
    const { keys } = setup();
    const refused = vi.fn(() => Promise.reject(new GameError('Nein.')));
    await expect(keys.once('u1', 'r', refused)).rejects.toThrow('Nein.');
    expect(() => keys.once('u1', 'r', refused)).toThrow('Nein.');
    expect(refused).toHaveBeenCalledTimes(1);
    const failed = vi.fn(() => Promise.reject(new Error('mail down')));
    await expect(keys.once('u1', 'f', failed)).rejects.toThrow('mail down');
    await expect(keys.once('u1', 'f', failed)).rejects.toThrow('mail down');
    expect(failed).toHaveBeenCalledTimes(2);
  });

  it('forgets the keys past their time on access, of every player', () => {
    const { keys, later } = setup();
    void keys.once('u1', 'k', () => ok(1));
    void keys.once('u2', 'k', () => ok(2));
    later(KEPT_MS);
    expect(keys.once('u1', 'k', () => ok(3))).toEqual(ok(3));
    expect(keys.once('u2', 'k', () => ok(4))).toEqual(ok(4));
  });
});

describe('the state of a repeat (#450, 4A)', () => {
  it('is built now, where the answer has one', () => {
    expect(
      freshState({ json: { ok: true, state: 'old' } }, () => 'now'),
    ).toEqual({ json: { ok: true, state: 'now' } });
    expect(freshState({ json: { ok: true } }, () => 'now')).toEqual({
      json: { ok: true },
    });
    expect(freshState({ status: 204 }, () => 'now')).toEqual({ status: 204 });
  });
});

/** A table of keys in memory, as the repository keeps them (#551). */
function table() {
  const rows = new Map<string, { outcome: string; at: number }>();
  const id = (p: string, r: string, k: string) => `${p}|${r}|${k}`;
  return {
    rows,
    get: (p: string, r: string, k: string, since: number) => {
      const row = rows.get(id(p, r, k));
      return row && row.at >= since ? row.outcome : null;
    },
    maxes: [] as number[],
    put(
      p: string,
      r: string,
      k: string,
      outcome: string,
      at: number,
      max: number,
    ) {
      this.maxes.push(max);
      rows.set(id(p, r, k), { outcome, at });
    },
    purge: (before: number) => {
      let n = 0;
      for (const [k, row] of rows)
        if (row.at < before) {
          rows.delete(k);
          n++;
        }
      return n;
    },
  };
}

describe('the stored keys (#551)', () => {
  const K = '/api/action k1';

  function stored() {
    let t = 1_000_000;
    const rows = table();
    return {
      rows,
      /** A server: its own memory, the same table. */
      boot: () => actionKeys(() => t, rows),
      later: (ms: number) => {
        t += ms;
      },
    };
  }

  it('keeps a final answer in the table, and a new server answers its repeat without running', () => {
    const s = stored();
    const run = vi.fn(() => ({ json: { ok: true, state: { big: 1 } } }));
    void s.boot().once('p', K, run);
    expect([...s.rows.rows.keys()]).toEqual(['p|/api/action|k1']);
    // The state is not stored; its mark is, so a repeat gets the state of now.
    expect(JSON.parse([...s.rows.rows.values()][0]!.outcome)).toEqual({
      reply: { json: { ok: true, state: null } },
    });
    const again = s
      .boot()
      .once('p', K, run, (r) => freshState(r, () => ({ now: 1 })));
    expect(run).toHaveBeenCalledOnce();
    expect(again).toEqual({ json: { ok: true, state: { now: 1 } } });
  });

  it('keeps `data` only for an action that keeps it, and nothing else it was not told to', () => {
    const s = stored();
    const scan = { ok: true, msg: null, data: { scan: { flights: [1] } } };
    void s.boot().once('p', '/api/action a', () => ({ json: scan }));
    void s
      .boot()
      .once('p', '/api/action b', () => ({ json: scan, keepData: true }));
    void s.boot().once('p', '/api/action c', () => ({
      json: { ...scan, secret: 'x' },
      keepData: true,
    }));
    // Only the second is a row, with its data and without the mark of the flag.
    expect([...s.rows.rows.keys()]).toEqual(['p|/api/action|b']);
    expect(JSON.parse([...s.rows.rows.values()][0]!.outcome)).toEqual({
      reply: { json: scan },
    });
  });

  it('keeps a long answer without its data when its action keeps data', () => {
    const s = stored();
    const long = {
      ok: true,
      msg: null,
      data: { text: 'x'.repeat(MAX_OUTCOME) },
    };
    void s
      .boot()
      .once('p', '/api/action d', () => ({ json: long, keepData: true }));
    expect(JSON.parse([...s.rows.rows.values()][0]!.outcome)).toEqual({
      reply: { json: { ok: true, msg: null } },
    });
  });

  it('keeps a refusal of the game and throws it again on a new server', () => {
    const s = stored();
    const run = vi.fn((): Reply => {
      throw new GameError('Nein.');
    });
    expect(() => s.boot().once('p', K, run)).toThrow('Nein.');
    const next = s.boot();
    expect(() => next.once('p', K, run)).toThrow(GameError);
    expect(() => next.once('p', K, run)).toThrow('Nein.');
    expect(run).toHaveBeenCalledOnce();
  });

  it('stores no failure, no answer of 500 and no file', () => {
    const s = stored();
    expect(() =>
      s.boot().once('p', K, () => {
        throw new Error('kaputt');
      }),
    ).toThrow('kaputt');
    void s.boot().once('p', '/api/action k2', () => ({ status: 503 }));
    void s.boot().once('p', '/api/action k3', () => ({
      file: { type: 'application/zip', name: 'a.zip', body: new Uint8Array() },
    }));
    expect(s.rows.rows.size).toBe(0);
  });

  it('stores an answer without a state as it is', () => {
    const s = stored();
    void s.boot().once('p', K, () => ok(1));
    expect(JSON.parse([...s.rows.rows.values()][0]!.outcome)).toEqual({
      reply: { json: { ok: true, msg: 'm1' } },
    });
  });

  it('stores the final answer of a run that awaits, once it ends', async () => {
    const s = stored();
    await s.boot().once('p', K, () => Promise.resolve(ok(1)));
    const run = vi.fn(() => ok(2));
    expect(s.boot().once('p', K, run)).toEqual(ok(1));
    expect(run).not.toHaveBeenCalled();
    await expect(
      s
        .boot()
        .once('p', '/api/action k9', () => Promise.resolve({ status: 500 })),
    ).resolves.toEqual({ status: 500 });
    expect(s.rows.rows.has('p|/api/action|k9')).toBe(false);
  });

  it('keeps a key per player and route, for its 10 minutes, and the sweep drops it after', () => {
    const s = stored();
    void s.boot().once('p', K, () => ok(1));
    const run = vi.fn(() => ok(2));
    void s.boot().once('q', K, run);
    void s.boot().once('p', '/api/admin/x k1', run);
    expect(run).toHaveBeenCalledTimes(2);
    s.later(STORED_MS);
    expect(s.boot().once('p', K, run)).toEqual(ok(1));
    s.later(1);
    // A key of now stays through the sweep.
    void s.boot().once('r', K, () => ok(5));
    const keys = s.boot();
    keys.sweep();
    expect([...s.rows.rows.keys()]).toEqual(['r|/api/action|k1']);
    s.rows.rows.clear();
    expect(keys.once('p', K, run)).toEqual(ok(2));
    expect(s.rows.rows.size).toBe(1);
  });

  it('runs a key whose row cannot be read, and replaces the row', () => {
    const s = stored();
    for (const bad of ['{', '{"reply":1}', '{"refused":2}', 'null']) {
      s.rows.put('p', '/api/action', 'k1', bad, 1_000_000, KEYS_PER_PLAYER);
      const run = vi.fn(() => ok(3));
      expect(s.boot().once('p', K, run)).toEqual(ok(3));
      expect(run).toHaveBeenCalledOnce();
    }
  });

  it('stores no body of its own: no link, no page of messages, no cookie (review of #557)', () => {
    const s = stored();
    const answers: Reply[] = [
      {
        json: {
          ok: true,
          msg: 'Einladung erstellt.',
          link: 'https://x/?i=token',
        },
      },
      {
        json: { ok: true, msg: '', data: { messages: ['geheim'] }, state: {} },
      },
      { json: { ok: true }, cookie: 'nova=1' },
    ];
    answers.forEach((reply, i) => {
      void s.boot().once('p', `/api/action b${i}`, () => reply);
    });
    expect(s.rows.rows.size).toBe(0);
    // A repeat in memory still gets the first answer, as before #551.
    const keys = s.boot();
    void keys.once('p', '/api/action m', () => answers[0]!);
    const run = vi.fn(() => ok(9));
    expect(keys.once('p', '/api/action m', run)).toEqual(answers[0]);
    expect(run).not.toHaveBeenCalled();
  });

  it('stores no refusal of the limit of actions or of the brake, but keeps it in memory', () => {
    const s = stored();
    const keys = s.boot();
    const refuse = vi.fn((): Reply => {
      throw new LimitRefusal('Zu viele Aktionen.');
    });
    expect(() => keys.once('p', K, refuse)).toThrow('Zu viele Aktionen.');
    expect(() => keys.once('p', K, refuse)).toThrow(LimitRefusal);
    expect(refuse).toHaveBeenCalledOnce();
    expect(s.rows.rows.size).toBe(0);
  });

  it('stores the answer of an error with its code, and one without a body', () => {
    const s = stored();
    const busy: Reply = { status: 409, json: { error: 'Nein.', code: 'X' } };
    void s.boot().once('p', K, () => busy);
    void s.boot().once('p', '/api/action k2', () => ({ status: 204 }));
    expect(s.rows.rows.size).toBe(2);
    const run = vi.fn(() => ok(9));
    expect(s.boot().once('p', K, run)).toEqual(busy);
    expect(s.boot().once('p', '/api/action k2', run)).toEqual({
      status: 204,
    });
    expect(run).not.toHaveBeenCalled();
  });

  it('stores an outcome of exactly MAX_OUTCOME characters', () => {
    const s = stored();
    const base = JSON.stringify({ reply: { json: { ok: true, msg: '' } } });
    const msg = 'x'.repeat(MAX_OUTCOME - base.length);
    void s.boot().once('p', K, () => ({ json: { ok: true, msg } }));
    expect([...s.rows.rows.values()][0]!.outcome).toHaveLength(MAX_OUTCOME);
  });

  it('stores no outcome above MAX_OUTCOME characters, and caps the rows of a player', () => {
    const s = stored();
    const long = 'x'.repeat(MAX_OUTCOME);
    void s.boot().once('p', K, () => ({ json: { ok: true, msg: long } }));
    expect(() =>
      s.boot().once('p', '/api/action k2', () => {
        throw new GameError(long);
      }),
    ).toThrow();
    expect(s.rows.rows.size).toBe(0);
    void s.boot().once('p', '/api/action k3', () => ok(3));
    expect(s.rows.maxes).toEqual([KEYS_PER_PLAYER]);
  });

  it('answers when the row cannot be written: the action ran once, the failure is logged (review of #557)', async () => {
    let t = 1_000_000;
    const log = vi.fn();
    const broken = {
      get: () => null,
      put: () => {
        throw new Error('disk full');
      },
      purge: () => 0,
    };
    const keys = actionKeys(() => t, broken, log);
    const run = vi.fn(() => ok(1));
    expect(keys.once('p', K, run)).toEqual(ok(1));
    expect(keys.once('p', K, run)).toEqual(ok(1));
    expect(run).toHaveBeenCalledOnce();
    await expect(
      keys.once('p', '/api/action a', () => Promise.resolve(ok(2))),
    ).resolves.toEqual(ok(2));
    expect(log).toHaveBeenCalledWith('Action key not stored: disk full');
    expect(log).toHaveBeenCalledTimes(2);
    t += 1;
  });

  it('writes the row of a sealed answer within the run, once, and not again after it (owner, #551)', () => {
    const s = stored();
    let during = -1;
    const run = vi.fn((seal: (reply: Reply) => void) => {
      seal(ok(1));
      during = s.rows.rows.size;
      return { json: { ok: true, msg: 'm1', state: { big: 1 } } };
    });
    const keys = s.boot();
    void keys.once('p', K, run);
    expect(during).toBe(1);
    expect(s.rows.maxes).toEqual([KEYS_PER_PLAYER]);
    expect(JSON.parse([...s.rows.rows.values()][0]!.outcome)).toEqual({
      reply: { json: { ok: true, msg: 'm1' } },
    });
    expect(keys.once('p', K, run)).toMatchObject({ json: { ok: true } });
    expect(run).toHaveBeenCalledOnce();
  });

  it('keeps no row of a run that throws after its seal: the seal rolled back with it (owner, #551)', () => {
    const s = stored();
    const rolledBack = new Map(s.rows.rows);
    const run = vi.fn((seal: (reply: Reply) => void): Reply => {
      seal(ok(1));
      // The transaction of the action rolls back: the row goes with it.
      s.rows.rows.clear();
      for (const [k, v] of rolledBack) s.rows.rows.set(k, v);
      throw new Error('audit failed');
    });
    expect(() => s.boot().once('p', K, run)).toThrow('audit failed');
    expect(s.rows.rows.size).toBe(0);
    void s.boot().once('p', K, () => ok(2));
    expect(s.rows.rows.size).toBe(1);
  });

  it('throws when a sealed row cannot be written, so the action rolls back (owner, #551)', () => {
    const broken = {
      get: () => null,
      put: () => {
        throw new Error('disk full');
      },
      purge: () => 0,
    };
    const keys = actionKeys(() => 1, broken);
    const after = vi.fn();
    expect(() =>
      keys.once('p', K, (seal) => {
        seal(ok(1));
        after();
        return ok(1);
      }),
    ).toThrow('disk full');
    expect(after).not.toHaveBeenCalled();
  });

  it('seals nothing it would not store, and a run without a key gets a seal that writes nothing', () => {
    const s = stored();
    const big = { json: { ok: true, msg: 'x'.repeat(MAX_OUTCOME) } };
    void s.boot().once('p', K, (seal) => {
      seal(big);
      return big;
    });
    expect(s.rows.rows.size).toBe(0);
    void s.boot().once('p', null, (seal) => {
      seal(ok(1));
      return ok(1);
    });
    expect(s.rows.rows.size).toBe(0);
  });

  it('stores the answer of a sealed run that awaits only through its seal', async () => {
    const s = stored();
    await s.boot().once('p', K, (seal) => {
      seal(ok(1));
      return Promise.resolve(ok(9));
    });
    expect(s.rows.maxes).toEqual([KEYS_PER_PLAYER]);
    expect(JSON.parse([...s.rows.rows.values()][0]!.outcome)).toEqual({
      reply: { json: { ok: true, msg: 'm1' } },
    });
  });

  it('sweeps nothing without a table', () => {
    expect(() => actionKeys(() => 0).sweep()).not.toThrow();
  });
});
