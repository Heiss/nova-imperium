// Every literal `data-act` of the client has a handler (#582; owner,
// 2026-12-01): the dispatch ignores a click on a name nobody handles
// (dispatch.ts), so a typo or a removed handler fails here instead of
// silently in the game. Counted: `data-act="name"` in a component or a
// template string, and the quoted names inside `data-act={…}`; a name built
// at run time is the business of the test of its view. A selector that names
// an act (`[data-act=name]`, in code or a style sheet) names one that is
// handled or rendered.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assembleActs } from './assemble.ts';
import { CLIENT_FEATURES } from './index.gen.ts';
import { fakeCtx } from './test-ctx.ts';

/** A plain `data-act="name"`; a name with `${…}` is built at run time. */
const PLAIN = /data-act="([A-Za-z][\w-]*)"/g;
/** The expression of `data-act={…}`, without nested braces. */
const EXPRESSION = /data-act=\{([^{}]*)\}/g;
/** A quoted name in an expression, in single or double quotes. */
const QUOTED = /(['"])([A-Za-z][\w-]*)\1/g;
/** An operand of a comparison: a string the expression compares with, not one it yields. */
const COMPARED_BEFORE = /[=!]==?\s*$/;
const COMPARED_AFTER = /^\s*[=!]==?/;
/** The name in a selector of an act: `[data-act=name]`, also quoted. */
const SELECTOR = /\[data-act=(['"]?)([A-Za-z][\w-]*)\1\]/g;

/** The quoted names an expression can yield: every one that is not compared with. */
function yielded(expression: string): string[] {
  return [...expression.matchAll(QUOTED)]
    .filter(
      (m) =>
        !COMPARED_BEFORE.test(expression.slice(0, m.index)) &&
        !COMPARED_AFTER.test(expression.slice(m.index + m[0].length)),
    )
    .map((m) => m[2]!);
}

/** The names of acts the selectors in a text name. */
const selectedActs = (text: string): string[] =>
  [...text.matchAll(SELECTOR)].map((m) => m[2]!);

/** The literal names of `data-act` in a text. */
function literalActs(text: string): string[] {
  const names = [...text.matchAll(PLAIN)].map((m) => m[1]!);
  for (const [, expression] of text.matchAll(EXPRESSION))
    names.push(...yielded(expression!));
  return names;
}

const ROOT = 'src/client';

/** The components, scripts and style sheets of the client, without tests. */
const files = (): string[] =>
  readdirSync(ROOT, { recursive: true, withFileTypes: true })
    .filter(
      (e) =>
        e.isFile() &&
        /\.(svelte|ts|css)$/.test(e.name) &&
        !e.name.endsWith('.test.ts'),
    )
    .map((e) => path.join(e.parentPath, e.name).split(path.sep).join('/'));

beforeEach(() => {
  vi.stubGlobal('document', {
    addEventListener: vi.fn(),
    querySelector: () => null,
  });
  vi.stubGlobal('window', { addEventListener: vi.fn() });
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
  }));
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.stubGlobal('navigator', {});
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the data-act names of the client (#582)', () => {
  it('reads plain names and the quoted names of an expression, not built ones', () => {
    expect(
      literalActs(
        "<a data-act=\"nav\" data-x=\"y\"> <b data-act={on ? 'lexPanel' : 'lex'}> <i data-act={a.act}> <s data-act={k === 'b' ? 'build' : 'research'}> <q data-act={'logout'}> `<p data-act=\"${k}Go\">` <u data-act=\"closeModal\"> <v data-act={on && 'scan'}> <w data-act={a || 'recall'}> <x data-act={\"fleet\"}> <y data-act={'c' !== k ? \"jump\" : x}>",
      ),
    ).toEqual([
      'nav',
      'closeModal',
      'lexPanel',
      'lex',
      'build',
      'research',
      'logout',
      'scan',
      'recall',
      'fleet',
      'jump',
    ]);
  });

  it('reads the name of a selector of an act, bare or quoted', () => {
    expect(
      selectedActs(
        "q('[data-act=gscan]') [data-act='demolish'] [data-act=\"logout\"] [data-act] [data-act^=x]",
      ),
    ).toEqual(['gscan', 'demolish', 'logout']);
  });

  it('selects only acts that are handled or rendered', () => {
    const acts = assembleActs({}, CLIENT_FEATURES, fakeCtx());
    const texts = files().map((f) => [f, readFileSync(f, 'utf8')] as const);
    const rendered = new Set(texts.flatMap(([, text]) => literalActs(text)));
    const missing: string[] = [];
    let seen = 0;
    for (const [file, text] of texts)
      for (const name of selectedActs(text)) {
        seen++;
        if (!Object.hasOwn(acts, name) && !rendered.has(name))
          missing.push(
            `[data-act=${name}] in ${path.basename(file)} names no act`,
          );
      }
    expect(seen).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });

  it('has a handler for every literal name', () => {
    const acts = assembleActs({}, CLIENT_FEATURES, fakeCtx());
    const missing: string[] = [];
    let seen = 0;
    for (const file of files())
      for (const name of literalActs(readFileSync(file, 'utf8'))) {
        seen++;
        if (!Object.hasOwn(acts, name))
          missing.push(
            `data-act "${name}" in ${path.basename(file)} has no handler`,
          );
      }
    expect(seen).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });
});
