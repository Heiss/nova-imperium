// Auspex-Sondenschiff (#747, owner, 2026-12-04, okf/features/auspex-probe-ship.md):
// a very slow ship that is placed on a free position, stays there and scans
// the flights of its range for a run time set by the research Auspex-
// Sondierung (src/core/sonar.ts). Cost, speed and requirements are the
// builder's proposal [V] the owner confirmed on 2026-12-04.
import type { ShipFields } from '../../core/catalog.ts';
import type { Combat } from '../../core/components/combat.ts';
import type { Mobile } from '../../core/components/mobile.ts';
import type { Unit } from '../../core/components/unit.ts';

export const kind = 'ship';
export const order = 140;
export const unit: Unit = {
  cost: [10000, 20000, 10000],
};
// No defense worth the name: the owner wants it attackable (2026-12-04).
export const combat: Combat = {
  atk: 0.01,
  sh: 0.01,
  easy: false,
};
export const mobile: Mobile = {
  cargo: 0,
  speed: 250,
  fuel: 1,
  drive: 'impulse',
};
export const def: ShipFields = {
  req: {
    b: {
      yard: 8,
    },
    r: {
      sonar: 1,
    },
  },
};
