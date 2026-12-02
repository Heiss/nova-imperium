---
type: log-entry
date: 2026-12-01T09:30
kind: Code
issues: [560, 513, 580, 587]
---

Part 1 of the typed access to the backend (#560): a route is defined once as a contract with zod 4 schemas of its input and answer; the server checks the input strictly and strips the answer to its schema (against leaks like #513); `scripts/gen-sdk.ts` writes the client's SDK from the contracts, imported as types only. `GET /api/own-activity` is the first route on it. A ratchet (`scripts/type-escapes.ts`) keeps the type escapes of every changed file of the client, the server and the core at or below their base, until #580 and #587 unify the ratchets ([Typed access to the backend](/architecture/typed-routes.md)).
