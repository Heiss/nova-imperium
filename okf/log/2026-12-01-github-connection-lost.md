---
type: log-entry
date: 2026-12-01T17:35
kind: Code
issues: [561, 549]
---

For #561 (#549), a GitHub connection whose token expired without a refresh token, or whose renewal GitHub refuses, is deleted with an audit entry, so the tab offers „Mit GitHub verbinden“ again and the automatic reports stop without logging errors ([Error log](/features/error-log.md)).
