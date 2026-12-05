// What the article of the mission „Sondenschiff stationieren“ adds in the
// Lexicanum (#747): what the ship does at its position and when it flies
// home, from its rules and its arrival (arrive.server.ts) ([V],
// okf/features/lexicanum-texts.md). The load comes from the rules.
import { number } from '../../../core/lexicon/parts.ts';
import type { EntryLexicon } from '../../../core/lexicon/types.ts';
import { SONAR_PROBES, SONAR_TANK } from '../../../core/sonar.ts';

export const lexicon: EntryLexicon = {
  keywords: ['stationieren', 'beobachten', 'Flotten', 'Position'],
  seeAlso: ['sonarship', 'sonar'],
  texts: [
    {
      text: 'Am Ziel bleibt das [[sonarship]] allein auf der freien Position stehen. Beim Start nimmt es {probes} [[probe]] und {tank} Promethium vom Planeten mit; später lässt sich nichts nachladen. Solange es steht, zeigt es alle Flüge im Bereich der [[sonar]], und Spähschädel und Promethium nehmen gleichmäßig ab. Sind beide aufgebraucht oder wird es zurückgerufen, fliegt es heim und bringt den Rest mit. An einer Position steht höchstens ein Auspex-Sondenschiff.',
      values: { probes: number(SONAR_PROBES), tank: number(SONAR_TANK) },
    },
  ],
};
