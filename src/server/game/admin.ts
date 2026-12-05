// Admin actions on the universe: change the settings live, start a new round.
import type { RoundRules } from '../../core/round.ts';
import { settle } from '../../core/settle.ts';
import {
  type UniverseCode,
  type UniverseSpec,
  type UsedSize,
  universeErrors,
  universeOf,
} from '../../core/universe.ts';
import { clearRound } from '../db/round-reset.ts';
import { ROUND_RESETS } from '../round-reset.gen.ts';
import type { Handler } from './actions.ts';
import { addReport, type Ctx, fail, str, universe } from './context.ts';
import { rangeError, roundRules, startRoundRules } from './round.ts';
import { placePlanet } from './planets.ts';
import {
  closeActiveRound,
  openRound,
  recordRoundEvent,
  ROUND_EVENT,
} from './round-archive.ts';
import { vacationNotice } from './vacation.ts';
import type { ServerFeature } from './feature.ts';
import { newScores } from './scores.ts';
import { recheckRunning } from './holding.ts';
import { forgetDeletedNames } from '../delete-account.ts';
import { ANNOUNCEMENT_TITLE, ANNOUNCEMENT_TOPIC } from '../announcements.ts';

export const requireAdmin = (u: { admin: boolean }): void => {
  if (!u.admin) fail('Nur der Admin darf das.');
};

/** The message of each refused setting of `universeErrors` (#214). */
const SETTINGS_ERROR: Readonly<
  Record<UniverseCode, (spec: UniverseSpec, used: UsedSize) => string>
> = {
  range: rangeError,
  used: (s, used) =>
    `${s.label}: mindestens ${used[s.size!]}, dort liegen schon Planeten.`,
  // A rule between settings has its own wording (#237).
  conflict: (s) => s.refusal!,
};

/**
 * Saves new settings. All planets are moved forward to now with the old
 * settings first, so the time before the change keeps the old speed. Running
 * buildings and flights keep their end time.
 */
export const saveSettings: Handler<'settings'> = (ctx, u, d) => {
  requireAdmin(u);
  const input = (d.settings as Record<string, unknown> | null) ?? {};
  const used = ctx.planets.usedSize();
  const errors = universeErrors(input, used);
  if (errors.length)
    return fail(
      errors.map((e) => SETTINGS_ERROR[e.code](e.spec, used)).join(' '),
    );
  const old = universe(ctx);
  const t = ctx.now();
  for (const p of ctx.planets.all())
    ctx.planets.save(settle(p, t, old, ctx.players.get(p.owner)));
  ctx.admin.saveUniverse(universeOf(input));
  recordRoundEvent(ctx, ROUND_EVENT.settings, { settings: universe(ctx) });
  // „Wache stellen“, „Verbündete“ or the guilds may have changed (#440).
  // The Auspex-Sondenschiff may have been switched off too (#747).
  recheckRunning(ctx);
  return 'Einstellungen gespeichert.';
};

function newRound(ctx: Ctx, rules: RoundRules): void {
  // The tables of the round are emptied by what their owners declare
  // (`roundReset`, db/round-reset.ts); this function names none.
  clearRound(ctx.db, rules, ROUND_RESETS);
  // The names of deleted accounts leave the audit log (#541).
  forgetDeletedNames(ctx);
  const u = universe(ctx);
  for (const x of ctx.players.all()) {
    x.research = {};
    x.rq = null;
    x.readAt = 0;
    // A new round starts with the first planet as the main planet, unlocked
    // (#221): a planet id is its place, so an old choice must not come back.
    x.mainPlanet = null;
    x.mainSwitched = null;
    x.mainLockEnd = null;
    // A new round ends every vacation with a notice (#223, D3).
    const away = x.vacation !== null;
    x.vacation = null;
    ctx.players.save(x);
    ctx.reports.deleteAll(x.id);
    placePlanet(
      ctx,
      x.id,
      'Heimatplanet',
      1 + Math.floor(ctx.rng() * u.galaxies),
    );
    if (away) vacationNotice(ctx, x.id);
  }
}

export const reset: Handler<'reset'> = (ctx, u, data, event) => {
  requireAdmin(u);
  const before = roundRules(ctx);
  // The running round is archived first, in this transaction (#235, D1): a
  // refused archive refuses the reset, so no round is lost.
  closeActiveRound(ctx);
  const after = startRoundRules(ctx, data);
  openRound(ctx);
  // No hold outlives it: the new round empties the fleets (#440 needs no
  // re-check here).
  newRound(ctx, after);
  // A new round computes the highscore at once (#405).
  newScores(ctx);
  if (event) event.detail = { before, after };
  return 'Neue Runde gestartet – alle Spieler haben einen frischen Planeten.';
};

export function announce(ctx: Ctx, input: unknown): number {
  if (typeof input !== 'string' || input.trim().length > 500)
    return fail('Bitte eine Nachricht mit höchstens 500 Zeichen eingeben.');
  const message = str(input, 500);
  if (!message) return fail('Bitte eine Nachricht eingeben.');
  const players = ctx.players.all();
  const time = ctx.wall();
  for (const player of players) {
    addReport(
      ctx,
      player.id,
      // The admin's own words: no player id is known in them [V] (#578);
      // the deletion of an account rewrites its name in them (#590).
      {
        time,
        type: 'info',
        title: ANNOUNCEMENT_TITLE,
        text: message,
        participants: [],
      },
      {
        topic: ANNOUNCEMENT_TOPIC,
        body: `${ANNOUNCEMENT_TITLE}: ${message}`,
      },
    );
  }
  return players.length;
}

export const serverFeature = {
  adminActions: { settings: saveSettings, reset },
} satisfies ServerFeature;
