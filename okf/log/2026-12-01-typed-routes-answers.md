---
type: log-entry
date: 2026-12-01T17:00
kind: Code
issues: [560]
---

The owner's answers to parts 1 and 2 of the typed access to the backend (#560): a route checks the session before its input (a 401 before a 400), with public contracts for sign-in, registration, password reset and the check of an invitation; the ratchet of the type escapes counts the markup of the Svelte components too; the build id is a hash over the client bundle and the SDK, so an unchanged client loads no page again; on the 409 of an older build the page loads again by itself and keeps the forms and drafts, the refused action is not sent again, and a second refusal shows „Eine neue Version ist da.“ with „Jetzt neu laden“ ([Typed access to the backend](/architecture/typed-routes.md)).
