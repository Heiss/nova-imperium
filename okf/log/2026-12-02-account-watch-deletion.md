---
type: log-entry
date: 2026-12-02T17:00
kind: Decision and code
issues: [540, 574]
---

#540 (owner, 2026-12-02, option 4): deleting an account removes its id from the open cases of the account watch and from their audit lines, marked „(gelöscht)“; a case with fewer than two living accounts is closed by itself. [V] Two open cases that become equal are merged, because an open case is unique by kind and accounts. Later reports of one case add their contacts to the earlier ones (review of #574). See `okf/features/account-watch.md`.
