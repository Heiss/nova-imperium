// Characters no source file may hold literally (#618, Trojan Source): the
// bidirectional overrides, isolates and marks reorder what a reviewer reads,
// the zero-width, invisible and soft-hyphen characters and the separators
// hide what is there, the C1 controls do both. Where code needs one it
// writes the escape (`\u202e`). The same classes `clean()` drops from a text.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** The directories whose files are read. */
const SOURCE_DIRS = ['src', 'scripts', 'e2e', '.github'] as const;

const HIDDEN =
  /[\u0080-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060\u2066-\u2069\ufeff]/gu;

/** `U+XXXX` of a character. */
const code = (c: string): string =>
  'U+' + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0');

/** Every hidden character in a text, as `line:column U+XXXX`. */
export function hiddenIn(text: string): string[] {
  return text
    .split('\n')
    .flatMap((line, i) =>
      [...line.matchAll(HIDDEN)].map(
        (m) => `${i + 1}:${m.index + 1} ${code(m[0])}`,
      ),
    );
}

/** The files git tracks or would add (not ignored) below the source directories. */
function sourceFiles(root: string): string[] {
  return execFileSync(
    'git',
    [
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      '-z',
      '--',
      ...SOURCE_DIRS,
    ],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )
    .split('\0')
    .filter(Boolean);
}

/** The text of a file, or undefined for a binary one (a NUL byte). */
function textOf(root: string, file: string): string | undefined {
  const bytes = readFileSync(path.join(root, file));
  return bytes.includes(0) ? undefined : bytes.toString('utf8');
}

/** Every hidden character in the source files, as `file:line:column U+XXXX`. */
export function hiddenInSources(root: string): string[] {
  return sourceFiles(root).flatMap((file) => {
    const text = textOf(root, file);
    return text === undefined
      ? []
      : hiddenIn(text).map((hit) => `${file}:${hit}`);
  });
}
