---
type: log-entry
date: 2026-12-01T23:30
kind: Decision
issues: [618, 596]
---

The sessions cannot create private security advisories (the proxy refuses the write), and the owner does not want that overhead for this project: security findings of the loop and of the weekly audit go into normal issues (`bug`, `ready`), and the loop fixes them directly with priority, starting with a failing test. The first one is #618 (player names with direction controls, invisible characters and look-alike duplicates); the weekly audit of #596 and its scheduled task were changed the same evening.
