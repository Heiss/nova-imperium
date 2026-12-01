// Every literal `data-act` of the client has a handler (#582; owner,
// 2026-12-01): the dispatch ignores a click on a name nobody handles
// (dispatch.ts), so a typo or a removed handler fails here instead of
// silently in the game. Counted: `data-act="name"` in a component or a
// template string, and the quoted names inside `data-act={…}`; a name built
// at run time is the business of the test of its view.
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
/**
 * A quoted name the expression yields: the whole expression, or a branch of
 * a condition (after `?` or `:`), not a string it compares with.
 */
const QUOTED = /(?:^|[?:])\s*'([A-Za-z][\w-]*)'/g;

/** The literal names of `data-act` in a text. */
function literalActs(text: string): string[] {
  const names = [...text.matchAll(PLAIN)].map((m) => m[1]!);
  for (const [, expression] of text.matchAll(EXPRESSION))
    names.push(...[...expression!.matchAll(QUOTED)].map((m) => m[1]!));
  return names;
}

const ROOT = 'src/client';

/** The components and scripts of the client, without tests. */
const files = (): string[] =>
  readdirSync(ROOT, { recursive: true, withFileTypes: true })
    .filter(
      (e) =>
        e.isFile() &&
        (e.name.endsWith('.svelte') || e.name.endsWith('.ts')) &&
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
        "<a data-act=\"nav\" data-x=\"y\"> <b data-act={on ? 'lexPanel' : 'lex'}> <i data-act={a.act}> <s data-act={k === 'b' ? 'build' : 'research'}> <q data-act={'logout'}> `<p data-act=\"${k}Go\">` <u data-act=\"closeModal\">",
      ),
    ).toEqual([
      'nav',
      'closeModal',
      'lexPanel',
      'lex',
      'build',
      'research',
      'logout',
    ]);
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
