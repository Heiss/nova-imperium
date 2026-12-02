---
type: log-entry
date: 2026-12-02T23:40
kind: Decision
issues: [546, 614, 540, 574, 663, 581]
---

The owner reviewed the ratchets (#546): the size ratchet of `src/client/main.ts` is dropped now, ahead of #614, and the pattern ratchets, the core list and the budgets stay ([Code checks](/ops/code-checks.md)). For the name ratchet, which blocked #540 (pull request #574), bundle B and #663, names fixed from outside are exempt: the migrations folder and an explicit allow-list of property names that a contract, a stored column, the wire format, a third-party API or the game's short type keys prescribe; the computed keys that only dodged the check are reverted. Player and planet names count characters as the player sees them, not UTF-16 units (#581, [Action checks](/architecture/action-checks.md)).
