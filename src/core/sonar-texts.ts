// The words of the Auspex-Sondenschiff (#747; [V], okf/features/auspex-probe-ship.md):
// the refusals of a launch and of a scan, and the reports to the owner. The
// owner has not worded them; the builder's proposal.

/** The refusals of `send` for an Auspex-Sondenschiff, by code. */
export const SONAR_SEND_ERROR = {
  sonarShip:
    'Auspex-Sondenschiff stationieren nur mit genau einem Auspex-Sondenschiff.',
  sonarLocked: 'Auspex-Sondenschiff stationieren erst mit Auspex-Sondierung 1.',
  sonarTaken: 'An dieser Position steht bereits ein Auspex-Sondenschiff.',
} as const;

/** The refusals of the load of an Auspex-Sondenschiff, by code. */
export const SONAR_LOAD_ERROR = {
  loadProbes:
    'Für das Auspex-Sondenschiff fehlen Spähschädel auf dem Planeten.',
  loadFuel:
    'Nicht genug Promethium für Treibstoff und Tank des Auspex-Sondenschiffs.',
} as const;

/** The refusals of the scan of a standing ship. */
export const SONAR_ERROR = {
  gone: 'Dieses Auspex-Sondenschiff steht nicht an seiner Position.',
  spent:
    'Das Auspex-Sondenschiff hat keine Spähschädel oder kein Promethium mehr.',
} as const;

/** The title of a report about an Auspex-Sondenschiff at the position `place`. */
export const sonarTitle = (what: 'taken' | 'stands', place: string): string =>
  what === 'taken'
    ? `Auspex-Sondenschiff stationieren ${place} gescheitert`
    : `Auspex-Sondenschiff steht ${place}`;

/** The text of a report about an Auspex-Sondenschiff. */
export const SONAR_REPORT = {
  taken:
    'An dieser Position steht bereits ein Auspex-Sondenschiff. Dein Auspex-Sondenschiff kehrt zurück.',
  stands:
    'Dein Auspex-Sondenschiff hat seine Position erreicht und beobachtet jetzt die Flüge in seinem Bereich.',
} as const;

/** The refusal of a launch while the switch of the round is off. */
export const SONAR_OFF_REFUSAL =
  'Das Auspex-Sondenschiff ist in dieser Runde abgeschaltet.';

/** The explanation behind the „?“ of the switch in the admin panel. */
export const SONAR_SWITCH_EXPLAIN =
  'Schaltet das Auspex-Sondenschiff für die Runde ein oder aus. Aus (Standard): Der Auftrag wird nicht angeboten, ein Start wird abgelehnt, die Aktion Scan wird abgelehnt, und jedes stehende Auspex-Sondenschiff fliegt sofort heim und bringt Spähschädel und Promethium mit, die es noch hat; seine Besitzer bekommen einen Bericht. Schiff und Forschung bleiben im Katalog, wie sie sind.';

/** The report to the owner of a ship that flies home because the switch went off. */
export const SONAR_SWITCHED_OFF = {
  title: (place: string): string => `Auspex-Sondenschiff ${place} kehrt zurück`,
  text: 'Das Auspex-Sondenschiff ist in dieser Runde abgeschaltet worden. Dein Auspex-Sondenschiff kehrt mit dem zurück, was es noch hat.',
} as const;

/** What the articles of the research and of the ship say about the switch of the round (Lexicanum). */
export const SONAR_ADMIN_NOTE =
  'Der Admin kann das Auspex-Sondenschiff pro Runde ein- und ausschalten; standardmäßig ist es aus.';

/** The shortened battle report of an overheard battle (#775, owner, 2026-12-05: no loot, no research). */
export const SONAR_OVERHEARD = {
  title: (place: string): string => `Abgehört: Schlacht bei ${place}`,
  text: (battle: {
    outcome: string;
    rounds: number;
    attShips: number;
    defShips: number;
  }): string =>
    `Dein Auspex-Sondenschiff hat einen Funkverkehr aufgefangen: eine Schlacht über ${battle.rounds} Runden, aus Sicht des Angreifers ${battle.outcome}. Der Angreifer setzte ${battle.attShips} Schiffe ein, der Verteidiger ${battle.defShips}.`,
} as const;

/** The panel of the scan in the fleet view and its buttons. */
export const SONAR_PANEL = {
  title: (place: string, range: number): string =>
    `Auspex-Sondenschiff bei ${place}: Flüge im Bereich von ${range} Systemen`,
  left: (probes: string, tank: string): string =>
    `An Bord: ${probes} Spähschädel, ${tank} Promethium.`,
  holds: (place: string): string => `hält bei ${place}`,
  none: 'Keine Flüge erfasst.',
  scan: 'Scan',
  close: 'Schließen',
} as const;

/** The note of a free position on the Sternenkarte where an Auspex-Sondenschiff stands (#782). */
export const SONAR_STARMAP = {
  note: (owner: string): string => `Auspex-Sondenschiff von ${owner}`,
} as const;
