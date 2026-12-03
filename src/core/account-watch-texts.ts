// The German texts of the account watch and the shared connections (#540),
// apart from the rules (pattern 2, okf/architecture/patterns/): what the
// server says to the player and to the admin, the words of the box in
// „Optionen“ and of the switch of the detection. The wordings are proposals
// [V] unless okf/features/account-watch.md says otherwise.
import type { ConnectionError } from './shared-connections.ts';
import { MAX_OPEN_ASKS } from './shared-connections.ts';

/** What stands for the id of a deleted account in a case and its audit line. */
export const GONE = '(gelöscht)';

/** The German message of each refusal ([V]). */
export const CONNECTION_ERROR: Readonly<Record<ConnectionError, string>> = {
  unknown: 'Spieler nicht gefunden.',
  self: 'Das bist du selbst.',
  exists: 'Mit diesem Spieler ist bereits ein gemeinsamer Anschluss gemeldet.',
  none: 'Diesen gemeinsamen Anschluss gibt es nicht.',
  notAsked: 'Diese Anfrage gibt es nicht.',
  notAgreed: 'Beide Spieler müssen den gemeinsamen Anschluss erst bestätigen.',
  confirmed: 'Dieser gemeinsame Anschluss ist bereits bestätigt.',
  refused:
    'Dieser Spieler hat deine Anfrage abgelehnt. Eine neue Anfrage ist erst nach 24 Stunden möglich.',
  tooMany: `Du hast schon ${MAX_OPEN_ASKS} offene Anfragen. Warte, bis sie beantwortet sind.`,
};

/** The answer to „Melden“: the other player has to agree. */
export const connectionAsked = (other: string): string =>
  `Gemeinsamer Anschluss mit ${other} gemeldet. ${other} muss ihn noch bestätigen.`;

/** The answer to the agreement of a player: the admin checks it. */
export const CONNECTION_AGREED =
  'Gemeinsamen Anschluss bestätigt. Die Spielleitung prüft ihn noch.';

/** The answer to the confirmation of the admin. */
export const connectionConfirmed = (first: string, other: string): string =>
  `Gemeinsamer Anschluss von ${first} und ${other} bestätigt.`;

/** No open case with that number. */
export const NO_OPEN_CASE = 'Diesen offenen Fall gibt es nicht.';

/** Where a shared connection stands, in the words of the box. */
export const CONNECTION_STATUS = {
  confirmed: 'bestätigt',
  agreed: 'wartet auf die Spielleitung',
  asked: 'wartet auf die Bestätigung des anderen Spielers',
  askedOfYou: 'bittet um deine Bestätigung',
} as const;

/** The kinds of the proxy warning. */
export type WarningCode = 1 | 2 | 3;

/** What the admin reads for each kind of warning ([V]; „eines halben Tages“ since the span of 12 hours). */
export const WARNINGS: Readonly<Record<WarningCode, string>> = {
  1: 'Fast alle Aktionen eines halben Tages kamen von einer einzigen Adresse. Wahrscheinlich gibt der Proxy die Adressen der Spieler nicht weiter (NOVA_TRUST_PROXY, X-Real-IP, PROXY-Protokoll).',
  2: 'Fast alle Aktionen eines halben Tages kamen von privaten Adressen. Wahrscheinlich gibt der Proxy die Adressen der Spieler nicht weiter (NOVA_TRUST_PROXY, X-Real-IP, PROXY-Protokoll).',
  3: 'Aktionen tragen X-Forwarded-For oder X-Real-IP, aber NOVA_TRUST_PROXY ist aus: Der Server sieht nur die Adresse des Proxys.',
};

/** The note of the check of the proxy in the error log. */
export const proxyCheckNote = (text: string): string =>
  `Proxy-Prüfung: ${text}`;

/** The name of the switch of the detection in the tab „Automatisierung“. */
export const ACCOUNT_DETECT_LABEL =
  'Erkennung von Kontoteilung und Mehrfachkonten';

/** What the switch does. */
export const ACCOUNT_DETECT_EXPLAIN =
  'An: Der Server speichert zu jeder Aktion nur gesalzene Prüfsummen von Adresse, Sitzung und Gerät, 30 Tage lang, und meldet Verdachtsfälle im Bereich „Mehrfachkonten“. Aus: Nichts wird gespeichert oder gemeldet.';

/** The tab „Mehrfachkonten“ of the admin: the intro, the headings, the empty lists and the lines of a case and a pair. */
export const WATCH_INTRO =
  'Die Erkennung schaltest du im Bereich „Automatisierung“. Gesperrt wird nie automatisch: Jeder Fall ist ein Hinweis für dich. Adressen und Geräte speichert der Server nur als gesalzene Prüfsummen, 30 Tage lang.';
export const CASES_HEADING = 'Verdachtsfälle';
export const NO_CASES = 'Keine Verdachtsfälle.';
export const CONNECTIONS_HEADING = 'Gemeinsame Internetanschlüsse';
export const NO_CONNECTIONS = 'Keine gemeldeten Anschlüsse.';
export const CONFIRM_LABEL = 'Bestätigen';

/** What the admin is told beside the warning: the detection goes on. */
export const warningAdvice = (when: string): string =>
  `Die Erkennung läuft weiter: Prüfe die Einrichtung des Proxys, bevor du einen Fall entscheidest (zuletzt ${when}).`;

/** One contact of a case: the mission, who sent, when. */
export const contactLine = (
  mission: string,
  sender: string,
  when: string,
): string => `${mission} von ${sender} am ${when}`;

/** The two players of a confirmed pair, and when they reported it. */
export const pairLine = (first: string, other: string, when: string): string =>
  `${first} und ${other}, gemeldet ${when}`;

/** The note of a pair the admin confirmed. */
export const confirmedAt = (when: string): string => `· bestätigt ${when}`;

/** What the server answers when a request for a shared connection was refused, and when one was ended ([V]). */
export const CONNECTION_REFUSED = 'Gemeinsamen Anschluss abgelehnt.';
export const CONNECTION_ENDED = 'Gemeinsamer Anschluss beendet.';

/** What the server answers when the admin closed a case ([V]). */
export const CASE_CLOSED = 'Fall erledigt.';

/** The buttons and the label of the box in „Optionen“ and of the tab „Mehrfachkonten“ ([V]). */
export const CLOSE_CASE_LABEL = 'Erledigt';
export const REFUSE_LABEL = 'Ablehnen';
export const END_LABEL = 'Beenden';
export const NAME_LABEL = 'Spielername';
export const ASK_LABEL = 'Melden';

/** The members of a case, when it was first and last seen, and how often ([V]). */
export const caseSummary = (
  members: string,
  first: string,
  last: string,
  times: number,
): string => `${members} · erstmals ${first}, zuletzt ${last}, ${times}-mal`;

/** The note of a case that was closed ([V]). */
export const caseClosedAt = (when: string): string => `· erledigt ${when}`;

/** The intro of the box „Gemeinsamer Internetanschluss“ in „Optionen“ [V]. */
export const CONNECTION_INTRO =
  'Teilst du einen Internetanschluss mit anderen Spielern, melde das hier. Der andere Spieler bestätigt es, danach prüft die Spielleitung.';
