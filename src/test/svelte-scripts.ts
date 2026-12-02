// The code of the scripts of a Svelte component (#598). It comes from the
// syntax tree of the compiler, not from a pattern for the tags: a pattern
// misses `</script >` and other forms the compiler reads as a script's end,
// and CodeQL reports it as „Bad HTML filtering regexp“ (#634, #598). Used by
// html-sinks.ts and comment-paths.ts; src/test/no-script-regex.test.ts keeps
// the patterns out of the code.
import { parse } from 'svelte/compiler';

/** A script of a component in the syntax tree: where its code starts and ends. */
interface ScriptNode {
  content: { start: number; end: number };
}

/** The code of the instance script and of the module script of a component, without the tags. */
export function svelteScripts(code: string): string[] {
  const root = parse(code, { modern: true }) as unknown as {
    instance?: ScriptNode | null;
    module?: ScriptNode | null;
  };
  return [root.instance, root.module].flatMap((script) =>
    script ? [code.slice(script.content.start, script.content.end)] : [],
  );
}
