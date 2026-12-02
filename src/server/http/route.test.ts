// The server side of a contract (#560): the strict check of the input, the
// stripped answer, and the compile errors of answers that are no JSON.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import * as z from 'zod';
import type { Call } from './app.ts';
import { contract, publicContract } from './contracts/contract.ts';
import type { User } from '../db/repos/players.ts';
import { publicRoute, REFUSAL, Refusal, route } from './route.ts';

/** A call with a body; the rest of the request is not read. */
const call = (body: Record<string, unknown>): Call => ({
  requestId: 'r1',
  req: {} as IncomingMessage,
  res: {} as ServerResponse,
  body,
  token: undefined,
});

/** The player of every call, and a session that is gone. */
const anna = { id: 'u_Anna' } as User;
const session = () => anna;
const signedOut = (): User => {
  throw new Error('Bitte einloggen.');
};

const echo = contract({
  method: 'POST',
  path: '/api/echo',
  input: z.strictObject({ n: z.number() }),
  output: z.object({ twice: z.number() }),
});

describe('a route of a contract (#560)', () => {
  it('is the entry of the method and path in the API table', () => {
    const [key] = route(echo, session, () => ({ twice: 0 }));
    expect(key).toBe('POST /api/echo');
  });

  it('hands the checked input to the handler and sends its answer', async () => {
    const handler = vi.fn((_: Call, input: { n: number }) => ({
      twice: input.n * 2,
    }));
    const [, handle] = route(echo, session, handler);
    expect(await handle(call({ n: 21 }))).toEqual({ json: { twice: 42 } });
    expect(handler).toHaveBeenCalledWith(expect.anything(), { n: 21 }, anna);
  });

  it('refuses an unknown field, a wrong one and a missing one with a 400, before the handler', async () => {
    const handler = vi.fn(() => ({ twice: 0 }));
    const [, handle] = route(echo, session, handler);
    const refusal = { status: 400, json: { error: REFUSAL } };
    expect(await handle(call({ n: 1, player: 'u_Bert' }))).toEqual(refusal);
    expect(await handle(call({ n: '1' }))).toEqual(refusal);
    expect(await handle(call({}))).toEqual(refusal);
    expect(handler).not.toHaveBeenCalled();
    expect(REFUSAL).toBe('Ungültige Anfrage.');
  });

  it('checks the session first: a call without one fails before its input is read (owner, 2026-12-01)', async () => {
    const handler = vi.fn(() => ({ twice: 0 }));
    const [, handle] = route(echo, signedOut, handler);
    // The 401 of a gone session, whatever the body says; app.ts answers it.
    expect(() => handle(call({ junk: true }))).toThrow('Bitte einloggen.');
    expect(handler).not.toHaveBeenCalled();
  });

  it('runs a public route without a session, its input checked as every other', async () => {
    const open = publicContract({ ...echo, path: '/api/login' });
    const handler = vi.fn((_: Call, input: { n: number }) => ({
      twice: input.n,
    }));
    const [key, handle] = publicRoute(open, handler);
    expect(key).toBe('POST /api/login');
    expect(await handle(call({ n: 3 }))).toEqual({ json: { twice: 3 } });
    expect(await handle(call({ x: 1 }))).toEqual({
      status: 400,
      json: { error: REFUSAL },
    });
    expect(handler).toHaveBeenCalledWith(expect.anything(), { n: 3 });
  });

  it('keeps a public contract out of route and a session one out of publicRoute (compile time)', () => {
    const open = publicContract(echo);
    // @ts-expect-error: a public contract is no route with a session
    route(open, session, () => ({ twice: 0 }));
    // @ts-expect-error: a contract with a session is no public route
    publicRoute(echo, () => ({ twice: 0 }));
    expect(open.public).toBe(true);
  });

  it('refuses with the contract’s own words when it has them', async () => {
    const own = contract({ ...echo, refusal: 'Ungültige Meldung.' });
    const [, handle] = route(own, session, () => ({ twice: 0 }));
    expect(await handle(call({}))).toEqual({
      status: 400,
      json: { error: 'Ungültige Meldung.' },
    });
  });

  it('answers a refusal of the handler with its status and words', async () => {
    const [, handle] = route(echo, session, () => new Refusal(429, 'Zu viel.'));
    expect(await handle(call({ n: 1 }))).toEqual({
      status: 429,
      json: { error: 'Zu viel.' },
    });
  });

  it('sends only the fields of the answer’s schema', async () => {
    const leaky = { twice: 2, password: 'secret', email: 'a@example.org' };
    const [, handle] = route(echo, session, () => leaky);
    expect(await handle(call({ n: 1 }))).toEqual({ json: { twice: 2 } });
  });

  it('fails on an answer that does not fit, an error of the server', async () => {
    const [, handle] = route(echo, session, async () =>
      // @ts-expect-error: a string is no number of the answer
      Promise.resolve({ twice: 'zwei' }),
    );
    await expect(handle(call({ n: 1 }))).rejects.toThrow();
  });

  it('takes only answers that survive JSON unchanged (compile time)', () => {
    const schemas = [
      // @ts-expect-error: a Map is no JSON value
      contract({ ...echo, output: z.map(z.string(), z.number()) }),
      // @ts-expect-error: a Date arrives as a string
      contract({ ...echo, output: z.object({ at: z.date() }) }),
      // @ts-expect-error: undefined does not stringify
      contract({ ...echo, output: z.object({ a: z.undefined() }) }),
      // An optional field arrives missing, as its type says.
      contract({ ...echo, output: z.object({ a: z.string().optional() }) }),
      // @ts-expect-error: a bigint does not stringify
      contract({ ...echo, output: z.object({ n: z.bigint() }) }),
      contract({ ...echo, output: z.object({ a: z.string().nullable() }) }),
    ];
    expect(schemas).toHaveLength(6);
  });
});
