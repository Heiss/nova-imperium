---
type: log-entry
date: 2026-12-01T13:30
kind: Decision
issues: [594, 484]
---

The owner decided that the image runs from `scratch` (#594, not built yet): Node and its glibc libraries come from a Debian build stage, there is no shell and no program besides `node`, no CA bundle (Node brings its own roots), three layers, and `nova` gains the maintenance commands an operator needs without a shell (error and audit export, backup, database check, migrations, accounts, version, configuration, health). The vulnerability scan reads an SBOM of the build stage; size and layers are measured before and after and kept by a ratchet. This replaces the Alpine base of #484; its other points stay ([Docker](/architecture/docker.md)).
