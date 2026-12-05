---
type: log-entry
date: 2026-12-05T21:50
kind: Code
issues: [790, 797]
---

The image path moved with the first release under the new owner (26.12.1, #790): `compose.yaml`, the three places in `ci.yml` (Trivy scan, upgrade check, layer baseline), the OKF and the website now name `ghcr.io/nova-imperium-game/nova-imperium`; `old-owner.test.ts` no longer allows `ghcr.io/heiss` and has a second test that every `ghcr.io/<owner>/nova-imperium` reference in the compose files, workflows, docs, OKF (not the log) and website names that owner. A previous release that the registry does not have is no baseline: `image-layers.ts fetch` returns no layers for a „not found" or „manifest unknown" answer (checked by `isMissingImage`), and `check` then compares the size only, as for another layout; any other failure (a registry that cannot be reached, a refusal) still fails. The one-off workflow `image-copy.yml` of #797 is removed again after it was used as a model only (the copy of 26.12.0 was made by hand). A server that still pulls `ghcr.io/heiss/nova-imperium` stays on 26.12.0 and must change its compose file to the new path; the package under the new path must be public.
