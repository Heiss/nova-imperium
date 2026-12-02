// The contracts of the play time routes (#232, #231, #560): the report of a
// page and the player's own statistics. The rules of a report (the id of the
// page, a start only when active) stay in src/core/playtime.ts.
import * as z from 'zod';
import {
  PLAYTIME_STATES,
  type OwnActivity,
  type Report,
} from '../../../core/playtime.ts';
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

/** The report of a page (logic/playtime.ts). */
const report = z.strictObject({
  instance: z.string(),
  seq: z.number(),
  state: z.enum(PLAYTIME_STATES),
  since: z.number().nullable(),
}) satisfies z.ZodType<Report>;

export const contracts = {
  report: contract({
    method: 'POST',
    path: '/api/playtime',
    input: report,
    output: z.object({ ok: z.boolean() }),
    refusal: 'Ungültige Meldung.',
  }),
  ownActivity: contract({
    method: 'GET',
    path: '/api/own-activity',
    input: z.strictObject({}),
    output: ownActivity,
  }),
};
