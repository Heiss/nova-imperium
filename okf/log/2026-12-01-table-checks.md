---
type: log-entry
date: 2026-12-01T13:00
kind: Code
issues: [582, 117]
---

Part A of the hand-kept registrations (#582): a test compares the CHECK of `fleets.mission` with the missions of the generated index and the CHECK of `reports.type` with the kinds of a report, now one list in `src/core/report-types.ts` that the state and the repository take their type from (#117). A mission or a kind added on one side only fails the test, like the events of the guild chat already did.
