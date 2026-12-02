---
type: log-entry
date: 2026-12-02T07:00
kind: Decision
issues: [622, 594, 484]
---

#622 part 4a (audit of 2026-12-01, owner: pin by digest): `caddy` and `mailpit` in the Compose files carry their digests; the test `src/test/image-pins.test.ts` fails for any `image:` of the Compose files or `FROM` of the Dockerfile without `@sha256:` (the image of the game itself stays by tag, the operator picks its version); Renovate gets `docker:pinDigests` and a custom manager for the pinned alpine of the backup commands in the operations guide ([Docker](/architecture/docker.md)). The scratch image (#594, #484) is part 4b.
