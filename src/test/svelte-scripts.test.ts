// The code of the scripts of a component (#598): from the syntax tree of the
// compiler, never from a pattern for the tags (CodeQL: „Bad HTML filtering
// regexp“): `</script >` and the other forms a pattern misses are scripts too.
import { describe, expect, it } from 'vitest';
import { svelteScripts } from './svelte-scripts.ts';

describe('svelteScripts (#598)', () => {
  it('reads the instance script and the module script of a component', () => {
    expect(
      svelteScripts(
        '<script module>const m = 1;</script>\n<script lang="ts">const i = 2;</script>\n<p>x</p>',
      ),
    ).toEqual(['const i = 2;', 'const m = 1;']);
  });

  it.each([
    ['an end tag with a space', '<script>const a = 1;</script >'],
    [
      'an end tag with a tab and a line break',
      '<script>const a = 1;</script\t\n>',
    ],
    [
      'an attribute with a closing angle bracket',
      '<script lang="ts" data-x=">">const a = 1;</script>',
    ],
  ])('reads a script with %s', (_what, code) => {
    expect(svelteScripts(`${code}<p>x</p>`)).toEqual(['const a = 1;']);
  });

  it('finds no script in markup that only talks about one', () => {
    expect(
      svelteScripts('<p>{"<script>x</script>"}</p><!-- <script>y</script> -->'),
    ).toEqual([]);
    expect(svelteScripts('')).toEqual([]);
    expect(svelteScripts('<p>no script</p>')).toEqual([]);
  });

  it('keeps the text of a script exactly, comments included', () => {
    expect(svelteScripts('<script>\n  // src/a.ts\n</script>')).toEqual([
      '\n  // src/a.ts\n',
    ]);
  });
});
