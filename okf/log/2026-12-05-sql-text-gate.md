---
type: log-entry
date: 2026-12-05T02:39
kind: Code
issues: [720, 699]
---

#720 (owner, 2026-12-04): the gate of the SQL text. `scripts/sql-text.ts` (`pnpm lint:sql`, in `pnpm check` and the CI) refuses a value in the text of a template literal given to `.prepare(` or `.exec(` in `src/server`; only constants of the code pass (a `const` of text or a number, a sum or template of such) or a part marked `// sql-constant: <why>`. [V] The marker covers the statement it stands in, because prettier moves a comment inside a call. Nine places were named in the issue; the scan finds more, since fixed names such as `ERROR_WHERE`, `DUE_FROM` and a `const` inside a method pass by themselves, and eight statements carry a marker with the reason (table names of declarations, a column type, the placeholder list of `rounds.ts`, the fixed extra columns of `fleets.ts`). `eventsForSeat` in `repos/rounds.ts` keeps its SQL text unchanged and only names the rows before it returns, so the marker sits in its statement. [U] `prepare(sql)` with a variable is not read; #699 and `sql.texts` bound it. A test of the forms (a parameter fails, a module constant passes) and the zero count of the repository: `src/test/sql-text.test.ts`. No changelog fragment, no feature switch.
