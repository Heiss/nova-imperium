// The rows of a query read into their type without a type assertion (#560):
// better-sqlite3 gives `unknown`, and a reader checks each field once, so a
// row that has not the shape of its query is an error at once, not a wrong
// value later.

/** An object whose fields are not known yet. */
export type Plain = Record<string, unknown>;

/** Whether a value is an object (not null, not a list). */
export const isPlain = (value: unknown): value is Plain =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The rows of a query, each read by `read`; `read` gives null for a row that is not of the shape. */
export function readRows<T>(
  rows: readonly unknown[],
  read: (row: Plain) => T | null,
): T[] {
  return rows.map((row) => {
    const read1 = isPlain(row) ? read(row) : null;
    if (read1 === null)
      throw new Error('A row of the database has not the shape of its query.');
    return read1;
  });
}
