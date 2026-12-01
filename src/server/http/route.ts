// The server side of a contract (#560): one route of the API table from a
// contract and its handler. A route needs a session unless its contract is
// public (sign-in, registration, password reset, the check of an
// invitation): the session is checked first, so a request without one is a
// 401 whatever it sends (owner, 2026-12-01). Then the input is checked
// strictly: an unknown or a wrong field is a 400. The answer is checked
// against its schema and loses every field the schema does not name, so a
// handler cannot send more than the contract says (#513); an answer that
// does not fit is an error of the server, a 500 in the error log.
import type * as z from 'zod';
import type { User } from '../db/repos/players.ts';
import type { Call, Handler, Reply } from './app.ts';
import type { ApiPath, Contract, Json, Method } from './contracts/contract.ts';

/** The answer to an input that does not fit its contract (owner, 2026-12-01). */
export const REFUSAL = 'Ungültige Anfrage.';

/** A refusal of a handler with its status, such as the 429 of a limit. */
export class Refusal {
  readonly status: number;
  readonly error: string;
  constructor(status: number, error: string) {
    this.status = status;
    this.error = error;
  }
}

/** The player of the session of a call; throws the 401 without one. */
export type SessionUser = (call: Call) => User;

/** What a handler gives: the answer, or a refusal with its status. */
type Answer<O extends z.ZodType<Json>> =
  z.input<O> | Refusal | Promise<z.input<O> | Refusal>;

/** The handler of a route with a session: the player, the checked input in, the answer out. */
export type RouteHandler<I extends z.ZodType, O extends z.ZodType<Json>> = (
  call: Call,
  input: z.output<I>,
  user: User,
) => Answer<O>;

/** The handler of a public route: the checked input in, the answer out. */
export type PublicHandler<I extends z.ZodType, O extends z.ZodType<Json>> = (
  call: Call,
  input: z.output<I>,
) => Answer<O>;

/** The input checked, the handler run and its answer checked. */
async function answer<I extends z.ZodType, O extends z.ZodType<Json>>(
  c: Contract<Method, ApiPath, I, O>,
  call: Call,
  run: (input: z.output<I>) => Answer<O>,
): Promise<Reply> {
  const input = c.input.safeParse(call.body);
  if (!input.success)
    return { status: 400, json: { error: c.refusal ?? REFUSAL } };
  const answer = await run(input.data);
  if (answer instanceof Refusal)
    return { status: answer.status, json: { error: answer.error } };
  return { json: c.output.parse(answer) };
}

/** The entry of the API table (`'GET /api/…'`) of a route with a session. */
export function route<I extends z.ZodType, O extends z.ZodType<Json>>(
  c: Contract<Method, ApiPath, I, O> & { readonly public?: never },
  sessionUser: SessionUser,
  handler: NoInfer<RouteHandler<I, O>>,
): [string, Handler] {
  return [
    `${c.method} ${c.path}`,
    (call) => {
      const user = sessionUser(call);
      return answer(c, call, (input) => handler(call, input, user));
    },
  ];
}

/** The entry of the API table of a public route: no session needed. */
export function publicRoute<I extends z.ZodType, O extends z.ZodType<Json>>(
  c: Contract<Method, ApiPath, I, O> & { readonly public: true },
  handler: NoInfer<PublicHandler<I, O>>,
): [string, Handler] {
  return [
    `${c.method} ${c.path}`,
    (call) => answer(c, call, (input) => handler(call, input)),
  ];
}
