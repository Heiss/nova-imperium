// Writes src/core/power-table.ts (#556, 6): the powers of the bases the rules
// raise to a whole level, from Math.pow of the Node that runs the server
// (.node-version; the image is node:<that version>-slim). Math.pow differs
// in the last bit between engines and between versions of V8 (Node 22 gives
// 1.1^4 = 1.4641000000000006, Node 24 and later 1.4641000000000004), so the
// table is written on the server's Node and every engine then reads the
// same numbers; determinism.test.ts, run by the CI on that Node, holds the
// table equal to its Math.pow.
//
//   node scripts/power-table.ts     (on the Node of .node-version)
import { writeFileSync } from 'node:fs';
import { runCli } from './cli.ts';

/** The bases of the rules: production, costs, stores. */
export const BASES = [1.1, 1.5, 1.6, 1.8, 2] as const;

/** The highest exponent of the table. */
export const TOP = 100;

export const FILE = 'src/core/power-table.ts';

/** The source of the table from Math.pow of the running engine. */
export function renderTable(version: string): string {
  const rows = BASES.map(
    (base) =>
      `  [\n    ${base},\n    [${Array.from({ length: TOP + 1 }, (_, e) => JSON.stringify(Math.pow(base, e))).join(', ')}],\n  ],\n`,
  ).join('');
  return `// The powers of the game, frozen (#556, 6; owner, 2026-12-01): Math.pow may
// differ in the last bit between JavaScript engines (Node and a browser) and
// between versions of V8, so the bases the rules raise to a whole level are
// a fixed table here, written by scripts/power-table.ts from Math.pow of the
// newer V8 that the server's Node runs (written on ${version}; the CI holds
// it equal on the Node of .node-version). Every engine reads the same
// numbers. Above the table the power goes on by exact repeated
// multiplication. Do not edit by hand: determinism.test.ts holds the table
// equal to Math.pow of the server's Node.

// The literals are the shortest texts that read back as the doubles of
// Math.pow (JSON.stringify); the rule misreads some of them as imprecise, and
// determinism.test.ts proves every value equal.
/* eslint-disable no-loss-of-precision */

/** The highest exponent of the table. */
export const TABLE_TOP = ${TOP};

/** base -> [base^0, base^1, …, base^${TOP}]. */
export const POWERS: ReadonlyMap<number, readonly number[]> = new Map([
${rows}]);
`;
}

if (import.meta.main)
  runCli(() => {
    writeFileSync(FILE, renderTable(`Node ${process.version}`));
    return 0;
  });
