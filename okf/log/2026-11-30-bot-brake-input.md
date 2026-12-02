---
type: log-entry
date: 2026-11-30T18:49
kind: Fix
issues: [501]
---

Fixes from the review of #501 (the brake of the automation check). A cleared field in the tab „Automatisierung“ is refused with the text of its range instead of saving 0, which had switched off a gap or the switch „Nachricht bei Bremse“. The actions of the admin are never braked, so a braked admin keeps his admin functions. The reads of the brake on each action were measured and stay without a cache (see [Check for automated play](/features/bot-check.md)).
