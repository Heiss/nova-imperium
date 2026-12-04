---
type: log-entry
date: 2026-12-01T16:00
kind: Code
issues: [581]
---

The owner's answers to part 1 of the limits as constants (#581): a player name longer than its limit is refused with a message by the registration form and by the server instead of being cut, and a lookup by name takes the name uncut; the name of a planet or moon follows the same rule as a proposal, in the dialog „umbenennen“ and at the registration. The lower bounds of `int` count as limits ([Limits and shared checks](/architecture/limits.md)).
