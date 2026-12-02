---
type: log-entry
date: 2026-12-01T23:50
kind: Decision
issues: [619, 620, 621, 622, 623, 618]
---

A security audit by four read-only reviews (authentication and sessions; web attacks; authorization and abuse; data, secrets, container and CI) found no critical or high issue: cross-site requests are refused twice, there is no SQL injection, the database cannot be read over HTTP, ownership and guild rights hold, tokens are stored hashed. The medium and low findings are issues the loop fixes with priority, gate first: the second factor can be guessed in cycles because a new login resets its attempts (#619, with the admin TOTP reset, the session lifetime, the rate-limit map and the passkey removal); TOTP secrets and the VAPID key are encrypted under a key file, replacing the owner's 127a (#620); reads get a per-account limit and oversized bodies are cut off (#621); images are pinned by digest, files are 0600, the release gets provenance, source maps are not served and dev dependencies are gated from high on (#622); guild links get a rel and escaping is enforced (#623). The name finding of the same day is #618.
