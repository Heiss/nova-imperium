// The grimdark naming of issue #94 as test data: the tables of
// okf/features/naming.md, decided by the owner on 2026-11-12. The tests
// compare the catalog of version 1 with this one through these tables, and
// check that no display text shows a classic name any more.

/**
 * Catalog key → classic name, new name and new abbreviation. An entry that
 * the original game did not have (the Handelsposten, #171; the Auspex-
 * Kartographie, #190) has no classic name (missing or null).
 */
export const NAMES: Readonly<
  Record<string, { classic?: string | null; name: string; ab: string }>
> = {
  metal: { classic: 'Metallmine', name: 'Adamant-Tiefbohrung', ab: 'AT' },
  crystal: {
    classic: 'Kristallmine',
    name: 'Psikristall-Steinbruch',
    ab: 'PS',
  },
  deut: {
    classic: 'Deuteriumsynthetisierer',
    name: 'Promethium-Raffinerie',
    ab: 'PR',
  },
  solar: { classic: 'Solarkraftwerk', name: 'Sonnenkathedrale', ab: 'SK' },
  fusion: { classic: 'Fusionskraftwerk', name: 'Fusionssanktum', ab: 'FS' },
  robot: { classic: 'Roboterfabrik', name: 'Servitorenschmiede', ab: 'SF' },
  nanite: { classic: 'Nanitenfabrik', name: 'Machina-Schwarmhalle', ab: 'MS' },
  terraformer: { classic: 'Terraformer', name: 'Weltenschmiede', ab: 'WE' },
  yard: {
    classic: 'Raumschiffwerft',
    name: 'Orbitale Schiffsschmiede',
    ab: 'OS',
  },
  lab: { classic: 'Forschungslabor', name: 'Scholarium', ab: 'SC' },
  smetal: { classic: 'Metallspeicher', name: 'Adamant-Gewölbe', ab: 'AG' },
  scrystal: {
    classic: 'Kristallspeicher',
    name: 'Psikristall-Reliquiar',
    ab: 'RQ',
  },
  sdeut: { classic: 'Deuteriumtank', name: 'Promethium-Zisterne', ab: 'PZ' },
  // #53: the name decided by the owner (2026-11-13), the abbreviation [V].
  moonbase: { classic: 'Mondbasis', name: 'Mondzitadelle', ab: 'MZ' },
  // #53: the name decided by the owner (2026-11-13), the abbreviation [V].
  phalanx: { classic: 'Sensorphalanx', name: 'Auspex-Phalanx', ab: 'PX' },
  // #54: the names of the table above [V] (okf/features/missiles.md), the
  // abbreviations [V].
  silo: { classic: 'Raketensilo', name: 'Raketenkrypta', ab: 'RK' },
  // #53, #230: the name decided by the owner (2026-11-13), the abbreviation [V].
  jumpgate: { classic: 'Sprungtor', name: 'Warp-Tor', ab: 'WR' },
  // #171: a new building, named by the owner (2026-11-17); the abbreviation [V].
  market: { name: 'Handelsposten', ab: 'HP' },
  energy: { classic: 'Energietechnik', name: 'Machina-Energetik', ab: 'ME' },
  laser: { classic: 'Lasertechnik', name: 'Lichtlanzen-Lehre', ab: 'LZ' },
  comb: {
    classic: 'Verbrennungstriebwerk',
    name: 'Promethium-Brennkammer',
    ab: 'PB',
  },
  impulse: {
    classic: 'Impulstriebwerk',
    name: 'Plasma-Impulsantrieb',
    ab: 'PI',
  },
  hyper: { classic: 'Hyperraumtechnik', name: 'Warp-Theorie', ab: 'WT' },
  hdrive: { classic: 'Hyperraumantrieb', name: 'Warp-Antrieb', ab: 'WA' },
  spy: { classic: 'Spionagetechnik', name: 'Auspex-Lehre', ab: 'AU' },
  computer: {
    classic: 'Computertechnik',
    name: 'Kogitator-Doktrin',
    ab: 'KD',
  },
  weapons: { classic: 'Waffentechnik', name: 'Waffensegnung', ab: 'WS' },
  shield: { classic: 'Schildtechnik', name: 'Refraktionsfelder', ab: 'RE' },
  armor: {
    classic: 'Raumschiffpanzerung',
    name: 'Adamant-Panzerung',
    ab: 'AP',
  },
  ion: { classic: 'Ionentechnik', name: 'Ionen-Lehre', ab: 'IL' },
  plasma: { classic: 'Plasmatechnik', name: 'Plasma-Lehre', ab: 'PL' },
  graviton: {
    classic: 'Gravitonforschung',
    name: 'Gravitonen-Mysterium',
    ab: 'GM',
  },
  ifn: {
    classic: 'Intergalaktisches Forschungsnetzwerk',
    name: 'Sternennetz der Gelehrten',
    ab: 'SN',
  },
  sc: { classic: 'Kleiner Transporter', name: 'Frachtläufer', ab: 'FL' },
  lc: { classic: 'Großer Transporter', name: 'Lastbarke', ab: 'LB' },
  colony: { classic: 'Kolonialschiff', name: 'Kolonistenarche', ab: 'KA' },
  // #45: the name decided by the owner (2026-11-13), the abbreviation [V].
  recycler: { classic: 'Recycler', name: 'Bergungsbarke', ab: 'BG' },
  lf: { classic: 'Leichter Jäger', name: 'Abfangjäger', ab: 'AJ' },
  hf: { classic: 'Schwerer Jäger', name: 'Sturmjäger', ab: 'SJ' },
  cr: { classic: 'Kreuzer', name: 'Fregatte', ab: 'FR' },
  bs: { classic: 'Schlachtschiff', name: 'Kathedralschiff', ab: 'KS' },
  bc: { classic: 'Schlachtkreuzer', name: 'Jagdkreuzer', ab: 'JK' },
  dr: { classic: 'Zerstörer', name: 'Vernichter', ab: 'VN' },
  bb: { classic: 'Bomber', name: 'Belagerungsbomber', ab: 'BB' },
  dstar: { classic: 'Todesstern', name: 'Weltenbrecher', ab: 'WB' },
  probe: { classic: 'Spionagesonde', name: 'Spähschädel', ab: 'SP' },
  sonarship: { classic: null, name: 'Auspex-Sondenschiff', ab: 'AX' },
  sat: { classic: 'Solarsatellit', name: 'Sonnenreliquiar', ab: 'SR' },
  rl: { classic: 'Raketenwerfer', name: 'Raketenbatterie', ab: 'RB' },
  ll: { classic: 'Leichtes Lasergeschütz', name: 'Lichtlanze', ab: 'LI' },
  hl: {
    classic: 'Schweres Lasergeschütz',
    name: 'Schwere Lichtlanze',
    ab: 'SL',
  },
  gauss: { classic: 'Gaußkanone', name: 'Massebeschleuniger', ab: 'MB' },
  ionc: { classic: 'Ionengeschütz', name: 'Ionenlanze', ab: 'IN' },
  pt: { classic: 'Plasmawerfer', name: 'Plasmabatterie', ab: 'PA' },
  ssd: { classic: 'Kleine Schildkuppel', name: 'Kleiner Schutzdom', ab: 'SD' },
  lsd: { classic: 'Große Schildkuppel', name: 'Großer Schutzdom', ab: 'GD' },
  // #190: the name decided by the owner (2026-11-14), the abbreviation [V];
  // an own extension without a classic name.
  carto: { classic: null, name: 'Auspex-Kartographie', ab: 'AK' },
  // #93: the name of the package order (okf/features/naming.md), the
  // abbreviation [V].
  expo: {
    classic: 'Expeditionstechnik',
    name: 'Kreuzzugs-Kartografie',
    ab: 'KK',
  },
  // #237: the name of the issue (owner, 2026-11-17, D2); the abbreviation [V];
  // an own extension without a classic name.
  colonial: { classic: null, name: 'Kolonialverwaltung', ab: 'KV' },
  // #747: the names are [V] of the builder.
  sonar: { classic: null, name: 'Auspex-Sondierung', ab: 'AS' },
  // #54: the Abfangrakete keeps its classic name (naming table, [V]).
  abm: { classic: 'Abfangrakete', name: 'Abfangrakete', ab: 'AR' },
  ipm: { classic: 'Interplanetarrakete', name: 'Orbitalrakete', ab: 'OR' },
};

