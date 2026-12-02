// Where the code writes HTML into the page, and that a name is escaped
// there (#623). The sinks are listed in html-sinks.json: a new one fails
// here and in the ESLint rule, one that is gone fails here, so the list can
// only shrink.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { VIEWS } from '../client/views/index.ts';
import { sinksByFile, svelteSinks, tsSinks } from './html-sinks.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');

interface Entry {
  sinks: string[];
  why: string;
}
const LIST: Record<string, Entry> = JSON.parse(
  readFileSync(path.join(ROOT, 'html-sinks.json'), 'utf8'),
);

describe('the sinks of HTML (#623)', () => {
  it('reads assignments, calls and tags, and nothing that only looks like one', () => {
    expect(
      tsSinks(
        [
          'a.innerHTML = x; b["outerHTML"] += y; c.insertAdjacentHTML("a", z);',
          'document.write(q); document.writeln(q); r.createContextualFragment(s);',
          'const t = el.innerHTML; u.innerText = v; w.textContent = x;',
          'const s = "a.innerHTML = 1"; // e.innerHTML = 2',
          'foo.write(a); other.innerHTMLx = 1; x.innerHTML;',
        ].join('\n'),
      ),
    ).toEqual([
      'innerHTML',
      'outerHTML',
      'insertAdjacentHTML',
      'document.write',
      'document.writeln',
      'createContextualFragment',
    ]);
    expect(
      svelteSinks(
        '<script lang="ts">el.innerHTML = a;</script><p>{@html page.html}</p>{#if x}{@html GLYPH[k]}{/if}',
      ),
    ).toEqual(['{@html page.html}', '{@html GLYPH[k]}', 'innerHTML']);
  });

  it('take the code of a component from its syntax tree, so a script tag the regular expression missed is read (CodeQL, #634)', () => {
    // A closing tag with a space is a script to the compiler; a pattern for
    // `</script>` missed it and with it the sink.
    expect(
      svelteSinks(
        '<script lang="ts">\n  el.innerHTML = a;\n</script >\n<p>x</p>',
      ),
    ).toEqual(['innerHTML']);
    // Both scripts of a component, the one of the module too.
    expect(
      svelteSinks(
        '<script module>\n  const a = document.createElement("i"); a.outerHTML = "x";\n</script>\n<script>\n  y.innerHTML = 2;\n</script>',
      ).sort(),
    ).toEqual(['innerHTML', 'outerHTML']);
    // No script tag in the text of a comment or a string counts.
    expect(
      svelteSinks(
        '<!-- <script>el.innerHTML = a;</script> --><p>{"<script>x.innerHTML = 1</script>"}</p>',
      ),
    ).toEqual([]);
  });

  it('read `<SCRIPT>` as the compiler does: no script of the component, so no code sink, but its {@html} stays seen', () => {
    // Svelte takes the upper-case tag for an element, not for a script: no
    // code runs from it, and the tags of the template inside it still count.
    expect(
      svelteSinks(
        '<SCRIPT lang="ts">el.innerHTML = a;</SCRIPT><p>{@html page.html}</p>',
      ),
    ).toEqual(['{@html page.html}']);
  });

  it('are exactly the ones html-sinks.json lists, with a reason each', () => {
    const found = sinksByFile(ROOT);
    const listed = Object.fromEntries(
      Object.entries(LIST).map(([file, e]) => [file, e.sinks]),
    );
    expect(found).toEqual(listed);
    for (const [file, e] of Object.entries(LIST))
      expect(e.why.length, file).toBeGreaterThan(20);
  });

  it('keeps no view that is a string: a component escapes by itself', () => {
    // A string view needs a test of its own here that renders it with a name
    // like `<img src=x onerror=alert(1)>` and finds no element of it.
    expect(Object.keys(VIEWS)).toEqual([]);
  });
});
