// The contracts of the play time routes (#232, #231, #560). The report of a
// page (POST /api/playtime) follows when the client's raw `fetch` of it goes
// (#560, part 2).
import * as z from 'zod';
import type { OwnActivity } from '../../../core/playtime.ts';
import { contract } from './contract.ts';

/** The player's own statistics, shown in „Optionen“ (#231). */
const ownActivity = z.object({
  method: z.number(),
  now: z.number(),
  since: z.number().nullable(),
  last: z.number().nullable(),
  round: z.number(),
  roundMs: z.number(),
  totalMs: z.number(),
  days: z.array(
    z.object({ day: z.number(), activeMs: z.number(), actions: z.number() }),
  ),
}) satisfies z.ZodType<OwnActivity>;

export const contracts = {
  ownActivity: contract({
    method: 'GET',
    path: '/api/own-activity',
    input: z.strictObject({}),
    output: ownActivity,
  }),
};
