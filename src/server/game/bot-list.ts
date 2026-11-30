// The list „auffällige Spieler“ (#468, S2; owner, 2026-11-28, decisions 1, 2
// and 8 and the comment on the messages): worked out for every player once an
// hour (the sweep of server.ts) and when the admin opens the tab
// „Automatisierung“ (the admin route `POST /api/admin/bot-list`), from the audit log and the
// play time over the last 24 hours (src/core/bot-list.ts). A player who lands
// on the list is set to „Prüfen“ when he is at „Aus“; the list never brakes,
// never lowers a stage and sends no warning or suspension (D2). While
// „Nachricht bei Auffälligkeit“ is on he gets one report per landing. He
// leaves the list when no signal is over its threshold any more; the stage
// the list set stays until the admin changes it.
import { record } from '../audit.ts';
import {
  botSignals,
  LIST_REPORT,
  LIST_WINDOW_MS,
} from '../../core/bot-list.ts';
import type { Action } from '../../core/bot-hints.ts';
import { botSettings } from './bot-settings.ts';
import { addReport, type Ctx } from './context.ts';

/** Checks every player against the thresholds and updates the list. */
export function checkBotList(ctx: Ctx): void {
  const now = ctx.now();
  const from = now - LIST_WINDOW_MS;
  const values = botSettings(ctx);
  const byActor = new Map<string, Action[]>();
  for (const a of ctx.admin.allGameActions(from)) {
    const list = byActor.get(a.actor) ?? [];
    list.push(a);
    byActor.set(a.actor, list);
  }
  const listed = new Map(ctx.admin.botList().map((r) => [r.player, r]));
  for (const p of ctx.players.all()) {
    const actions = byActor.get(p.id) ?? [];
    const signals = actions.length
      ? botSignals(actions, ctx.playtime.active(p.id, from, now), now, values)
      : [];
    const was = listed.get(p.id);
    if (!signals.length) {
      if (was) ctx.admin.unlistBot(p.id);
      continue;
    }
    ctx.admin.putBotListed({ player: p.id, since: was?.since ?? now, signals });
    if (!was) land(ctx, p.id, values.botListMessage === 1);
  }
}

/** A player lands on the list: „Prüfen“ when he is at „Aus“, and the report while it is on. */
function land(ctx: Ctx, uid: string, told: boolean): void {
  if (!ctx.admin.botCheck(uid)) {
    ctx.admin.setBotCheck(uid, { since: ctx.now(), stage: 1, auto: true });
    // The list is the actor: no admin did it.
    record(ctx, {
      category: 'admin.write',
      action: 'botCheck',
      target: uid,
      detail: { before: 0, stage: 1, auto: true },
    });
  }
  if (told)
    addReport(
      ctx,
      uid,
      { time: ctx.now(), type: 'info', ...LIST_REPORT },
      { topic: 'announcement', body: LIST_REPORT.text },
    );
}
