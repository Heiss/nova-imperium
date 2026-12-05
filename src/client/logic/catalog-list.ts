// The lists of buildings, research, shipyard and defense (#118,
// okf/architecture/patterns.md, section 9): what the generic component
// CatalogList shows, one row per catalog entry of a kind, from the tables of
// the catalog, its components and the texts of each entry (#113, #114). A
// new entry needs no new code here and no new HTML.
import {
  BUILD,
  buildable,
  canFly,
  DEF,
  entryOffered,
  RES,
  SHIPS,
  SILO,
  type UnitDef,
} from '../../core/catalog.ts';
import { techFactor } from '../../core/battle.ts';
import {
  pieceEnergy,
  prod,
  production,
  unitTime,
  useAt,
} from '../../core/economy.ts';
import { isDemolition } from '../../core/demolition.ts';
import { type OrderError, orderErrors } from '../../core/economy-checks.ts';
import { activeDrive, shipSpeed } from '../../core/flight.ts';
import { researchNote } from '../../core/colony-limit.ts';
import { hasLab } from '../../core/lab.ts';
import { CLOSED } from '../../core/market-text.ts';
import { placeName } from '../../core/moon.ts';
import {
  energyNeed,
  energyShort,
  labSite,
  networkLab,
} from '../../core/research.ts';
import { text } from '../../core/text.ts';
import type { Cost, Levels, Requirements } from '../../core/types.ts';
import {
  hasYard,
  orderMax,
  siloUse,
  YARD_HOME,
  YARD_LOCK,
  yardLockedBy,
} from '../../core/yard.ts';
import type { V } from '../views/common.ts';
import { canOfferDemolition } from './demolition.ts';
import { tearDownMax } from './missiles.ts';
import { type Explanation, explanation } from './explain.ts';
import { fieldsLine } from './fields.ts';
import { dur, fmt } from './format.ts';
import {
  type BuildState,
  buildState,
  type ResearchUiState,
  researchState,
} from './game.ts';
import { iconURL } from './icons.ts';
import { levelsRow, type LevelsRow } from './level-mode.ts';
import { levelRow } from './level-table.ts';
import { BUILD_BUSY_NOTE, RESEARCH_BUSY_NOTE } from '../../core/queue-texts.ts';

/** The kinds of catalog entries that have a list. */
export type CatalogKind = 'building' | 'research' | 'ship' | 'defense';

/** The views of the lists, by the kind of their entries. */
export const CATALOG_VIEWS: Readonly<Record<string, CatalogKind>> = {
  buildings: 'building',
  research: 'research',
  shipyard: 'ship',
  defense: 'defense',
};

/** The kind of entries a view lists, or undefined for any other view. */
export const catalogKind = (view: string): CatalogKind | undefined =>
  Object.hasOwn(CATALOG_VIEWS, view) ? CATALOG_VIEWS[view] : undefined;

/** A text instead of a button, `req` for what is missing, `dim` for a wait. */
interface Note {
  kind: 'note';
  cls: 'req' | 'dim';
  text: string;
}

/** What the right side of a row shows. */
export type CatalogAction =
  | Note
  /** „Bauen“, „Ausbauen …“ or „Forschen …“. */
  | {
      kind: 'start';
      act: 'build' | 'research';
      label: string;
      disabled: boolean;
    }
  /** The running upgrade of a building with its progress; `down` for a demolition (#202). */
  | {
      kind: 'upgrading';
      down: boolean;
      level: number;
      end: number;
      left: string;
      max: number;
      value: number;
    }
  /** The running research, where it runs; `left` is null when it is due. */
  | {
      kind: 'researching';
      level: number;
      place: string;
      end: number;
      left: string | null;
    }
  /** The order of ships or defense: a number, its maximum and „Bauen“. */
  | { kind: 'order'; max: number; once: boolean; disabled: boolean };

/** One entry of a list. */
export interface CatalogRow {
  key: string;
  name: string;
  /** The abbreviation, shown where the entry has no icon. */
  ab: string;
  ds: string;
  icon: string | null;
  /** The class of the icon, by kind. */
  cls: string;
  /** „(Stufe 3)“, „(vorhanden: 2)“ or nothing. */
  level: string;
  /** A building that is being upgraded is marked. */
  running: boolean;
  cost: Cost;
  /** The energy production a level needs (#49, #51), if any. */
  energy?: { need: number; production: number };
  /** The lines below the cost: energy, use, stats and time. */
  lines: string[];
  req: Requirements | undefined;
  explanation: Explanation | null;
  /** The ▤ and the table of the next levels, for buildings and research (#187). */
  levels?: LevelsRow | null;
  action: CatalogAction;
  /** A building that can be torn down offers „Zurückbauen“ (#202). */
  demolish?: boolean;
  /** A missile in store can be torn down: the most it offers (#54, 2026-11-21). */
  tearDown?: number;
}

