---
type: log-entry
date: 2026-12-01T10:30
kind: Code
issues: [560]
---

Part 2 of the typed access to the backend (#560): the client sends the id of its build with every call and the server answers a call of another build with 409, after which the page loads again once. `src/client/network.ts` is the only module of the client that reaches the network (an ESLint ban on `fetch`, `XMLHttpRequest`, `EventSource`, `WebSocket` and `sendBeacon` elsewhere); the play time report, the activity sample and the error log of the browser are routes on contracts, sent through that module (the play time with `keepalive`, as before) ([Typed access to the backend](/architecture/typed-routes.md)).
