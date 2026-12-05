// What the article of the Auspex-Sondierung adds in the Lexicanum (#285,
// #747): run time and range of the ship at each level. The prose and the
// keywords are drafts ([V], okf/features/lexicanum-texts.md).
import { number } from '../../core/lexicon/parts.ts';
import type { EntryLexicon } from '../../core/lexicon/types.ts';
import { runHours, sonarRange } from '../../core/sonar.ts';
import { SONAR_ADMIN_NOTE } from '../../core/sonar-texts.ts';

const [FIRST, HIGH] = [1, 5] as const;

export const lexicon: EntryLexicon = {
  keywords: ['Wache', 'scannen', 'abfangen', 'Reichweite'],
  seeAlso: ['sonarship'],
  effect: { label: 'Einsatzdauer', at: runHours, unit: 'Stunden' },
  texts: [
    {
      text: `Die Stufe bestimmt, wie lange ein Auspex-Sondenschiff auf seiner Position wacht: Stufe {first} {hoursFirst} Stunden, Stufe {high} schon {hoursHigh}. Spähschädel und Promethium an Bord reichen dabei genau so lange, dann fliegt das Schiff heim. Die Reichweite wächst wie beim Mond-Scan im Quadrat: Stufe {high} erfasst {rangeHigh} Systeme in jede Richtung. ${SONAR_ADMIN_NOTE}`,
      values: {
        first: number(FIRST),
        high: number(HIGH),
        hoursFirst: number(runHours(FIRST)),
        hoursHigh: number(runHours(HIGH)),
        rangeHigh: number(sonarRange(HIGH)),
      },
    },
  ],
  formulas: [
    {
      text: 'Einsatzdauer in Stunden = 25 + 25 · Stufe',
      fn: (level) => 25 + 25 * level!,
      rule: runHours,
      samples: [[1], [5], [10]],
    },
  ],
};
