---
type: log-entry
date: 2026-12-01T19:20
kind: Decision
issues: [549, 561, 594, 572]
---

The owner dropped the error reports to GitHub (#549, PR #561): the repository is public, so a missed scrub would publish player data, report texts of other instances would reach the loop as untrusted text (prompt injection), and the effort is large for a game among friends. The error log stays on the server; the loop reads the export the owner gives it before a release and, once #594 is built, `nova errors export`. The release App got „Dependabot alerts: Read“ for #572 the same evening.
