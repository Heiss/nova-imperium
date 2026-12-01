// The grimdark naming (#94): no display text of the game shows a classic
// name that the naming replaces, neither in the catalog nor in the
// interface, the server messages or the icons.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'svelte/compiler';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { BUILD, DEF, MISSION, RES, SHIPS } from '../core/catalog.ts';
import { text } from '../core/text.ts';
import { CLASSIC, classicIn, NAMES, renamed, says } from './naming.ts';

const ROOT = path.resolve(import.meta.dirname, '..');

/** The source files of the game, without tests, test helpers and version 1. */
function sources(dir: string, ext: RegExp): string[] {
  return readdirSync(path.join(ROOT, dir), {
    recursive: true,
    encoding: 'utf8',
  })
    .filter((f) => ext.test(f) && !/\.test\.ts$/.test(f))
    .map((f) => path.join(dir, f))
    .filter((f) => !f.endsWith('test-helpers.ts'));
}

/** String literals and template texts of TypeScript code, read by its parser. */
function literals(code: string): string[] {
  const out: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node))
      out.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('x.ts', code, ts.ScriptTarget.Latest, true));
  return out;
}

/**
 * What a Svelte component shows, read by the Svelte parser: the text and
 * attribute nodes of its markup and the string literals of its scripts and
 * markup expressions. Comments and styles are not read.
 */
function svelte(code: string): string[] {
  const out: string[] = [];
  const visit = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(visit);
    const n = node as Record<string, unknown>;
    out.push(...shown(n));
    for (const [key, child] of Object.entries(n))
      if (!SKIP.has(key)) visit(child);
  };
  const ast = parse(code, { modern: true });
  visit([ast.fragment, ast.instance, ast.module]);
  return out;
}

/** The text a node of the Svelte syntax tree shows itself. */
function shown(n: Record<string, unknown>): string[] {
  if (n.type === 'Text') return [String(n.data)];
  if (n.type === 'Literal' && typeof n.value === 'string') return [n.value];
  if (n.type === 'TemplateElement')
    return [(n.value as { cooked: string }).cooked];
  return [];
}
const SKIP = new Set(['parent', 'leadingComments', 'trailingComments', 'css']);

/**
 * Classic words a file may still say, and why: the migration of #578 gives
 * the spy reports stored before the rename their participants by their
 * classic title; the
 * attack event of the guild chat is the owner's own text („⚔ Angriff auf
 * [1:27:11] (Vex → Lea), Ankunft 20:15“, owner, 2026-11-15, #169).
 */
const ALLOWED: readonly string[] = [
  'server/db/migrations/578/migrations.ts: Spionageaktivität',
  'core/chat-events/attack.ts: Angriff auf',
];

/** Every classic word in `texts`, as „file: word“. */
const found = (file: string, texts: string[]): string[] =>
  texts.flatMap((t) => classicIn(t).map((w) => `${file}: ${w}`));

type Kind = 'ts' | 'svelte' | 'asset';

/** Every file the scan reads, with how it is read. */
const SCANNED: [string, Kind][] = [
  ...(['client', 'server', 'core', 'features'] as const).flatMap((dir) =>
    sources(dir, /\.ts$/).map((f): [string, Kind] => [f, 'ts']),
  ),
  ...sources('client', /\.svelte$/).map((f): [string, Kind] => [f, 'svelte']),
  ...sources('client', /\.(svg|html)$/).map((f): [string, Kind] => [
    f,
    'asset',
  ]),
];

/** The group of a file: its folder, down to two levels (the feature folders as one). */
const groupOf = (file: string): string =>
  path
    .dirname(file)
    .split(path.sep)
    .slice(0, file.startsWith(`features${path.sep}`) ? 1 : 2)
    .join('/');

const GROUPS: [string, [string, Kind][]][] = [];
for (const entry of SCANNED) {
  const group = GROUPS.find(([name]) => name === groupOf(entry[0]));
  if (group) group[1].push(entry);
  else GROUPS.push([groupOf(entry[0]), [entry]]);
}

const CATALOG = { ...BUILD, ...RES, ...SHIPS, ...DEF };
/** The display texts of every catalog entry (#113). */
const TEXTS = Object.keys(CATALOG).map((k) => [k, text(k)!] as const);

