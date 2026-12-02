// The contract of the error log of the browser (#126, #560). The server
// cuts every text to its length and checks the kind itself
// (src/server/error-log.ts); the schema names the fields, so an unknown one
// is refused.
import * as z from 'zod';
import { contract } from './contract.ts';

export const contracts = {
  record: contract({
    method: 'POST',
    path: '/api/errors',
    input: z.strictObject({
      kind: z.string(),
      message: z.string().optional(),
      detail: z.string().optional(),
      requestId: z.string().nullable().optional(),
      page: z.string().optional(),
      version: z.string().optional(),
      browser: z.string().optional(),
    }),
    output: z.object({ ok: z.boolean() }),
  }),
};
