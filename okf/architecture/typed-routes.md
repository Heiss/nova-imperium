---
type: Architecture
title: Typed access to the backend
description: How a route of the API is defined once (method, path, zod 4 schemas of input and answer), checked at run time on the server, and called by the client through the generated SDK; the ratchet of the type escapes (#560, part 1).
tags: [architecture, api, types, zod, sdk, ratchet]
status: draft
---

# Why

The owner asked on 2026-12-01 (#560) that the client reaches the backend
only through functions derived from the backend's code and types, without
hand-written `fetch`, without casts that switch the check off, and without
the server's security depending on the client.

* **[E]** Every route is defined once on the server: method, path, input
  schema, output schema (zod 4), handler. The HTTP layer and its middleware
  stay; no Hono.
* **[E]** The client's SDK is generated from the server's routes
  (`src/client/sdk.gen.ts`), typed by `import type` of them.
* **[E]** The answer is checked against its schema on every route, extra
  fields stripped; an answer that does not survive JSON is a compile error.
* **[E]** Assertions and escapes are forbidden in `src/client` (with
  `.svelte`), `src/server` and `src/core`.

# What part 1 builds

* **[E]** A contract (`src/server/http/contracts/contract.ts`) holds method,
  path, input and output schema and an optional refusal text. The output
  schema's type is a JSON value: `Map`, `Date`, `bigint` and `undefined` are
  compile errors; an optional field arrives missing, as its type says.
* **[E]** `route(contract, sessionUser, handler)` (`src/server/http/route.ts`)
  gives the entry of the API table. The session is checked first: a request
  without one is a 401 before its input is read (owner, 2026-12-01). Only a
  public contract (`publicContract`: sign-in, registration, password reset,
  the check of an invitation) goes through `publicRoute`, without a session;
  the compiler keeps the two apart. Then the input is checked strictly: an
  unknown, wrong or missing field is a 400 with „Ungültige Anfrage.“ (owner,
  2026-12-01) or the contract's own refusal. The answer is parsed with the
  output schema, which drops every field it does not name (against leaks like
  #513); an answer that does not fit is a 500 in the error log.
* **[E]** The contracts of one area live in one file of
  `src/server/http/contracts/` that exports `contracts`; the file is the
  group of the SDK, the key the function. They import zod, the core and each
  other only (`.dependency-cruiser.cjs`, `contracts-stand-alone`).
* **[E]** `scripts/gen-sdk.ts`, run by `scripts/gen-features.ts`, imports the
  contracts, reads method and path, and writes `src/client/sdk.gen.ts`:
  `sdk(endpoints(api)).<group>.<route>(input)`. The client imports the
  contracts as types only (`client-contracts-types-only`), so zod never
  reaches the browser.
* **[E]** An SDK function answers `{ ok: true, data }` or
  `{ ok: false, status, reason }` for a refusal of the server; a 401, the
  maintenance and a busy database keep the rules of the transport
  (`src/client/logic/transport.ts`). The type of `data` is the contract's
  output: the one place where the client relies on the server's check is the
  signature of `endpoints` (`src/client/logic/sdk.ts`).
* **[E]** The first route on it was `GET /api/own-activity` (part 1); part
  2 adds the report of the play time (`POST /api/playtime`, with its own
  refusal „Ungültige Meldung.“), the activity sample (`POST /api/activity`)
  and the error log of the browser (`POST /api/errors`, whose 429 is a
  `Refusal` of its handler). A forged `player` field in a play time report
  is now a 400 instead of being ignored.
* **[E]** A test (`contracts.test.ts`) checks that every contract is a
  route the server answers, once, and that `sdk.gen.ts` is current.
* **[E]** Stryker no longer puts `// @ts-nocheck` atop the generated
  `*.gen.ts` files (`disableTypeChecks` of `stryker.config.json`): they are
  not mutated, and the tests that compare them with their source fail with
  the line. Mutating `scripts/gen-sdk.ts` runs those tests, because
  `scripts/gen-features.ts` imports it. No checker runs in the mutation
  run, so the other files keep the line as before.

# The build check and the network of the client (part 2)

* **[E]** The client sends the id of its build with every call
  (`x-nova-build`); the server answers a call to `/api/*` of another build
  with 409 and the code `STALE_BUILD`, after the 404 of an unknown path and
  the 403 of a foreign origin; `/healthz` is not checked. A correctness
  check, not a security measure: the header can be forged.
* **[E]** The build id is a hash over the client bundle and the SDK
  (`src/client/sdk.gen.ts`) (owner, 2026-12-01; `vite.config.ts`): the same
  code is the same build, so a release without a change of the client loads
  no open page again. The bundle carries a placeholder of the same length,
  which the hash replaces once the bundle is written; the id goes to
  `dist/build-id`, which `src/server/main.ts` reads
  (`src/server/http/build.ts`). A server without that file (the unit tests,
  a server without a built client) checks nothing.
* **[E]** The build id is the suffix of the names of the scripts, the style and
  the fonts (#482 D1; owner, 2026-11-28 and 2026-12-03): `app.<id>.js`,
  `assets/<Name>.<id>.js`, `style.<id>.css`, `fonts/<name>.<id>.woff2`, the 16 hex
  digits of the id, set by `vite.config.ts` after the hash is made (the scripts
  name each other, so every script of a build gets the suffix: a chunk that
  names `../app.<id>.js` is another file when the entry is another). The id is
  a hash over the bundle, the SDK, the style and the fonts, so a change of the
  style is another build too. `index.html` names the entry and the style, the
  style names the fonts; `scripts/budgets.ts` keeps the sizes by the name
  without the id. **[V]** The server sends such a file with `Cache-Control:
  public, max-age=31536000, immutable`; every other file found (the page, the
  worker of Web Push, the icons, the licence texts) with `no-cache` and an ETag,
  and answers 304 to a request that has it (`cachedStatic` of
  `src/server/http/static.ts`). **[V]** `push-worker.js` keeps its name: the URL
  of a service worker must stay the same.
* **[E]** On that 409 the page loads again by itself and keeps what was
  typed: the forms (`formState`, now under a name) and the drafts go into
  the storage of the tab and are put back as their modules start
  (`src/client/logic/reload-keep.ts`); the refused action is not sent again
  (owner, 2026-12-01). Once per build (`sessionStorage`): should the new page
  still be refused, or the browser keep no storage, a note „Eine neue
  Version ist da.“ with the button „Jetzt neu laden“ stays over the game
  instead of a loop; the server's text of the 409 is the same words.
* **[V]** The view the player was on is not kept: the page starts on its
  first view.
* **[E]** `src/client/network.ts` is the only module of the client that
  calls `fetch` (ESLint `no-restricted-globals` and
  `no-restricted-properties` for `fetch`, `XMLHttpRequest`, `EventSource`,
  `WebSocket`, `navigator.sendBeacon`, also through `window`, `globalThis`
  and `self`; computed access on those is forbidden). Tests are exempt.
  The `.svelte` files are not linted yet.
* **[E]** Its calls: `api` (the game's calls, `src/client/api.ts`), `quiet`
  (a POST on the side that shows, reports and ends nothing: the activity
  sample, the error log), `lasting` (the same with `keepalive`, for the play
  time when the page goes; no `sendBeacon`, which sends no header) and `raw`
  (the answer itself: the download of the errors, the health check). The
  download keeps its path until the admin routes come on contracts (part 4).
* **[V]** The page carries its build id in `data-build` of `<html>`, so the
  calls the E2E suite sends by hand carry the build of the page they come
  from (`buildOf` of `e2e/helpers.ts`); the id is in `app.js` anyway.

# The ratchet of the type escapes

* **[E]** `scripts/type-escapes.ts` (`pnpm lint:escapes`, the CI with the
  base `HEAD^1`) counts per file of `src/client`, `src/server` and
  `src/core`: `as` but `as const`, `<T>x`, `!`, `any`, and the words of a
  switched-off check (`@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`,
  `eslint-disable`). A changed file may not have more than on the base; a new
  file starts at none; a renamed file keeps its count. Tests and generated
  files are not counted.
* **[E]** A `.svelte` file is counted whole, its scripts and the
  expressions of its markup (owner, 2026-12-01), through the parser of
  Svelte; the `as` of an `{#each}` block is no assertion.
* **[M]** On 2026-12-01: 1398 escapes in 687 files (client 342, core 511,
  server 517; the components 28 in their scripts, 38 with their markup).
* **[V]** A ratchet, not a ban at once: the coordinator asked for the bans
  as ratchets where the issue allows; #580 and #587 unify the ratchets later.

# Parts

* **[V]** 1: kit, SDK generator, the ratchet, the first route. 2: the
  version header and the 409, no raw network access outside the SDK. 3 and
  4: the account, game and admin routes. 5: the actions on the same schemas,
  the state's answer within its budget. 6: the escapes to zero and the
  type-aware lint.
