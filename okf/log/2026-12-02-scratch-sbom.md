---
type: log-entry
date: 2026-12-02T12:00
kind: Decision
issues: [594, 484, 587, 640]
---

#594 and #484 part 4b2 [V] (built with part 4b1 on one branch, as the owner asked through the coordinator): a `scratch` image has no package database, so the Trivy scan of it saw no hole in Debian's libraries. The Dockerfile records the owner of every copied library (`docker/os-owners.sh`) in an own stage `sbom` that is no part of the image; CI and `release.yml` make the SBOM of it with Trivy and scan the SBOM, CI also checks it against the files of the image (`scripts/os-coverage.ts`). The OS holes block on every run at the severity of the gate, not only on those the pull request brings in: the build already fails when a Debian update is held back. The ratchet of #587 is not applied: there is no measured value and no ratchet mechanism yet; the CI only writes the measurements down ([Docker](/architecture/docker.md)). Written without a Docker daemon; the first CI build of #640 is the first run.
