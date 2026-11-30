// The server-wide settings of the tab „Automatisierung“ (#468, S1;
// coordinator, 2026-11-28, B1): the values of the two brakes and the switch
// „Nachricht bei Bremse“, rows of the table `settings`, kept across rounds
// and touched by no preset and no „Neue Runde“. The admin saves them with
// their own button; the save is audited with the values before and after.
import {
  BOT_SETTINGS,
  botSettingsErrors,
  type BotValues,
  botValues,
} from '../../core/bot-brake.ts';
import type { User } from '../db/repos/players.ts';
import type { Handler } from './actions.ts';
import { requireAdmin } from './admin.ts';
import { type Ctx, fail } from './context.ts';
import type { ServerFeature, StatePart } from './feature.ts';
import type {
  BotListEntry,
  StateShape,
} from '../../core/state/bot-settings.ts';

/** The saved values, a missing one at its starting value. */
export const botSettings = (ctx: Ctx): BotValues =>
  botValues((key) => ctx.admin.setting(key));

/** „Automatisierung speichern“: every value in its range, or nothing is saved. */
const saveBotSettings: Handler<'botSettings'> = (ctx, u, d, event) => {
  requireAdmin(u);
  const input = (d.settings as Record<string, unknown> | null) ?? {};
  const errors = botSettingsErrors(input);
  if (errors.length) return fail(errors.join(' '));
  const before = botSettings(ctx);
  ctx.admin.putSettings(BOT_SETTINGS.map((s) => [s.key, Number(input[s.key])]));
  if (event) event.detail = { before, after: botSettings(ctx) };
  return 'Automatisierung gespeichert.';
};

/** The list „auffällige Spieler“ with the stage of each player now (#468, S2). */
const botListOf = (ctx: Ctx): BotListEntry[] =>
  ctx.admin.botList().map((r) => {
    const check = ctx.admin.botCheck(r.player);
    return { ...r, stage: check?.stage ?? 0, auto: check?.auto ?? false };
  });

/** What only the admin gets: the settings, their values and the list. */
const botSettingsOf = (ctx: Ctx, u: User) =>
  u.admin
    ? { specs: BOT_SETTINGS, values: botSettings(ctx), list: botListOf(ctx) }
    : null;

export const serverFeature = {
  state: {
    order: 250,
    keys: ['botSettings'],
    build: (ctx, u) => ({ botSettings: botSettingsOf(ctx, u) }),
  } satisfies StatePart<StateShape>,
  adminActions: { botSettings: saveBotSettings },
} satisfies ServerFeature;
