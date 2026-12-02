// The rows of a query read into their type without a type assertion (#560):
// better-sqlite3 gives `unknown`, and the shape of a query says once which
// field is a text, a number, may be NULL, or is one of a few words, so a row
// that has not that shape is an error at once, not a wrong value later.

/** An object whose fields are not known yet. */
export type Plain = Record<string, unknown>;

/** The kinds of a field; a list of words is a text that is one of them. */
interface Kinds {
  string: string;
  number: number;
  'string?': string | null;
  'number?': number | null;
}

/** What a field of a row is: a kind, or the words it is one of. */
type Kind = keyof Kinds | readonly string[];

/** The fields a row has, by name, and of which kind. */
export type Shape = Readonly<Record<string, Kind>>;

/** The type of a field of that kind. */
type Of<K extends Kind> = K extends readonly string[]
  ? K[number]
  : K extends keyof Kinds
    ? Kinds[K]
    : never;

/** A row of that shape. */
export type Typed<S extends Shape> = { [K in keyof S]: Of<S[K]> };

/** Whether a value is an object (not null, not a list). */
export const isPlain = (value: unknown): value is Plain =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const KIND_OF: Record<keyof Kinds, (value: unknown) => boolean> = {
  string: (value) => typeof value === 'string',
  number: (value) => typeof value === 'number',
  'string?': (value) => value === null || typeof value === 'string',
  'number?': (value) => value === null || typeof value === 'number',
};

const isOfKind = (value: unknown, kind: Kind): boolean =>
  typeof kind === 'string'
    ? KIND_OF[kind](value)
    : typeof value === 'string' && kind.includes(value);

/** Whether `row` has every field of `shape`, of its kind. */
export const hasShape = <S extends Shape>(
  record: Plain,
  shape: S,
): record is Plain & Typed<S> =>
  Object.entries(shape).every(([name, kind]) => isOfKind(record[name], kind));

/** One row of `shape`, or undefined when there is none (what `get` gives); a row of another shape throws. */
export function readRow<S extends Shape>(
  record: unknown,
  shape: S,
): Typed<S> | undefined {
  if (record === undefined) return undefined;
  if (isPlain(record) && hasShape(record, shape)) return record;
  throw new Error('A row of the database has not the shape of its query.');
}

/** The one row of a query that always gives one (a count); no row or another shape throws. */
export function readOne<S extends Shape>(record: unknown, shape: S): Typed<S> {
  const read = readRow(record, shape);
  if (read === undefined)
    throw new Error('A query that gives a row gave none.');
  return read;
}

/** The rows of a query, each of `shape`; one that is not throws. */
export function readRows<S extends Shape>(
  rows: readonly unknown[],
  shape: S,
): Typed<S>[] {
  return rows.map((record) => {
    if (isPlain(record) && hasShape(record, shape)) return record;
    throw new Error('A row of the database has not the shape of its query.');
  });
}

/** The object a text of JSON holds (a detail stored by the code itself); anything else throws. */
export function parsePlain(text: string): Plain {
  const value: unknown = JSON.parse(text);
  if (isPlain(value)) return value;
  throw new Error('A stored text holds no object.');
}
