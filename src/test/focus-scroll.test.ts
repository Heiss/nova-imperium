// Every `.focus(` of the client either keeps the page where it is or is named
// here (#648): `focus()` scrolls the page to the element, so a focus put back
// by a render that lands late moved the page from its top to the old button,
// and the logo stayed hidden. A call passes `{ preventScroll: true }`, or the
// list below holds it with the reason the scroll is wanted. Read with the
// TypeScript parser (the script blocks of a Svelte component come from the
// Svelte compiler), so a comment or a string is never a call.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'svelte/compiler';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const CLIENT = path.resolve(import.meta.dirname, '../client');

/** What the user's own action moved the focus to: the target has to come into view. */
const MOVED_BY_THE_USER =
  'the focus moves to what the action of the user opened, closed or refused, which has to come into view';

/**
 * The calls that scroll on purpose, as `file`, with how many and why. The
 * list only shrinks: one more call fails, and so does one less until the
 * count here is lowered. A focus put back after a render does not belong
 * here (render.ts, vacation-lock.ts): it keeps the page where it is.
 */
const SCROLLS_ON_PURPOSE: Readonly<Record<string, [number, string]>> = {
  'features/galaxy.ts': [2, MOVED_BY_THE_USER],
  'features/guilds.ts': [2, MOVED_BY_THE_USER],
  'features/login.ts': [1, MOVED_BY_THE_USER],
  'features/report-problem.ts': [1, MOVED_BY_THE_USER],
  'features/round-archive.ts': [4, MOVED_BY_THE_USER],
  'features/social.ts': [1, MOVED_BY_THE_USER],
  'features/totp.ts': [1, MOVED_BY_THE_USER],
  'logic/admin-panels.svelte.ts': [1, MOVED_BY_THE_USER],
  'logic/presets.svelte.ts': [1, MOVED_BY_THE_USER],
  'views/AdminExplainPanel.svelte': [2, MOVED_BY_THE_USER],
  'views/ChatWindow.svelte': [3, MOVED_BY_THE_USER],
  'views/Galaxy.svelte': [1, MOVED_BY_THE_USER],
  'views/LexicanumPanel.svelte': [1, MOVED_BY_THE_USER],
  'views/LexicanumSearch.svelte': [1, MOVED_BY_THE_USER],
  'views/MessagesTabs.svelte': [1, MOVED_BY_THE_USER],
  'views/PmCompose.svelte': [1, MOVED_BY_THE_USER],
  'views/PmDialog.svelte': [1, MOVED_BY_THE_USER],
  'views/RoundRewind.svelte': [1, MOVED_BY_THE_USER],
  'views/lexicanum-nav.ts': [1, MOVED_BY_THE_USER],
};

/** The 1-based lines of the `.focus(…)` calls that do not pass `{ preventScroll: true }`. */
function scrolling(code: string): number[] {
  const file = ts.createSourceFile('x.ts', code, ts.ScriptTarget.Latest, true);
  const lines: number[] = [];
  const keeps = (call: ts.CallExpression): boolean => {
    const [options] = call.arguments;
    return (
      !!options &&
      ts.isObjectLiteralExpression(options) &&
      options.properties.some(
        (p) =>
          ts.isPropertyAssignment(p) &&
          p.name.getText(file) === 'preventScroll' &&
          p.initializer.kind === ts.SyntaxKind.TrueKeyword,
      )
    );
  };
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'focus' &&
      !keeps(node)
    )
      lines.push(
        file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
      );
    ts.forEachChild(node, visit);
  };
  visit(file);
  return lines;
}

/** A node of the Svelte syntax tree: ESTree in the script and in the expressions of the markup. */
type Node = { type?: string; start?: number; [key: string]: unknown };

/** An option of the call is `preventScroll: true`. */
const isPreventScroll = (p: Node): boolean => {
  const key = p.key as Node | undefined;
  const value = p.value as Node | undefined;
  return (
    p.type === 'Property' &&
    (key?.name === 'preventScroll' || key?.value === 'preventScroll') &&
    value?.type === 'Literal' &&
    value.value === true
  );
};

/** The call passes `{ preventScroll: true }` as its options. */
const keeps = (args: Node[]): boolean =>
  args[0]?.type === 'ObjectExpression' &&
  (args[0].properties as Node[]).some(isPreventScroll);

/** The node is a call of a method `focus` that scrolls. */
function scrollingCall(node: Node): boolean {
  const callee = node.callee as Node | undefined;
  return (
    node.type === 'CallExpression' &&
    callee?.type === 'MemberExpression' &&
    (callee.property as Node).name === 'focus' &&
    !callee.computed &&
    !keeps(node.arguments as Node[])
  );
}

/**
 * The 1-based lines of the `.focus(…)` calls of a component that do not pass
 * `{ preventScroll: true }`, in its script blocks and in the handlers of its
 * markup (`onclose={() => … .focus()}`), read from the tree the Svelte
 * compiler makes.
 */
function scrollingInComponent(code: string): number[] {
  const lines: number[] = [];
  const visit = (n: unknown): void => {
    if (Array.isArray(n)) return n.forEach(visit);
    if (!n || typeof n !== 'object') return;
    const node = n as Node;
    if (scrollingCall(node))
      lines.push(code.slice(0, node.start).split('\n').length);
    for (const [key, child] of Object.entries(node))
      if (key !== 'parent') visit(child);
  };
  visit(parse(code, { modern: true }));
  return lines.sort((a, b) => a - b);
}

/** The lines of the scrolling calls of a file, by its kind. */
const scrollingIn = (name: string, code: string): number[] =>
  name.endsWith('.svelte') ? scrollingInComponent(code) : scrolling(code);

describe('the focus() calls of the client (#648)', () => {
  it('finds a call without { preventScroll: true }, however it is written', () => {
    const code = [
      'a.focus();',
      'b?.focus({ preventScroll: true });',
      'c.focus({ preventScroll: false });',
      'd.focus({ ...options });',
      'document.getElementById(id)?.focus();',
      "const s = 'e.focus()'; // f.focus()",
      'g.focus({ preventScroll: true, focusVisible: true });',
      'focus();',
    ].join('\n');
    expect(scrolling(code)).toEqual([1, 3, 4, 5]);
  });

  it('reads the script and the handlers of a component, whatever the end tag looks like', () => {
    const code = [
      '<script lang="ts">',
      'a.focus();',
      'b.focus({ preventScroll: true });',
      '</script >',
      '<p>c.focus()</p>',
      '<dialog onclose={() => d?.focus()} onclick={() => e.focus({ preventScroll: true })}></dialog>',
    ].join('\n');
    expect(scrollingIn('x.svelte', code)).toEqual([2, 6]);
  });

  it('scrolls only where the list says so, and keeps the page everywhere else', () => {
    const found: Record<string, number> = {};
    for (const f of readdirSync(CLIENT, {
      recursive: true,
      encoding: 'utf8',
    })) {
      if (!/\.(ts|svelte)$/.test(f) || f.endsWith('.test.ts')) continue;
      const code = readFileSync(path.join(CLIENT, f), 'utf8');
      // Parsed only when the text can hold a call: fast.
      if (!code.includes('focus(')) continue;
      const calls = scrollingIn(f, code).length;
      if (calls) found[f.split(path.sep).join('/')] = calls;
    }
    const allowed = Object.fromEntries(
      Object.entries(SCROLLS_ON_PURPOSE).map(([f, [n]]) => [f, n]),
    );
    expect(found).toEqual(allowed);
  });
});