/** Resources: Energie stays. */
export const RESOURCES: Readonly<Record<string, string>> = {
  Metall: 'Adamant',
  Kristall: 'Psikristall',
  Deuterium: 'Promethium',
};

/** Display texts of the missions; the stored ids are the keys. */
export const MISSIONS = {
  attack: { classic: 'Angreifen', name: 'Sturmangriff' },
  transport: { classic: 'Transport', name: 'Versorgungsflug' },
  spy: { classic: 'Spionage', name: 'Auspex-Erkundung' },
  colonize: { classic: 'Kolonisieren', name: 'Landnahme' },
  deploy: { classic: 'Stationieren', name: 'Verlegung' },
  harvest: { classic: 'Abbauen', name: 'Bergung' },
  // #55: „Wache stellen“ (owner, 2026-11-17), not „Wacht halten“ of #94.
  hold: { classic: 'Halten', name: 'Wache stellen' },
  moonbreak: { classic: 'Zerstören', name: 'Mondbruch' },
  // #190: the name proposed in the issue [V]; no classic mission.
  survey: { classic: null, name: 'Vermessung' },
  // #54: the name of the issue's interface, kept by the naming [V].
  missile: { classic: 'Raketenangriff', name: 'Raketenangriff' },
  // #93: the name of the issue's interface, kept by the naming [V].
  expedition: { classic: 'Expedition', name: 'Expedition' },
  // #747: an own mission without a classic name; the name is [V] of the builder.
  sonar: { classic: null, name: 'Auspex-Sondenschiff stationieren' },
} as const;

