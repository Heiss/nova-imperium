---
type: log-entry
date: 2026-12-01T04:00
kind: Decision
issues: [547, 548]
---

The owner on the topics of the releases (2026-12-01, #547): at every start of `/loop` and whenever new `ready` issues appear, the loop looks for issues that belong together or fit well together and sets the topics from them. It keeps the setting in one open planning issue „Themen“ with each topic, its issues and its state; it updates the issue, and a restarted loop reads it (#548) ([Release loop](/ops/loop.md)).
