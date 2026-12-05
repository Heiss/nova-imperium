---
type: log-entry
date: 2026-12-05T21:10
kind: Code
issues: [790]
---

The release job of 26.12.1 failed in its layer check because the previous release 26.12.0 existed only under `ghcr.io/heiss/nova-imperium`, not under the path of the moved repository (#790). The workflow `image-copy.yml` (run by hand) copies one release tag from another GHCR path to the image path of this repository by its manifest, without a rebuild; it accepts only a CalVer tag from a `ghcr.io/<owner>/nova-imperium` source. It is used once, for 26.12.0, and then the job "Image" of the release run is started again. The references to `ghcr.io/heiss` in `compose.yaml`, `ci.yml` and the OKF move to the new path in #790 (the allow-list of `old-owner.test.ts` says they stay "until the first release under the new path", which is this one).