/** A row of the order queue of the shipyard. */
interface QueueRow {
  /** The catalog key of the unit; with the position it names the order a cancel takes back (#258). */
  key: string;
  label: string;
  /** The first order: when its next unit is done; null when it is due. */
  next: { end: number; left: string | null } | null;
  /** The other orders: the time of each unit. */
  each: string;
}

/** A list, or the notice why the planet has none. */
export type CatalogPage =
  | {
      blocked: true;
      title: string;
      notice: string;
      /** The own planets to switch to, for research on another lab (#49). */
      places: { id: string; name: string }[];
    }
  | {
      blocked: false;
      title: string;
      line: { id?: string; text: string } | null;
      queue: QueueRow[];
      warn: string | null;
      rows: CatalogRow[];
    };

export const LOCKED: Note = {
  kind: 'note',
  cls: 'req',
  text: 'Das Wissen ist noch verschlossen',
};

const note = (cls: Note['cls'], text: string): Note => ({
  kind: 'note',
  cls,
  text,
});

const noEnergy = (short: number): Note =>
  note('req', `Zu wenig Energie: es fehlen ${fmt(short)}`);

/** Energy and use, to two decimals. */
const ENERGY = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });

const RESOURCE_NAMES: Readonly<Record<string, string>> = {
  m: 'Adamant',
  c: 'Psikristall',
  d: 'Promethium',
};

/** What every row shows of its entry: texts, icon, explanation. */
function entry(
  v: V,
  key: string,
  cls: string,
  level: string,
): Pick<
  CatalogRow,
  'key' | 'name' | 'ab' | 'ds' | 'icon' | 'cls' | 'level' | 'explanation'
> {
  const t = text(key)!;
  return {
    key,
    name: t.n,
    ab: t.ab,
    ds: t.ds,
    icon: iconURL(key),
    cls,
    level,
    // No „?“ for an article the player does not see: an entry the round does
    // not offer (#442, #375; its row stays where it stands).
    explanation: entryOffered(key, v.s.cfg)
      ? explanation(key, t, v.s.me.explain, v.ui.openEx)
      : null,
  };
}

/** The ▤ of an entry with levels, by the option „Stufenübersicht“ of the player (#187). */
const levelsOf = (v: V, key: string): LevelsRow | null =>
  levelsRow(key, text(key)!.n, v.s.me.levelTable, v.ui.openLv);

const stage = (level: number): string => (level ? `(Stufe ${level})` : '');

/** The energy production a level needs, with what the planet makes. */
const energyCost = (need: number, made: () => number): CatalogRow['energy'] =>
  need ? { need, production: made() } : undefined;

// ----- buildings -----

/** How much more energy the next level makes (or uses less of). */
function energyChange(v: V, key: string, level: number): number {
  const { P, R, s } = v;
  const current = prod(P, s.cfg, R.research);
  const next = prod(
    { ...P, b: { ...P.b, [key]: level + 1 } },
    s.cfg,
    R.research,
  );
  return next.eProd - current.eProd - (next.eUse - current.eUse);
}

/** The energy and the resources the next level changes. */
function useLines(v: V, key: string, level: number): string[] {
  const { P, R, s } = v;
  const next = level + 1;
  const delta = energyChange(v, key, level);
  const energy = delta
    ? [
        `Energie auf Stufe ${next}: ${ENERGY.format(Math.abs(delta))} ${delta < 0 ? 'mehr Verbrauch' : 'mehr Produktion'}`,
      ]
    : [];
  const uses = Object.entries(useAt(key, next, P, s.cfg, R.research)).map(
    ([res, use]) =>
      `${RESOURCE_NAMES[res]}verbrauch auf Stufe ${next}: ${ENERGY.format(use)} pro Stunde`,
  );
  return [...energy, ...uses];
}

/** The places of the silos the missiles take, at a building that stores them (#54). */
function siloLines(v: V, key: string): string[] {
  if (!Object.hasOwn(SILO, key)) return [];
  const { used, places } = siloUse(v.P);
  return [`Belegt: ${fmt(used)} / ${fmt(places)} Plätze`];
}

/**
 * The notes of the codes of `buildErrors` (#214); the place is never shown,
 * the list holds only what stands on it, and the energy shows the shortfall.
 */
