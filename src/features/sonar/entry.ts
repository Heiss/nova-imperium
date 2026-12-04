// Auspex-Sondierung (#747, owner, 2026-12-04, okf/features/auspex-probe-ship.md):
// the research of the Auspex-Sondenschiff. Its name, requirements and cost
// are the builder's proposal [V] the owner confirmed on 2026-12-04: Forschungslabor
// 5, Auspex-Lehre 6, Auspex-Kartographie 2, Impulsantrieb 5; 4,000 / 8,000 /
// 4,000, factor 2. Its level sets the range and the run time of the ship
// (src/core/sonar.ts).
import type { ResearchFields } from '../../core/catalog.ts';
import type { Leveled } from '../../core/components/leveled.ts';

export const kind = 'research';
export const order = 190;
export const leveled: Leveled = {
  cost: [4000, 8000, 4000],
};
export const def: ResearchFields = {
  req: {
    b: {
      lab: 5,
    },
    r: {
      spy: 6,
      carto: 2,
      impulse: 5,
    },
  },
};
