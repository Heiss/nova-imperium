// The server side of a contract (#560): one route of the API table from a
// contract and its handler. The input is checked strictly before the handler
// runs: an unknown or a wrong field is a 400. The answer is checked against
// its schema and loses every field the schema does not name, so a handler
// cannot send more than the contract says (#513); an answer that does not
// fit is an error of the server, a 500 in the error log.
import type * as z from 'zod';
import type { Call, Handler } from './app.ts';
import type { ApiPath, Contract, Json, Method } from './contracts/contract.ts';

/** The answer to an input that does not fit its contract [V]. */
export const REFUSAL = 'Ungültige Anfrage.';

/** The handler of a contract: the checked input in, the answer out. */
export type RouteHandler<I extends z.ZodType, O extends z.ZodType<Json>> = (
  call: Call,
  input: z.output<I>,
) => z.input<O> | Promise<z.input<O>>;

/** The entry of the API table (`'GET /api/…'`) for a contract and its handler. */
export function route<I extends z.ZodType, O extends z.ZodType<Json>>(
  c: Contract<Method, ApiPath, I, O>,
  handler: RouteHandler<I, O>,
): [string, Handler] {
  return [
    `${c.method} ${c.path}`,
    async (call) => {
      const input = c.input.safeParse(call.body);
      if (!input.success)
        return { status: 400, json: { error: c.refusal ?? REFUSAL } };
      return { json: c.output.parse(await handler(call, input.data)) };
    },
  ];
}
