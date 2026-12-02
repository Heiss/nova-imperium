---
type: log-entry
date: 2026-12-02T08:00
kind: Decision
issues: [594, 484]
---

#594 and #484 part 4b1 (owner, 2026-12-01): the runtime image is built `FROM scratch` (Node, the libraries `ldd` names and the loader; the production `node_modules` with one prebuild of better-sqlite3; the application with `nova`), no shell, `USER 1000:1000`, arm64 dropped. The Alpine `apk` hotfix of #484 is dropped with its base, as #594 replaces it with a Debian build stage. CI checks, `docker/smoke.sh`, `docker/upgrade.sh` and `scripts/release-noavx.sh` run without a shell in the container. Written without a Docker daemon: the CI job „Docker image and Compose stack“ is the first build ([Docker](/architecture/docker.md)). The SBOM, the Trivy gate on it, the measurements and the ratchet are part 4b2.
