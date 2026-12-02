// The contract of a route (#560; owner, 2026-12-01): every route is defined
// once, with its method, its path and the zod 4 schemas of its input and of
// its answer. The server checks both at run time (route.ts); the client's SDK
// (src/client/sdk.gen.ts, written by scripts/gen-features.ts) is typed from
// the same contracts by `import type`, so a wrong body in the client and a
// renamed answer field on the server are compile errors in the client.
//
// This folder imports zod and types only: the client may import it, but only
// `import type` (.dependency-cruiser.cjs), so zod never reaches the browser.
import type * as z from 'zod';

/** A value that survives `JSON.stringify` and `JSON.parse` unchanged. */
export type Json =
  | string
  | number
  | boolean
  | null
  | readonly Json[]
  | { readonly [key: string]: Json };

/** The methods a route answers. */
export type Method = 'GET' | 'POST';

/** The path of a route of the API. */
export type ApiPath = `/api/${string}`;

/**
 * One route. The answer's schema has a JSON value as its output, so a `Map`,
 * a `Date`, a `bigint` or `undefined` in an answer is a compile error; an
 * optional field arrives missing, as its type says. A GET has no body: its
 * input is the empty object.
 */
export interface Contract<
  M extends Method = Method,
  P extends ApiPath = ApiPath,
  I extends z.ZodType = z.ZodType,
  O extends z.ZodType<Json> = z.ZodType<Json>,
> {
  readonly method: M;
  readonly path: P;
  readonly input: I;
  readonly output: O;
  /** The error text of an input that does not fit; else the general one. */
  readonly refusal?: string;
  /**
   * A route without a session (sign-in, registration, password reset, the
   * check of an invitation; owner, 2026-12-01); every other one checks the
   * session first, before its input.
   */
  readonly public?: true;
}

/** A contract of a route with a session, its method and path kept as literal types. */
export const contract = <
  const M extends Method,
  const P extends ApiPath,
  I extends z.ZodType,
  O extends z.ZodType<Json>,
>(
  c: Contract<M, P, I, O> & { readonly public?: never },
): Contract<M, P, I, O> & { readonly public?: never } => c;

/** A contract of a public route, without a session: it fits only `publicRoute`. */
export const publicContract = <
  const M extends Method,
  const P extends ApiPath,
  I extends z.ZodType,
  O extends z.ZodType<Json>,
>(
  c: Contract<M, P, I, O>,
): Contract<M, P, I, O> & { readonly public: true } => ({ ...c, public: true });

/** What the client sends: the input of the route's schema. */
export type InputOf<C extends Contract> = z.input<C['input']>;

/** What the client receives: the answer after the server's check. */
export type OutputOf<C extends Contract> = z.output<C['output']>;
