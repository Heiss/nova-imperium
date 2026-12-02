// The runtime of the client's SDK (#560): one function per route of the
// server, written into src/client/sdk.gen.ts by scripts/gen-features.ts from
// the server's contracts. A call goes through the transport (transport.ts,
// with its rules for 401, maintenance and a busy database); a refusal of the
// server is no exception but the result `{ ok: false, status, reason }`, so
// the caller handles it where the compiler sees it.
import type {
  Contract,
  InputOf,
  Method,
  OutputOf,
} from '../../server/http/contracts/contract.ts';
import { ApiError } from './transport.ts';

/** The answer of a route, or its refusal with the HTTP status and the server's words. */
export type Result<T> =
  { ok: true; data: T } | { ok: false; status: number | null; reason: string };

/** The transport: a GET without a body, a POST with one; the answer's JSON. */
export type Send = (path: string, body?: unknown) => Promise<unknown>;

/** The function of a route: a GET has no body and takes no argument. */
type Endpoint<C extends Contract> = C['method'] extends 'GET'
  ? () => Promise<Result<OutputOf<C>>>
  : (input: InputOf<C>) => Promise<Result<OutputOf<C>>>;

/** A refusal of the server as a result; anything else is thrown on. */
function refused(error: unknown): Result<never> {
  if (!(error instanceof ApiError)) throw error;
  return { ok: false, status: error.status, reason: error.message };
}

/** What makes the function of one route: its method and path in, the function out. */
export type EndpointMaker = <C extends Contract>(
  method: C['method'],
  path: C['path'],
) => Endpoint<C>;

/**
 * The maker of the functions of the routes, over a transport. The type of
 * the answer is the contract's: the server checks every answer against its
 * schema before it sends it (src/server/http/route.ts), and this signature
 * is the one place where the client relies on that.
 */
export function endpoints(send: Send): EndpointMaker {
  function endpoint<C extends Contract>(
    method: C['method'],
    path: C['path'],
  ): Endpoint<C>;
  function endpoint(
    method: Method,
    path: string,
  ): (input?: unknown) => Promise<Result<unknown>> {
    return (input) =>
      (method === 'POST' ? send(path, input ?? {}) : send(path)).then(
        (data) => ({ ok: true, data }),
        refused,
      );
  }
  return endpoint;
}
