---
type: log-entry
date: 2026-12-01T02:00
kind: Decision
issues: [560, 317, 513, 482]
---

The owner decided how the client reaches the server (#560, not built yet): every route is defined once on the server with a zod schema of its input and of its output, the server checks both at run time, and the handler types and a generated client SDK (`server.push.subscribe(body)`) are derived from it; the game actions of #317 get the same schemas. A spike measured Hono RPC against this own kit at 51 routes (0.80–1.15 s against 0.36–0.47 s of type checking) with the same errors caught; Hono was not taken, so the HTTP layer stays. Type assertions except `as const`, `!`, `any`, `@ts-ignore` and inline lint exceptions are forbidden in client, server and core, `.svelte` files are linted. Answers must be JSON-safe and exact (against leaks like #513), every request carries the build version and gets a 409 when it is old (for the service worker of #482), errors and switched-off features are typed results. The security stays on the server: the client can be bypassed, the schema check cannot.