/**
 * The classic word of an entry with the name that replaces it. An entry
 * without a classic name (missing or null: #171, #190) or one whose name the
 * naming keeps (the Abfangrakete, #54) has no classic word to look for.
 */
const classicPairs = (x: {
  classic?: string | null;
  name: string;
}): { classic: string; name: string }[] =>
  x.classic && x.classic !== x.name
    ? [{ classic: x.classic, name: x.name }]
    : [];

/**
 * Classic words no display text may show any more: the names and
 * resources above, plus the short forms the interface used for them
 * („Werft“, „Labor“, „Sonde“ …). Each maps to what replaces it.
 */
export const CLASSIC: Readonly<Record<string, string>> = {
  ...RESOURCES,
  ...Object.fromEntries(
    Object.values(NAMES).flatMap((x) =>
      classicPairs(x).map(({ classic, name }) => [classic, name]),
    ),
  ),
  Werft: 'Schiffsschmiede',
  Labor: 'Scholarium',
  Hyperraum: 'Warp',
  Forschungsnetzwerk: 'Sternennetz der Gelehrten',
  Transporter: 'Frachtläufer, Lastbarke',
  Sonde: 'Spähschädel',
  Satellit: 'Sonnenreliquiar',
  Lasergeschütz: 'Lichtlanze',
  Schildkuppel: 'Schutzdom',
  Spionagebericht: 'Auspex-Bericht',
  // „Trümmerfeld“ is no classic word any more: the owner chose it for #45
  // (2026-11-13) instead of „Wrackfeld“ of the table of #94. „Recycler“
  // (from NAMES above) and „Abbauen“ may not show (owner, 2026-11-14).
  Abbauen: 'Bergung',
  Allianz: 'Gilde',
  'Nicht genug Rohstoffe': 'Der Zehnte reicht nicht aus.',
  'Voraussetzungen fehlen': 'Das Wissen ist noch verschlossen.',
  'Flotte zurückgekehrt': 'Die Flotte kehrt heim.',
  'Ausbau abgeschlossen': 'Das Werk ist vollbracht',
  'Angriff auf': 'Feindkontakt! … wird von … angegriffen',
  Spionageaktivität: 'Auspex-Aktivität',
  Spionageabwehr: 'Auspex-Abwehr',
};

/**
 * Whether `text` says `word` as a word or at the start of a compound
 * („Deuteriumvorrat“), case-sensitive. A new name that ends in the classic
 * one in lower case („Jagdkreuzer“, „Psikristall“) is not a match.
 */
export const says = (text: string, word: string): boolean =>
  new RegExp(`(?<![\\p{L}-])${word}`, 'u').test(text);

/** The classic words that `text` says. */
export const classicIn = (text: string): string[] =>
  Object.keys(CLASSIC).filter((w) => says(text, w));

/**
 * `text` of version 1 with every classic catalog name replaced by its new
 * name, the longest first („Schlachtkreuzer“ before „Kreuzer“).
 */
export function renamed(text: string): string {
  const pairs = Object.values(NAMES).flatMap(classicPairs);
  pairs.sort((a, b) => b.classic.length - a.classic.length);
  let out = text;
  for (const { classic, name } of pairs)
    out = out.replace(
      new RegExp(`(?<![\\p{L}-])${classic}(?!\\p{L})`, 'gu'),
      name,
    );
  return out;
}
