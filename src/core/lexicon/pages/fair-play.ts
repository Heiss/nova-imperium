// The rule page „Fair spielen“ (#181; owner, 2026-11-21, D5): a general rule
// that the game must not be played by an AI or a program, and that the
// Spielleitung can check it. Since the owner's decision of 2026-11-30 the
// player is told when the check is switched on for them (a report, text of
// CHECK_REPORT in src/core/bot-check-texts.ts). The words are a draft of Claude for
// the owner to check ([V]).
// The section „Ein Konto, eine Person“ is the owner's text (#540,
// 2026-11-30, [E]).
import { say, section } from '../say.ts';
import type { PageDef, PageSection } from '../types.ts';

const ruleSection = (): PageSection =>
  section(
    'automation',
    'Selbst spielen',
    say(
      'Das Spiel darf nicht von einer KI oder einem Programm bedient werden: Jede Aktion kommt von dir. Die Spielleitung kann das für einzelne Spieler prüfen. Wird die Prüfung für dich eingeschaltet, bekommst du einen Hinweis.',
    ),
  );

/** The owner's words on sharing an account and on multiple accounts (#540, [E]). */
export const ACCOUNT_RULE =
  'Ein Konto gehört einer Person. Du darfst dein Konto nicht mit anderen teilen und nur ein Konto spielen. Teilst du einen Internetanschluss mit anderen Spielern, melde das in den Optionen. Die Spielleitung kann gemeinsame Anschlüsse und gleichzeitige Anmeldungen prüfen.';

const accountSection = (): PageSection =>
  section('account', 'Ein Konto, eine Person', say(ACCOUNT_RULE));

export const page: PageDef = {
  id: 'rule-fair',
  kind: 'rule',
  title: 'Fair spielen',
  line: 'Wer das Spiel bedienen darf.',
  keywords: [
    'KI',
    'Bot',
    'Programm',
    'Automatisierung',
    'Regeln',
    'Konto',
    'Mehrfachkonten',
    'Internetanschluss',
  ],
  seeAlso: ['rule-universe'],
  sections: () => [ruleSection(), accountSection()],
};

// Its place on the start page of the Lexicanum (#426).
export const lexiconPage = { order: 240, page };
