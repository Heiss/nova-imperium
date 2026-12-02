// The runtime of the client's SDK (#560): a GET without a body, a POST with
// its input, a refusal as a result and every other failure thrown on.
import { describe, expect, it, vi } from 'vitest';
import * as z from 'zod';
import { contract } from '../../server/http/contracts/contract.ts';
import { endpoints } from './sdk.ts';
import { ApiError } from './transport.ts';

const read = contract({
  method: 'GET',
  path: '/api/read',
  input: z.strictObject({}),
  output: z.object({ n: z.number() }),
});
const write = contract({
  method: 'POST',
  path: '/api/write',
  input: z.strictObject({ n: z.number() }),
  output: z.object({ ok: z.boolean() }),
});

describe('the functions of the SDK (#560)', () => {
  it('sends a GET without a body and answers with its data', async () => {
    const send = vi.fn(async () => ({ n: 7 }));
    const fn = endpoints(send)<typeof read>(read.method, read.path);
    expect(await fn()).toEqual({ ok: true, data: { n: 7 } });
    expect(send).toHaveBeenCalledWith('/api/read');
  });

  it('sends a POST with its input', async () => {
    const send = vi.fn(async () => ({ ok: true }));
    const fn = endpoints(send)<typeof write>(write.method, write.path);
    expect(await fn({ n: 3 })).toEqual({ ok: true, data: { ok: true } });
    expect(send).toHaveBeenCalledWith('/api/write', { n: 3 });
  });

  it('sends a POST without input with the empty body', async () => {
    const send = vi.fn(async () => ({}));
    const make = endpoints(send);
    const fn = make<typeof write>(write.method, write.path);
    // Called without its input, as untyped code could.
    await Reflect.apply(fn, undefined, []);
    expect(send).toHaveBeenCalledWith('/api/write', {});
  });

  it('answers a refusal of the server with its status and words', async () => {
    const send = vi.fn(async () => {
      throw new ApiError('Nicht erlaubt.', 'r1', 403);
    });
    const fn = endpoints(send)<typeof write>(write.method, write.path);
    expect(await fn({ n: 1 })).toEqual({
      ok: false,
      status: 403,
      reason: 'Nicht erlaubt.',
    });
  });

  it('throws on what is no refusal: no network, a session that is gone', async () => {
    const gone = new Error('offline');
    const fn = endpoints(async () => {
      throw gone;
    })<typeof read>(read.method, read.path);
    await expect(fn()).rejects.toBe(gone);
  });

  it('types the input and the answer from the contract (compile time)', async () => {
    const fn = endpoints(async () => ({ ok: true }))<typeof write>(
      'POST',
      '/api/write',
    );
    // @ts-expect-error: the input names a field the contract does not
    await fn({ n: 1, player: 'u_Bert' });
    const result = await fn({ n: 1 });
    // @ts-expect-error: the answer has no such field
    if (result.ok) expect(result.data.secret).toBeUndefined();
    // @ts-expect-error: the method of the contract is a POST
    endpoints(async () => ({}))<typeof write>('GET', '/api/write');
  });
});
