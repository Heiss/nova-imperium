// The differences the upgrade from the last release may have (#653, layer 2;
// owner, 2026-12-03): one file per entry in the folder `allowed/`, with the
// path, the kind (added, removed, changed), the reason and its sources (a
// commit, a line of the OKF or of the code, an issue comment). A difference
// without an entry fails the compare, and so does an entry that matches
// nothing; the folder is emptied at each release, because the tag the state
// is compared with moves then.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Allowed } from './diff.ts';

export interface Declared extends Allowed {
  /** Where the reason comes from: commits, lines of the OKF or of the code, comments of the issue; "untraceable" when there is none. */
  source: string[];
}

const KINDS: readonly string[] = ['added', 'removed', 'changed'];

/** The name of the file of an entry, without its extension: `added-accountwatch`. */
export const slugOf = (entry: Pick<Allowed, 'path' | 'kind'>): string =>
  `${entry.kind}-${entry.path
    .replace(/^\*\./, '')
    .replace(/\[\*\]/g, '-each')
    .replace(/\./g, '-')}`.toLowerCase();

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';

/** The fields of a file's JSON as an object, whatever else it holds. */
function fieldsOf(text: string): Record<string, unknown> {
  const found: unknown = JSON.parse(text);
  return typeof found === 'object' && found !== null && !Array.isArray(found)
    ? Object.fromEntries(Object.entries(found))
    : {};
}

/** The problem with the fields of a file, or null. */
function problemWith(fields: Record<string, unknown>): string | null {
  const named = Object.keys(fields).sort().join(',');
  if (named !== 'kind,path,reason,source')
    return `the fields are kind, path, reason and source, not ${named}.`;
  const { kind, path: where, reason, source } = fields;
  if (!isText(kind) || !KINDS.includes(kind))
    return `kind is one of ${KINDS.join(', ')}.`;
  if (!isText(where) || !isText(reason)) return 'path and reason are texts.';
  if (!Array.isArray(source) || source.length === 0 || !source.every(isText))
    return 'source is a list of texts, "untraceable" when there is none.';
  return null;
}

/** The entry of a file, or the problem with it. */
function entryOf(file: string, text: string): Declared {
  const fields = fieldsOf(text);
  const problem = problemWith(fields);
  if (problem) throw new Error(`${file}: ${problem}`);
  const entry = fields as unknown as Declared;
  if (`${slugOf(entry)}.json` !== file)
    throw new Error(
      `${file}: the file of this entry is ${slugOf(entry)}.json.`,
    );
  return entry;
}

/** Every entry of the folder, in the order of the file names. */
export function readDeclared(folder: string): Declared[] {
  return readdirSync(folder)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) =>
      entryOf(file, readFileSync(path.join(folder, file), 'utf8')),
    );
}

export const ALLOWED: readonly Declared[] = readDeclared(
  path.join(import.meta.dirname, 'allowed'),
);
