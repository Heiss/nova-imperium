---
type: log-entry
date: 2026-12-03T23:00
kind: Code
issues: [484, 587]
---

#484 (owner, 2026-12-03): a smaller pull on every update. The image has four layers now: the Node binary alone, the libraries of Node and of the addon with the loader, the production `node_modules`, the application. The build is reproducible: one fixed time for the files (`docker/source-date-epoch`), `rewrite-timestamp` on the image output of the release, of „next“ and of the CI check, and pnpm's install notes (which carry the time) are out of the `node_modules` layer. Building twice from scratch gave the same digest for every layer. Measured in a build: 5 layers (the empty one is `WORKDIR`) and 58,944,095 bytes compressed (the last release has 16 layers and 104,148,826 bytes); an update of the code pulls the application layer, 1,071,915 bytes, with Debian's libraries 3,629,256 (before, the layers of an update were `node_modules` and more, over 15 MB). `scripts/image-layers.ts` checks the layers against the last release (the ratchet of #587: `image.fullBytes` and `image.updateBytes` in `budgets.json`, 10 % above the measured value): in the Docker job of the CI and in `release.yml`, where it holds back the aliases. The node_modules layer must have the digest of the last release when no lock file changed. No npm, corepack, shell or test file is in the image (the CI check of the files stays). The values come from a build without Debian's updates (the sandbox had no access to the Debian mirrors); the CI of the pull request shows them with the updates.
