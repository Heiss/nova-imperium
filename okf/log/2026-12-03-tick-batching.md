---
type: log-entry
date: 2026-12-03T14:00
kind: Code
issues: [480, 684]
---

`tick()` fetches the due fleet events and the planned union starts in one list (`dueExcept`, `dueStarts`) and works through it, one transaction per event; each event re-checks inside its transaction that it is still due and unchanged. A run that writes a fleet or a start due at or before the current second ends the list and the list is fetched again, so the order equals the one-by-one loop (`tickOneByOne`, kept as the reference the tests compare against). `busy` stops the tick. For 1000 arrivals the due query runs fewer than 10 times instead of about 2000. The measured time of "measures 1000 arrivals" (#684) does not fall: most of it is the test helper's report backfill check, not the tick.
