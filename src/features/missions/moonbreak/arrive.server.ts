// A Mondbruch (#95, okf/features/moons.md; owner, 2026-11-13 and
// 2026-11-16) fights at the moon like a Sturmangriff: battle, Trümmerfeld of
// the battle, rebuilt defense, loot after a won battle, both battle reports
// (the steps are shared in src/server/game/fight.ts). The fleets that hold at
// the moon (#55) defend it with its owner (owner, 2026-11-19); when the moon
// breaks, the survivors move to its planet and hold on there (destroyMoon).
// Only after a won battle (an undefended moon is one) and with Weltenbrecher
// left, two independent rolls follow: the moon breaks, and the Weltenbrecher
// are torn apart by their own shot; the other ships stay and bring home
// what of the loot their holds take. A broken moon and lost Weltenbrecher
// leave no Trümmerfeld of wreckage; with the round setting „Verlorene
// Ladung ins Trümmerfeld“ on, the cargo the fleet brought and no longer
// carries without them goes into the field (owner, 2026-11-30, #520), and so
// does the loot that no longer fits (owner, 2026-12-01, #520; [V] with the
// same setting); off, both are lost (#95).
import { cargoDebrisOn, lostCargo } from '../../../core/cargo-debris.ts';
import { type Debris, isEmpty } from '../../../core/debris.ts';
import { capacity } from '../../../core/flight.ts';
import { type Moonbreak, moonbreak } from '../../../core/moonbreak.ts';
import type { Fleet, Levels, Resources } from '../../../core/types.ts';
import { record } from '../../../server/audit.ts';
import type { Ctx } from '../../../server/game/context.ts';
import {
  type Raid,
  type ReportExtra,
  addResources,
  attackReports,
  carriedAfterBattle,
  cutLoot,
  defenders,
  flyHome,
  raid,
  total,
} from '../../../server/game/fight.ts';
import type { Arrival } from '../../../server/game/missions.ts';
import { destroyMoon } from '../../../server/game/moons.ts';
import { roundRules } from '../../../server/game/round.ts';

/** The rolls after the battle, or null when there are none. */
function roll(ctx: Ctx, at: Arrival, x: Raid): Moonbreak | null {
  const worldbreakers = x.res.att.dstar ?? 0;
  if (x.res.winner !== 'att' || worldbreakers <= 0) return null;
  return moonbreak(at.t.diameter, worldbreakers, ctx.rng);
}

/** The attacker reads the rolls, the owner that his moon is gone. */
const extra = (r: Moonbreak | null): ReportExtra =>
  r ? { att: { moonbreak: r }, def: r.broken ? { moonLost: true } : {} } : {};

/** What flies home; nothing named keeps the ships and the cargo of the battle. */
interface Homeward {
  ships?: Levels;
  cargo?: Resources;
  /**
   * The Adamant and Psikristall the ships left no longer carry: of the cargo
   * the fleet brought and of the loot (#520).
   */
  lost?: Debris;
}

/**
 * The ships that fly home with their cargo: without the Weltenbrecher when
 * they are lost, and then the cargo cut to the holds of the ships left
 * (owner, 2026-11-16 for the loot, 2026-11-18 for the cargo the fleet
 * already carried): what the fleet carried first, then the loot in what is
 * free; the rest of both is `lost`. A fleet without ships carries nothing.
 */
function homeward(f: Fleet, x: Raid, r: Moonbreak | null): Homeward {
  if (!r?.lost) return {};
  const ships = { ...x.res.att };
  delete ships.dstar;
  const room = capacity(ships);
  // What the battle left in the holds (#505), cut to the ships left.
  const kept = carriedAfterBattle(f, x.res.att);
  const carried = cutLoot(kept, room);
  const loot = cutLoot(x.loot, room - total(carried));
  return {
    ships,
    cargo: addResources(carried, loot),
    lost: lostCargo(addResources(kept, x.loot), addResources(carried, loot)),
  };
}

/** With the round setting on, the cargo and loot the lost Weltenbrecher leave go into the field, kept apart as cargo (#520). */
function leaveCargo(ctx: Ctx, f: Fleet, home: Homeward): void {
  if (!home.lost || isEmpty(home.lost)) return;
  if (cargoDebrisOn(roundRules(ctx)))
    ctx.debris.add(f.toC, home.lost, home.lost);
}

export function onArrive(ctx: Ctx, f: Fleet, at: Arrival): void {
  const x = raid(ctx, f, at, defenders(ctx, f, at.t));
  const r = roll(ctx, at, x);
  attackReports(ctx, f, at, x, extra(r));
  const home = homeward(f, x, r);
  flyHome(ctx, f, x, home.ships, home.cargo);
  leaveCargo(ctx, f, home);
  if (!r) return;
  record(ctx, {
    category: 'system',
    action: 'moonbreak',
    actor: f.owner,
    target: at.t.owner,
    detail: { fleet: f.id, moon: at.t.id, ...r },
  });
  if (r.broken) destroyMoon(ctx, at.t, f.arr);
}
