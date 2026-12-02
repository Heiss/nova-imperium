// The contract of the activity sample (#229, #560): a click or key of a
// signed-in player on a visible page, at most every 10 seconds.
import * as z from 'zod';
import { contract } from './contract.ts';

export const contracts = {
  sample: contract({
    method: 'POST',
    path: '/api/activity',
    input: z.strictObject({}),
    output: z.object({ ok: z.boolean() }),
  }),
};
