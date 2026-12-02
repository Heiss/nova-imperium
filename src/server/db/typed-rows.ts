// The rows of a query read into their type without a type assertion (#560):
// better-sqlite3 gives `unknown`, and the shape of a query says once which
// field is a text and which a number, so a row that has not that shape is an
// error at once, not a wrong value later.

/** An object whose fields are not known yet. */
export type Plain = Record<string, unknown>;

/** The kinds of a field. */
interface Kinds {
  string: string;
  number: number;
}

/** The fields a row has, by name, and of which kind. */
export type Shape = Readonly<Record<string, keyof Kinds>>;

/** A row of that shape. */
export type Typed<S extends Shape> = { [K in keyof S]: Kinds[S[K]] };

/** Whether a value is an object (not null, not a list). */
export const isPlain = (value: unknown): value is Plain =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether `row` has every field of `shape`, of its kind. */
export const hasShape = <S extends Shape>(
  row: Plain,
  shape: S,
): row is Plain & Typed<S> =>
  Object.entries(shape).every(([name, kind]) => typeof row[name] === kind);

/** The rows of a query, each of `shape`; one that is not throws. */
export function readRows<S extends Shape>(
  rows: readonly unknown[],
  shape: S,
): Typed<S>[] {
  return rows.map((row) => {
    if (isPlain(row) && hasShape(row, shape)) return row;
    throw new Error('A row of the database has not the shape of its query.');
  });
}
