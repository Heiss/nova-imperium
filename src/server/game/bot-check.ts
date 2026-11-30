// The check for control by an AI or a program, per player (#181; owner,
// 2026-11-14: D1, the admin switches it on for one player; 2026-11-21: D2 to
// D5, only hints for the admin, from the server, not retroactive, 30 days,
// on until the admin turns it off, no message to the player). The switch is
// a row of `bot_checks`; the hints are worked out when the admin opens the
// player record (src/core/bot-hints.ts) and are never stored. The switch is
// a stage control since #468 (owner, 2026-11-28, decision 3): „Prüfen“ or
// „Prüfen“ with a light or a strong brake (src/core/bot-brake.ts, the brake
// itself in http/action-limit.ts). The check does not reach the player; only
// a brake does, by its refusals, and by a report while the switch
// „Nachricht bei Bremse“ is on (owner, comment 4).
import type { AuditEntry } from '../audit.ts';
import {
  BRAKE_REPORT,
  type BotStage,
  brakes,
  brakeTold,
  stageOf,
} from '../../core/bot-brake.ts';
import { botHints, type BotDay, hintsFrom } from '../../core/bot-hints.ts';
import type { BotCheckRow } from '../db/repos/admin.ts';
import { botSettings } from './bot-settings.ts';
import { addReport, type Ctx, fail, str } from './context.ts';

/** The check of a player as the admin's player record shows it. */
export interface BotCheck {
  /** Since when the check is on, or null (off). */
  since: number | null;
  /** The stage, 0 while off (#468). */
  stage: BotStage;
  /** Whether the list „auffällige Spieler“ set it (#468, S2). */
  auto: boolean;
  /** The days with actions since then, newest first; empty while off. */
  days: BotDay[];
}

/** The check of `uid` with its hints, for the admin's player record. */
export function botCheckOf(ctx: Ctx, uid: string): BotCheck {
  const check = ctx.admin.botCheck(uid);
  if (check === null) return { since: null, stage: 0, auto: false, days: [] };
  const { since, stage } = check;
  const now = ctx.now();
  const from = hintsFrom(since, now);
  return {
    since,
    stage,
    auto: check.auto === true,
    days: botHints(
      ctx.admin.gameActions(uid, from),
      ctx.playtime.active(uid, from, now),
      since,
      now,
    ),
  };
}

/**
 * The stage of the player of `body.player` (#468); the audit entry names who
 * and when, `detail` the stage before and after. Switching on from „Aus“
 * starts a new period (Q39); a change between the stages keeps it [V]. A
 * brake switched on from no brake sends the report while the message is on
 * [V] (coordinator, 2026-11-28: not between the brakes, not when switched
 * off).
 */
export function switchBotCheck(
  ctx: Ctx,
  body: Record<string, unknown>,
  entry: AuditEntry,
): BotCheck {
  const target =
    ctx.players.get(str(body.player, 40)) ?? fail('Spieler nicht gefunden.');
  const stage = stageOf(body.stage) ?? fail('Bitte eine Stufe wählen.');
  const before = ctx.admin.botCheck(target.id);
  const was: BotStage = before?.stage ?? 0;
  entry.target = target.id;
  entry.detail = { before: was, stage };
  ctx.admin.setBotCheck(target.id, next(ctx, before, stage));
  if (brakes(stage) && !brakes(was)) brakeReport(ctx, target.id);
  return botCheckOf(ctx, target.id);
}

/** The row after a change to `stage`: none for „Aus“, the period kept while it was on. */
const next = (
  ctx: Ctx,
  before: BotCheckRow | null,
  stage: BotStage,
): BotCheckRow | null =>
  stage === 0 ? null : { since: before?.since ?? ctx.now(), stage };

/** The report of a brake switched on, while „Nachricht bei Bremse“ is on (owner, comment 4). */
function brakeReport(ctx: Ctx, uid: string): void {
  if (!brakeTold(botSettings(ctx))) return;
  addReport(
    ctx,
    uid,
    { time: ctx.now(), type: 'info', ...BRAKE_REPORT },
    { topic: 'announcement', body: BRAKE_REPORT.text },
  );
}