describe('grimdark naming (#94)', () => {
  it('finds a classic word as a word or the start of a compound only', () => {
    expect(says('Der Kreuzer feuert.', 'Kreuzer')).toBe(true);
    expect(says('Ein Deuteriumvorrat.', 'Deuterium')).toBe(true);
    expect(says('Der Jagdkreuzer feuert.', 'Kreuzer')).toBe(false);
    expect(says('Psikristall', 'Kristall')).toBe(false);
    expect(says('Adamant-Panzerung', 'Panzerung')).toBe(false);
    expect(classicIn('Metall und Sonde')).toEqual(['Metall', 'Sonde']);
  });

  it('renames the classic names of version 1, the longest first', () => {
    expect(renamed('Raumschiffwerft (Stufe 5)')).toBe(
      'Orbitale Schiffsschmiede (Stufe 5)',
    );
    expect(renamed('Schlachtkreuzer und Kreuzer')).toBe(
      'Jagdkreuzer und Fregatte',
    );
    expect(renamed('Kreuzers')).toBe('Kreuzers');
  });

  it('shows no classic name in a name, short or long text of the catalog', () => {
    const hits = TEXTS.flatMap(([k, d]) =>
      found(k, [d.n, d.ab, d.ds, d.lt ?? '']),
    );
    expect(hits).toEqual([]);
    expect(found('MISSION', Object.values(MISSION))).toEqual([]);
  });

  it('keeps every abbreviation unique', () => {
    const abs = TEXTS.map(([, d]) => d.ab);
    expect(new Set(abs).size).toBe(abs.length);
    expect(Object.keys(NAMES).sort()).toEqual(Object.keys(CATALOG).sort());
  });

  it('scans every source file of the interface, the server and the icons, each in exactly one group', () => {
    expect(SCANNED.filter(([, kind]) => kind === 'ts').length).toBeGreaterThan(
      50,
    );
    expect(
      GROUPS.flatMap(([, members]) => members.map(([f]) => f)).sort(),
    ).toEqual(SCANNED.map(([f]) => f).sort());
    const names = new Set(GROUPS.map(([name]) => name));
    for (const a of ALLOWED)
      expect(names, a).toContain(groupOf(a.split(': ')[0]!));
  });

  // The scan parses every file, which takes seconds on a slow runner: one test
  // per group of folders, so that each stays far below the limit of a test.
  it.each(GROUPS)(
    'shows no classic name in the interface, the server messages or the icons in %s',
    (name, files) => {
      const hits = files.flatMap(([f, kind]) => {
        const code = readFileSync(path.join(ROOT, f), 'utf8');
        return found(
          f,
          kind === 'ts'
            ? literals(code)
            : kind === 'svelte'
              ? svelte(code)
              : [code],
        );
      });
      expect(hits.filter((h) => !ALLOWED.includes(h))).toEqual([]);
      // Each allowed word is still needed; remove it once it is not.
      expect(
        ALLOWED.filter(
          (a) => groupOf(a.split(': ')[0]!) === name && !hits.includes(a),
        ),
      ).toEqual([]);
    },
  );

  it('notices a classic name in the interface (self-test)', () => {
    expect(
      found('x.ts', literals("const a = 'Nicht genug Rohstoffe.';")),
    ).toEqual(['x.ts: Nicht genug Rohstoffe']);
    expect(found('x.ts', literals('// Metallmine\nconst b = 1;'))).toEqual([]);
    expect(
      found('x.ts', literals('/* Labor */ const c = `${1} Sonde`; // Werft')),
    ).toEqual(['x.ts: Sonde']);
    expect(
      found('X.svelte', svelte('<script>const n = 1;</script><p>Werft</p>')),
    ).toEqual(['X.svelte: Werft']);
    // Text, attributes, script and markup literals count; comments and
    // styles do not, as the Svelte parser reads them.
    const component = [
      '<script>// Metallmine\n/* Labor */ const a = `x${1}Sonde`;</script>',
      '<script context="module">const b = "Satellit";</script>',
      '<style>p::after { content: "Werft"; }</style>',
      '<!-- Kreuzer --><p title="Bomber">{a ? "Kristall" : b}</p>',
    ].join('');
    expect(found('Y.svelte', svelte(component)).sort()).toEqual(
      [
        'Y.svelte: Bomber',
        'Y.svelte: Kristall',
        'Y.svelte: Satellit',
        'Y.svelte: Sonde',
      ].sort(),
    );
    expect(Object.keys(CLASSIC)).toContain('Labor');
  });
});
