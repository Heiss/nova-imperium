---
type: log-entry
date: 2026-12-01T23:30
kind: Fix
issues: [618]
---

Player names and other texts no longer keep bidirectional overrides and isolates, zero-width or invisible characters and C1 controls (#618, found by the release loop): `clean()` drops them, `cleanLines()` too except the zero-width joiner and non-joiner [V]. Two names are one name when their key is the same (NFKC, invisible characters removed, full case folding), checked in the registration over all names without a schema change, so a name that differs by non-ASCII case, full-width letters or hidden characters is refused as taken. Look-alikes of another script are still allowed [V]. `nova names` lists existing names with hidden characters or that share a key; it changes nothing, and a name that holds a hidden character cannot be typed at the login any more until the operator renames it. See [Invitations](/features/invitations.md).
