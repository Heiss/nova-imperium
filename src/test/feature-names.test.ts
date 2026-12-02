// One name per feature (#582; owner, 2026-12-01): the menu, the heading, the
// Lexicanum, the legend of the settings and the mission take the name from
// its one constant, so a rename is one change. No code of the game writes a
// name again as a literal of its own (#601): a sentence or a link text of the
// Lexicanum that contains it is no such literal.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'svelte/compiler';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { HOLD_NAME, MARKET_NAME } from '../core/feature-names.ts';
import {
  roundHeading as holdHeading,
  roundSettings as holdSettings,
} from '../core/holding.ts';
import { lexiconPage as alliesPage } from '../core/lexicon/pages/allies.ts';
import { lexiconPage as marketPage } from '../core/lexicon/pages/market.ts';
import {
  roundHeading as marketHeading,
  roundSettings as marketSettings,
} from '../core/market.ts';
import { MISSION } from '../core/missions.ts';
import { clientViews } from '../client/views/market.ts';

describe('one name per feature (#582)', () => {
  it('names the marketplace in its menu, Lexicanum page, settings and legend', () => {
    expect(MARKET_NAME).toBe('Marktplatz');
    expect(clientViews[0]?.menu.label).toBe(MARKET_NAME);
    expect(marketPage.page.title).toBe(MARKET_NAME);
    expect(marketHeading).toBe(MARKET_NAME);
    for (const setting of marketSettings)
      if ('group' in setting && setting.group)
        expect(setting.group.legend).toBe(MARKET_NAME);
  });

  it('names „Wache stellen“ as a mission, a setting and in the Lexicanum', () => {
    expect(HOLD_NAME).toBe('Wache stellen');
    expect(MISSION.hold).toBe(HOLD_NAME);
    expect(holdHeading).toBe(HOLD_NAME);
    expect(holdSettings.find((s) => s.name === 'holdOn')?.label).toBe(
      HOLD_NAME,
    );
    expect(alliesPage.page.title).toBe(`${HOLD_NAME} und Verbandsangriff`);
  });
});

/** The names, in the one file that may write them. */
const NAMES = [MARKET_NAME, HOLD_NAME];
const HOME = 'core/feature-names.ts';

/** The string literals of TypeScript code (quotes and templates without `${}`). */
function tsLiterals(code: string): string[] {
  const out: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      out.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('x.ts', code, ts.ScriptTarget.Latest, true));
  return out;
}

/** The text a node of the Svelte syntax tree holds itself, if any. */
function ownText(n: Record<string, unknown>): string | undefined {
  if (n.type === 'Literal' && typeof n.value === 'string') return n.value;
  if (n.type === 'Text' && typeof n.data === 'string') return n.data.trim();
  if (n.type === 'TemplateElement')
    return String((n.value as { cooked: string }).cooked);
  return undefined;
}

/** The string literals of a Svelte component and the texts of its markup. */
function svelteLiterals(code: string): string[] {
  const out: string[] = [];
  const visit = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(visit);
    const n = node as Record<string, unknown>;
    const text = ownText(n);
    if (text !== undefined) out.push(text);
    for (const [key, child] of Object.entries(n))
      if (key !== 'parent') visit(child);
  };
  visit(parse(code, { modern: true }));
  return out;
}

/** The names written as a whole literal in the code of the game below src/. */
function retyped(): string[] {
  const src = path.resolve(import.meta.dirname, '..');
  return readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter(
      (f) =>
        /\.(ts|svelte)$/.test(f) &&
        !f.endsWith('.test.ts') &&
        !f.startsWith('test/') &&
        f !== HOME,
    )
    .flatMap((f) => {
      const code = readFileSync(path.join(src, f), 'utf8');
      const literals = f.endsWith('.svelte')
        ? svelteLiterals(code)
        : tsLiterals(code);
      return literals.filter((l) => NAMES.includes(l)).map((l) => `${f}: ${l}`);
    });
}

describe('no name written again (#601)', () => {
  it('finds a whole literal in quotes, a template, markup and an attribute', () => {
    expect(
      tsLiterals(
        "a('Marktplatz', \"Wache stellen\", `Marktplatz`, 'Der Marktplatz')",
      ),
    ).toEqual(['Marktplatz', 'Wache stellen', 'Marktplatz', 'Der Marktplatz']);
    expect(
      svelteLiterals(
        '<script>const a = \'Marktplatz\';</script><h2> Marktplatz </h2><b title="Wache stellen">x</b>',
      ),
    ).toEqual(expect.arrayContaining(['Marktplatz', 'Wache stellen']));
  });

  it('writes the names of the features only in core/feature-names.ts', () => {
    expect(retyped()).toEqual([]);
  });
});