export const BUILD_WAITS: Partial<Record<BuildState, Note>> = {
  // The Handelsposten while the marketplace is off (#442, 278a), the server's words.
  off: note('req', CLOSED),
  locked: LOCKED,
  busy: note('dim', BUILD_BUSY_NOTE.busy),
  yardBusy: note('dim', BUILD_BUSY_NOTE.yardBusy),
  labBusy: note('dim', BUILD_BUSY_NOTE.labBusy),
  full: note('req', 'Keine freien Felder.'),
};

function buildAction(
  v: V,
  status: BuildState,
  level: number,
  short: number,
): CatalogAction {
  const { P, now } = v;
  const bq = P.bq;
  if (status === 'running' && bq)
    return {
      kind: 'upgrading',
      down: isDemolition(bq),
      level: bq.lvl,
      end: bq.end,
      left: dur(bq.end - now),
      max: bq.end - bq.start,
      value: Math.min(now - bq.start, bq.end - bq.start),
    };
  if (status === 'noEnergy') return noEnergy(short);
  return (
    BUILD_WAITS[status] ?? {
      kind: 'start',
      act: 'build',
      label: level ? `Ausbauen auf Stufe ${level + 1}` : 'Bauen',
      disabled: status === 'cost',
    }
  );
}

function buildingRow(v: V, key: string): CatalogRow {
  const { P, R, s } = v;
  const def = BUILD[key]!;
  const level = P.b[key] ?? 0;
  // The same row as the level table of the Lexicanum (#187, #285).
  const { cost, time } = levelRow(v, key, level + 1)!;
  const short = energyShort(def, level + 1, P, s.cfg, R.research);
  const status = buildState(P, R, key, s.cfg);
  return {
    ...entry(v, key, 'ic-b', stage(level)),
    levels: levelsOf(v, key),
    running: status === 'running',
    cost,
    // As energyShort() counts it: a throttled reactor with its share (#47).
    energy: energyCost(
      energyNeed(def, level + 1),
      () => production(P, s.cfg, R.research).eProd,
    ),
    lines: [
      ...siloLines(v, key),
      ...useLines(v, key, level),
      `Bauzeit: ${dur(time)}`,
    ],
    req: def.req,
    action: buildAction(v, status, level, short),
    demolish: canOfferDemolition(v, key),
  };
}

// ----- research -----

/**
 * The name of the own planet where the running research started (#49);
 * research from before #49 has none and counts as the main planet's (#221).
 */
function researchPlace(v: V, rq: { planet?: string }): string {
  const id = rq.planet ?? v.s.mainPlanet;
  if (id === v.P.id) return v.P.name;
  return v.s.galaxy.find((p) => p.id === id)?.name ?? '';
}

/**
 * The notes of the codes of `researchErrors` (#214); without a lab the page
 * shows `noLab` instead of the list.
 */
export const RESEARCH_WAITS: Partial<Record<ResearchUiState, Note>> = {
  locked: LOCKED,
  busy: note('dim', RESEARCH_BUSY_NOTE.busy),
  labUpgrading: note('dim', RESEARCH_BUSY_NOTE.labUpgrading),
  // The configured highest level (Kolonialverwaltung, #237): no next level to start.
  maxLevel: note('dim', 'höchste Stufe erreicht'),
};

function researchAction(
  v: V,
  state: ResearchUiState,
  level: number,
  short: number,
): CatalogAction {
  const { R, now } = v;
  const rq = R.rq;
  if (state === 'running' && rq)
    return {
      kind: 'researching',
      level: rq.lvl,
      place: researchPlace(v, rq),
      end: rq.end,
      left: rq.end > now ? dur(rq.end - now) : null,
    };
  if (state === 'noEnergy') return noEnergy(short);
  return (
    RESEARCH_WAITS[state] ?? {
      kind: 'start',
      act: 'research',
      label: `Forschen${level ? ` (Stufe ${level + 1})` : ''}`,
      disabled: state === 'cost',
    }
  );
}

function researchRow(v: V, key: string): CatalogRow {
  const { P, R, s } = v;
  const def = RES[key]!;
  const level = R.research[key] ?? 0;
  const { cost, time } = levelRow(v, key, level + 1)!;
  const lab = networkLab(key, labSite(P), s.labs, R.research.ifn ?? 0);
  const linked =
    lab === (P.b.lab ?? 0) ? '' : ` (Scholarien zusammen Stufe ${lab})`;
  const short = energyShort(def, level + 1, P, s.cfg, R.research);
  const state = researchState(P, R, key, s.cfg);
  const note = researchNote(key, s.cfg, level);
  return {
    ...entry(v, key, 'ic-r', stage(level)),
    levels: levelsOf(v, key),
    running: false,
    cost,
    energy: energyCost(
      energyNeed(def, level + 1),
      () => production(P, s.cfg, R.research).eProd,
    ),
    lines: [...(note ? [note] : []), `Forschungszeit: ${dur(time)}${linked}`],
    req: def.req,
    action: researchAction(v, state, level, short),
  };
}

