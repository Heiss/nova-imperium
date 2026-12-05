// What the article of the Auspex-Sondenschiff adds in the Lexicanum (#285,
// #747): what it carries and how long that lasts. The prose and the keywords
// are drafts ([V], okf/features/lexicanum-texts.md).
import { number } from '../../core/lexicon/parts.ts';
import type { EntryLexicon } from '../../core/lexicon/types.ts';
import { SONAR_PROBES, SONAR_TANK } from '../../core/sonar.ts';
import { SONAR_ADMIN_NOTE } from '../../core/sonar-texts.ts';

export const lexicon: EntryLexicon = {
  keywords: ['Wache', 'scannen', 'abfangen', 'Flotten'],
  seeAlso: ['sonar', 'phalanx'],
  texts: [
    {
      text: `Das Schiff steht auf einer freien Position, einmal je Position, und zeigt dir alle Flüge im Umkreis. Es nimmt {probes} Spähschädel und {tank} Promethium mit; beides verbraucht sich gleichmäßig und ist zur gleichen Zeit leer, dann fliegt es heim. Nachladen geht nicht. ${SONAR_ADMIN_NOTE}`,
      values: {
        probes: number(SONAR_PROBES),
        tank: number(SONAR_TANK),
      },
    },
  ],
};
