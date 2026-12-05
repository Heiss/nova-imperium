---
type: Deployment
title: Docker operation
description: Services, volumes, secrets and hardening of the Compose setup.
tags: [docker, compose, caddy, operations]
status: draft
generated: { by: claude-code/web, at: 2026-11-06T21:00:00Z }
---

# Decisions

* **[E]** Delivery with Docker Compose, Caddy in front like in muffelblog.
  `compose.yaml` alone is the production setup behind the operator's reverse
  proxy; Caddy listens on `127.0.0.1:8080` (`NOVA_BIND`, `NOVA_HTTP_PORT`).
* **[E]** Settings from `.env` (`docker/init-env.sh` creates it from
  `.env.example`), secrets from files in `secrets/` as Compose secrets.
* **[E]** The SMTP password reaches the game only through the secret file;
  `compose.yaml` passes no `SMTP_PASSWORD` variable. **[E]** The key of the
  data (`secrets/data_key`, `NOVA_DATA_KEY_FILE`, #620) is a secret file too,
  made once by `docker/init-env.sh`, never overwritten, never in `/data`.
* **[E]** Every image of the Compose files and the Dockerfile is pinned by its digest (#622, owner, 2026-12-01), the game itself excepted (the operator picks its version by tag); `src/test/image-pins.test.ts` is the gate and Renovate (`docker:pinDigests`) keeps the digests current, also the alpine of the backup commands in `docs/operations.md`.
* **[E]** The database lives in the volume `data` and survives restarts,
  updates and reboots. The CI restarts the stack and logs in again to check it.
* **[E]** `compose.demo.yaml` adds Mailpit for the demo and the CI;
  `docker/init-env.sh --demo` sets it up.

# Services

| Service | Image | Role |
|---|---|---|
| `app` | `ghcr.io/nova-imperium-game/nova-imperium` (built from `Dockerfile`, target `app`) | The game server, port 8080 in the Docker network only. |
| `web` | `caddy:2.11-alpine` | Headers, compression, `X-Real-IP`; the only published port. |
| `mailpit` | `axllent/mailpit:v1.33` | Demo and CI only: mail sink with a web interface on `127.0.0.1:8025`. |

# Image

* **[E]** Node 26 (`.node-version`), multi-stage: dependencies, client build,
  then a runtime stage with only the production dependencies, the built client
  and the server sources.
* **[V]** The runtime image holds no npm, pnpm, compiler or tests; the CI
  checks this. It runs as uid 1000 (`node`).
* **[V]** A build behind a TLS-inspecting proxy passes the CA as a build
  secret (`--secret id=ca,src=…`); without it nothing changes.
* **[U]** The arm64 image is built by the release workflow (QEMU) and was not
  started on real arm64 hardware.
* **[E]** Decided for #484, not built yet (owner, 2026-11-28): the base
  becomes Alpine (a clean `alpine` with the Node binary of
  `node:26-alpine`, see below), replacing the Debian base and Debian's security
  updates on top of it (2026-11-12); the updates stay as a layer `apk
  upgrade` in every release, night and hotfix, and the security hotfix and
  the Trivy gate move to Alpine; a security release of Node waits for the
  Alpine digest, with an issue meanwhile. arm64 is dropped: `linux/amd64`
  only, so the point above and U3 go. A stage of the production
  dependencies keyed on the manifests and the lockfile; better-sqlite3 only
  with `linuxmusl-x64` and without `deps/`; no tests and no npm in any
  layer (owner, 2026-11-30: a clean Alpine base,
  `alpine` pinned by digest, with the Node binary copied from
  `node:26-alpine` and only the libraries it needs; npm, corepack and yarn
  are in no layer; [V] the libraries `libstdc++` and `libgcc`, and the
  security hotfix and Renovate watch both digests); the CI records the size of the image and of the changed layers.
  One pull request. This replaces the bullets above once #484 is built.
* **[E]** Replaced on 2026-12-01 (owner, #594; built in part 4b1, 2026-12-02, checked by the CI job only: no Docker daemon where it was written): the runtime
  image is `scratch`. Node, its glibc libraries and the loader are copied
  from a Debian build stage (`node:26-slim` with `apt-get full-upgrade`), not
  from Alpine; the rest of the bullet above stays (arm64 dropped, a stage of
  the production dependencies, one prebuild of better-sqlite3, now for glibc,
  no npm or tests in any layer). No shell and no program besides `node`, no
  CA bundle (Node's own roots), three layers (runtime, `node_modules`,
  application), `nova` with a shebang to `node` and maintenance commands for
  an operator without a shell, the Trivy gate on an SBOM of the build stage,
  size and layers measured and kept by a ratchet.
* **[E]** Four layers, a reproducible build and the ratchet of what an update
  pulls (#484; owner, 2026-12-03, Geklärt of #484): the layers are, from the one
  that changes least, 1) the Node binary alone, 2) the libraries of Node and of
  the addon with the loader (they change with Debian's updates), 3) the
  production `node_modules`, 4) the application. The build is reproducible: one
  fixed time for the files of the image (`docker/source-date-epoch`, as
  `SOURCE_DATE_EPOCH`) and `rewrite-timestamp=true` on the image output of
  `release.yml`, `next-image.yml` and the CI check; pnpm's notes of the install
  (`.modules.yaml`, `.pnpm-workspace-state-v1.json`, which carry the time of the
  install) are not in the layer. Found by building twice from scratch and
  comparing: with those two files out, all layers have the same digests, the
  compressed ones too. So a release that changes only code pulls layer 4
  (about 1 MB compressed), and a layer whose files did not change has the
  digest of the last release. `scripts/image-layers.ts` reads the compressed
  layers of the image (an OCI archive of the CI, or the registry) and checks:
  the whole image is no more than 10 % above the measured value
  (`image.fullBytes` of `budgets.json`, the compressed bytes of its layers); and
  when neither `pnpm-lock.yaml`/`pnpm-workspace.yaml` nor the Node layer differs
  from the last release, the node_modules layer has the digest of the last
  release (else the build is not reproducible) and the update pulls at most
  15 MB and no more than 10 % above the measured value (`image.updateBytes`:
  the application and the libraries, which Debian's updates may change). A last
  release of another layout (another number of layers) is no baseline: only
  the size is checked. The Docker job of the CI builds the image once more as
  the release does and checks it against `ghcr.io/nova-imperium-game/nova-imperium:latest`;
  `release.yml` checks the pushed image against the release before and holds
  back the aliases when the check fails. **[V]** The measured values come from
  a build without Debian's updates (the sandbox had no access to the Debian
  mirrors); the CI of the pull request shows the values with them.
* **[E]** No package may need AVX: the server is a Celeron J4104 without it
  (owner, 2026-11-27, #449). The CI starts the built app a second time on an
  emulated CPU without AVX and runs the smoke test against it (291a).
* **[V]** How: `compose.noavx.yaml` runs the image's Node under QEMU user
  mode with the CPU model Denverton (an Atom of the Goldmont family, no AVX)
  in the job „Docker image and Compose stack“, on an empty data volume, so
  the fresh database is created and migrated under QEMU. Shown on 2026-11-27: a
  binary built with `-mavx` stops there with „Illegal instruction“, and the
  server starts, creates its database and answers.
* **[V]** The release image too (#456): the job „The release image runs on
  a CPU without AVX“ of `release.yml` (`scripts/release-noavx.sh`) starts
  the pushed amd64 image by digest under QEMU, with the entrypoint of
  `compose.noavx.yaml` and the static binary of `qemu-user-static` (or of
  `qemu-user` where that is only virtual, newer Ubuntu; `scripts/static-qemu.sh`, the one rule that the check
  of CI uses too: ldd's words decide, not its exit code, since a static
  binary that is not static-pie makes ldd exit 1), on a fresh volume, with
  the hardening of the app in `compose.yaml` (read-only, `/tmp` as tmpfs,
  no capabilities, no new privileges) and the mail codes off (no mail
  server), and waits up to 90 tries two seconds apart for `/healthz`; a
  container that stopped fails at once. Then it checks that PID 1 runs under
  QEMU. A failure shows the log of the container and stops the aliases. A
  change of `scripts/static-qemu.sh` runs the image checks of CI. It differs
  from the CI check: no Caddy, no mail and no smoke test, only the server,
  its fresh database and `/healthz`, as the issue asks. The script is tested
  with stubs (`src/test/release-noavx.test.ts`); the real release is not run
  for it.

# Hardening (proposals, in place)

* **[V]** Both containers: read-only root file system, `cap_drop: ALL`
  (Caddy keeps `NET_BIND_SERVICE`), `no-new-privileges`.
* **[V]** Caddy removes `Server` and `Via`, replaces the security headers of
  the game with the same values (a test keeps both equal) and sets
  `X-Real-IP` from `client_ip`; `NOVA_TRUSTED_PROXIES` names the proxies whose
  `X-Forwarded-For` is believed.
* **[V]** Health checks: `app` asks `/healthz` (database included), `web`
  answers on an internal port `:2020`.
* **[V]** The image as built (#594 part 4b1): the stages `base`, `deps`, `prod-deps` (production dependencies, one prebuild `linux-x64.node`, no `deps/`, no sources), `build`, `app-files` (the application without tests, `nova`, `/tmp` 1777, `/data` owned by 1000) and `node-files` (Node, and the libraries and loader that `ldd` names for Node and for the addon, after Debian's updates; the `OS_UPDATES` argument of the security hotfix stays there), then `FROM scratch AS app` with three `COPY` layers, `USER 1000:1000`, `LD_LIBRARY_PATH=/lib/x86_64-linux-gnu`, a health check with `node -e` by its absolute path and `ENTRYPOINT` on node. `nova` is a file with the shebang `#!/usr/local/bin/node` that imports `cli.ts`. The CI checks the image from outside (`docker export | tar -t`, `nova whoami`, `nova health --cmdline`); `docker/upgrade.sh` and `docker/smoke.sh` use `nova` commands where the image has no shell. arm64 is dropped (`release.yml`, `next-image.yml`). Part 4b2 (2026-12-02, written without a Docker daemon, checked by the CI job only): the Trivy scan of the runtime image sees only `node_modules`, because a `scratch` image has no dpkg database. So `node-files` records the Debian package of every library it copies (`docker/os-owners.sh`: `shipped-files.txt`, a dpkg `status` of exactly these packages, `/etc/os-release`) into the stage `sbom` (`FROM scratch`, not part of the image). The CI job builds it as a target, makes the CycloneDX SBOM with Trivy, checks it against the files of the image (`scripts/os-coverage.ts`: a library without an owner, an owner missing from the SBOM, an SBOM without an operating system all fail) and scans the SBOM with the Trivy gate (the severity of the gate above, holes with a fix, no comparison with the base branch: the build fails when a Debian update is held back). `release.yml` builds the same stage with the build arguments and the cache of the image, and its scan job gates the SBOM on High and Critical. Not covered: the Node binary itself (no Debian package; a Node release comes with the base image digest). Measurements: the CI writes the size, the layers, the files and the SBOM packages of the image to its summary and the artifact `image-sbom`; there is no measured value yet, so the ratchet of #587 limits nothing until the first runs have written one down.