/** Without a lab here: the own planets that have one (#49). */
function noLab(v: V): CatalogPage {
  const places = v.s.labs
    .filter((l) => l.lab > 0 && l.id !== v.P.id)
    .map((l) => v.s.galaxy.find((p) => p.id === l.id))
    .filter((p) => !!p)
    .map((p) => ({ id: p.id, name: p.name }));
  return {
    blocked: true,
    title: 'Forschung',
    notice: places.length
      ? 'Auf diesem Planeten gibt es kein Scholarium. Geforscht wird auf einem deiner Planeten mit Scholarium.'
      : 'Für Forschung brauchst du ein Scholarium.',
    places,
  };
}

/** The lab of this planet and how many others the IFN may link. */
function labLine(v: V): string {
  const ifn = v.R.research.ifn ?? 0;
  const net = ifn
    ? ` · Sternennetz der Gelehrten: bis zu ${ifn} weitere${ifn === 1 ? 's Scholarium' : ' Scholarien'}`
    : '';
  return `Scholarium Stufe ${v.P.b.lab ?? 0}${net}`;
}

// ----- shipyard and defense -----

/** Speed of a flying ship; a ship that switches its drive names it (#57). */
function speedText(v: V, key: string): string {
  const drive = SHIPS[key]!.drives ? activeDrive(key, v.R)!.drive : null;
  const name = drive ? ` (${text(drive)!.n})` : '';
  return ` · Tempo ${fmt(shipSpeed(key, v.R))}${name}`;
}

/** The energy of one piece of a ship that makes energy, „je …“ from its texts (#114). */
function energyText(v: V, key: string): string {
  const e = pieceEnergy(key, v.P, v.s.cfg, v.R.research);
  if (e === undefined) return '';
  const per = text(key)!.per;
  return ` · Energie ${fmt(e)}${per ? ` ${per}` : ''}`;
}

/** Attack, shield and structure with the research, cargo and speed of a ship. */
function stats(v: V, key: string, d: UnitDef): string {
  const tech = v.R.research;
  const c = d.cost;
  const ship = canFly(key) ? SHIPS[key] : undefined;
  const cargo = ship ? ` · Ladung ${fmt(ship.cargo)}` : '';
  const speed = ship ? speedText(v, key) : '';
  return `Angriff ${fmt(d.atk * techFactor(tech.weapons ?? 0))} · Schild ${fmt(d.sh * techFactor(tech.shield ?? 0))} · Struktur ${fmt((c[0] + c[1]) * techFactor(tech.armor ?? 0))}${cargo}${speed}${energyText(v, key)}`;
}

/**
 * The values of a ship or defense as its row shows them, also in its
 * article of the Lexicanum (#285): attack, shield, structure with the
 * research, cargo, speed, energy, and the time of one unit; undefined for a
 * key that is no unit.
 */
export function unitLines(v: V, key: string): string[] | undefined {
  const d = SHIPS[key] ?? DEF[key];
  if (!d) return undefined;
  return [
    stats(v, key, d),
    `Bauzeit: ${dur(unitTime(d, v.P, v.s.cfg))} je Einheit`,
  ];
}

/**
 * What disables „Bauen“ of an order (#214): the codes of `orderErrors` for
 * one unit, after the requirements, which show their note instead. The list
 * of the shipyard, full at 20 orders, is checked by the server only.
 */
const DISABLES: readonly OrderError[] = [
  'yardLocked',
  'limit',
  'siloFull',
  'cost',
];

function orderAction(v: V, key: string, once: boolean): CatalogAction {
  const errors = orderErrors(v.P, v.R, key, 1, v.s.cfg);
  if (errors.includes('locked')) return LOCKED;
  const disabled = errors.some((e) => DISABLES.includes(e));
  return { kind: 'order', max: orderMax(v.P, key), once, disabled };
}

/**
 * The note before an order of `n` units of `key` is sent, or null: the
 * count (F10; the server says the same, O18 (c)).
 */
export const orderNote = (v: V, key: string, n: number): string | null =>
  orderErrors(v.P, v.R, key, n, v.s.cfg).includes('count')
    ? 'Bitte eine Anzahl eingeben.'
    : null;

function unitRow(
  v: V,
  key: string,
  d: UnitDef,
  cls: string,
  have: Levels,
): CatalogRow {
  // The component `limit` of 1, the shield domes (#50).
  const once = (d as { once?: true }).once === true;
  return {
    ...entry(
      v,
      key,
      cls,
      `(vorhanden: ${fmt(have[key] ?? 0)}${once ? ' · max. 1' : ''})`,
    ),
    running: false,
    cost: d.cost,
    lines: unitLines(v, key)!,
    req: d.req,
    action: orderAction(v, key, once),
    ...(tearDownMax(v.P, key) > 0 && { tearDown: tearDownMax(v.P, key) }),
  };
}

/** The orders of the shipyard: when the next unit is done, then each unit's time. */
function queue(v: V): QueueRow[] {
  const { P, now } = v;
  return P.sq.map((q, i) => {
    const end = (P.sqT ?? now) + q.unit;
    return {
      key: q.key,
      label: `${fmt(q.n)}× ${text(q.key)!.n}`,
      next: i === 0 ? { end, left: end > now ? dur(end - now) : null } : null,
      each: `je ${dur(q.unit)}`,
    };
  });
}

/** Why the shipyard cannot produce while `key` is upgraded (#48). */
export const lockNotice = (key: string): string =>
  key === YARD_HOME
    ? `Die ${YARD_LOCK[key]} wird gerade ausgebaut und kann nicht produzieren.`
    : `Die ${YARD_LOCK[key]} wird gerade ausgebaut, die ${YARD_LOCK[YARD_HOME]} kann nicht produzieren.`;

function yardPage(
  v: V,
  title: string,
  defs: Readonly<Record<string, UnitDef>>,
  cls: string,
  have: Levels,
): CatalogPage {
  if (!hasYard(v.P))
    return {
      blocked: true,
      title,
      notice: 'Dafür brauchst du eine Orbitale Schiffsschmiede.',
      places: [],
    };
  const lock = yardLockedBy(v.P);
  return {
    blocked: false,
    title,
    line: null,
    queue: queue(v),
    warn: lock ? lockNotice(lock) : null,
    // A unit the round does not offer is not listed, unless the place has some (#375).
    rows: Object.entries(defs)
      .filter(([k]) => entryOffered(k, v.s.cfg) || (have[k] ?? 0) > 0)
      .map(([k, d]) => unitRow(v, k, d, cls, have)),
  };
}

/**
 * Whether „Gebäude“ lists a building: every one the round offers; one it
 * does not offer (the Handelsposten, #442) only on a place where it has a
 * level or one in the queue, for „Zurückbauen“ and the running order (#442,
 * 278a; #375).
 */
const buildingListed = (v: V, key: string): boolean =>
  entryOffered(key, v.s.cfg) || (v.P.b[key] ?? 0) > 0 || v.P.bq?.key === key;

// ----- the pages -----

const PAGES: Readonly<Record<CatalogKind, (v: V) => CatalogPage>> = {
  // Only what stands on this place: a planet or a moon (#53).
  building: (v) => ({
    blocked: false,
    title: 'Gebäude',
    line: { id: 'fields', text: fieldsLine(v.P, v.s.cfg) },
    queue: [],
    warn: null,
    // The Handelsposten only while the round offers it, or where it stands (#442, 226b, 278a).
    rows: Object.keys(BUILD)
      .filter((k) => buildable(k, v.P.kind) && buildingListed(v, k))
      .map((k) => buildingRow(v, k)),
  }),
  // Research starts on the shown planet when it has a lab (#49).
  research: (v) =>
    hasLab(v.P)
      ? {
          blocked: false,
          title: `Forschung auf ${placeName(v.P)}`,
          line: { text: labLine(v) },
          queue: [],
          warn: null,
          // A research the round does not offer is not listed (the Kolonialverwaltung, #237; #375).
          rows: Object.keys(RES)
            .filter((k) => entryOffered(k, v.s.cfg))
            .map((k) => researchRow(v, k)),
        }
      : noLab(v),
  ship: (v) => yardPage(v, 'Schiffsschmiede', SHIPS, 'ic-s', v.P.ships),
  defense: (v) => yardPage(v, 'Verteidigung', DEF, 'ic-d', v.P.def),
};

/** The list of a kind on the shown planet. */
export const catalogPage = (v: V, kind: CatalogKind): CatalogPage =>
  PAGES[kind](v);
