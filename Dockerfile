# syntax=docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183

# The image that runs is built from scratch (#594, #484, owner, 2026-12-01):
# no shell, no package manager, no other program than node. Everything is
# built in the stages below; four layers reach the image, from the one that
# changes least: 1) the Node binary alone (144 MB, changes with a Node
# release), 2) the libraries it needs and the loader (change with Debian's
# updates), 3) the production node_modules (change with a dependency), 4) the
# application. A release that changes only code pulls layer 4: the build is
# reproducible (SOURCE_DATE_EPOCH, `rewrite-timestamp`, #484, owner,
# 2026-12-03), so a layer whose files did not change has the same digest as
# in the last release and is not pulled again.

# Base: Node 26 (see .node-version); pnpm in the version of package.json.
FROM node:26-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS base
WORKDIR /app
ENV CI=true
COPY package.json ./
RUN npm install --global "pnpm@$(node -p "require('./package.json').packageManager.split('@')[1]")"

# All dependencies, for the build. better-sqlite3 brings its prebuilt binaries
# (no compiler in the image; a missing binary fails the build).
# Behind a TLS-inspecting proxy, pass its CA: --secret id=ca,src=/path/ca.crt
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
    pnpm install --frozen-lockfile

# The production dependencies alone (#484 D2): they depend on package.json
# and the lock files only, so a release that changes code reuses this stage.
# better-sqlite3 keeps the one prebuild of this platform (linux, glibc, x64)
# and its loader, without the other seven prebuilds and the SQLite sources
# (#484 D3). The tests that a package ships with its sources (zod keeps its own
# under src/) are no part of the image either: `*.test.*` and `*.spec.*` of the
# dependencies are deleted, with the folders they leave empty [V]. pnpm's own
# notes of the install (`.modules.yaml`, `.pnpm-workspace-state-v1.json`)
# carry the time of the install and nothing at run time reads them: they go,
# so the layer is the same bytes in every build of the same lock file (#484,
# reproducible build; found by building twice and comparing the layers).
FROM base AS prod-deps
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
    pnpm install --frozen-lockfile --prod --ignore-scripts \
 && sqlite="$(readlink -f node_modules/better-sqlite3)" \
 && find "$sqlite/prebuilds" -mindepth 1 -maxdepth 1 ! -name 'linux-x64.node' -exec rm -rf {} + \
 && rm -rf "$sqlite/deps" "$sqlite/src" "$sqlite/binding.gyp" \
 && test -f "$sqlite/prebuilds/linux-x64.node" \
 && find node_modules/.pnpm -type f \( -name '*.test.*' -o -name '*.spec.*' \) -delete \
 && find node_modules/.pnpm -type d -empty -delete \
 && rm -f node_modules/.modules.yaml node_modules/.pnpm-workspace-state-v1.json

# The client bundle. pnpm build first writes the feature indexes
# src/features/index.gen.ts and index.server.gen.ts (not checked in,
# scripts/gen-features.ts); the image copies them with src/features.
FROM deps AS build
COPY . .
# VERSION exists from the first release on; without it the server runs as
# a development build and sends no update message (src/server/news.ts).
RUN pnpm build && touch VERSION

# The files of layer 3, laid out as they stand in the image: the application
# without tests, the operator command, and the empty data folder of the user
# 1000 (a volume that starts empty takes its owner from it), and /tmp for the
# temporary files of SQLite.
FROM build AS app-files
RUN set -e; \
    mkdir -p /out/app/src /out/data /out/tmp /out/usr/local/bin; \
    chmod 1777 /out/tmp; \
    cp package.json CHANGELOG.md VERSION /out/app/; \
    cp -r dist /out/app/dist; \
    cp -r src/core src/features src/server /out/app/src/; \
    find /out/app/src -name '*.test.ts' -delete; \
    rm -f /out/app/src/server/test-helpers.ts; \
    cp docker/nova /out/usr/local/bin/nova; \
    chmod 0755 /out/usr/local/bin/nova; \
    chown 1000:1000 /out/data

# The files of layers 1 and 2: Node, and apart from it the libraries and the
# loader that Node and better-sqlite3 name (`ldd` decides, nothing is written
# out by hand). Debian's
# security updates on top of the base image (owner, 2026-11-12): a fix in
# Debian reaches the image before the official Node image is rebuilt. Every
# release build sets OS_UPDATES (release.yml), so the layer cache never keeps
# old packages; a security hotfix of the base image changes its default
# (scripts/security-hotfix.ts).
FROM node:26-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS node-files
ARG OS_UPDATES=sec-6e57d81287
RUN apt-get update --error-on=any \
 && apt-get full-upgrade -y --no-install-recommends \
 && out="$(apt-get -s full-upgrade)" \
 && if ! printf '%s\n' "$out" | grep -qx '0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.'; then printf '%s\n' "$out" >&2; echo 'Debian updates were held back.' >&2; exit 1; fi \
 && rm -rf /var/lib/apt/lists/*
COPY --from=prod-deps /app/node_modules /app/node_modules
RUN --mount=type=bind,source=docker/os-owners.sh,target=/os-owners.sh \
    set -e; \
    addon="$(find -L /app/node_modules/better-sqlite3/prebuilds -name 'linux-x64.node')"; \
    test -n "$addon"; \
    for file in /usr/local/bin/node "$addon"; do \
      if ldd "$file" | grep -q 'not found'; then ldd "$file" >&2; echo "A library of $file is missing." >&2; exit 1; fi; \
    done; \
    mkdir -p /out/node/usr/local/bin /out/libs; \
    cp /usr/local/bin/node /out/node/usr/local/bin/node; \
    for file in /usr/local/bin/node "$addon"; do ldd "$file"; done \
      | awk '$3 ~ /^\// {print $3} $1 ~ /ld-linux/ {print $1}' | sort -u > /tmp/libs.txt; \
    while read -r lib; do cp --parents -L "$lib" /out/libs; done < /tmp/libs.txt; \
    test -f /out/libs/lib64/ld-linux-x86-64.so.2; \
    sh /os-owners.sh /tmp/libs.txt /sbom

# The packages of layers 1 and 2 for Trivy (#594 part 4b2): the image is `scratch`,
# so it has no package database and Trivy would see none of the libraries
# above. This stage is no part of the image; it holds the dpkg entries of
# exactly the packages that own the copied libraries, /etc/os-release and
# the list of which file belongs to which package. CI builds it as a target,
# makes the SBOM of it with Trivy, scans the SBOM and checks it against the
# files of the image (scripts/os-coverage.ts).
FROM scratch AS sbom
COPY --from=node-files /sbom/ /

FROM scratch AS app
# Layer 1: the Node binary alone: only a new Node changes it.
COPY --from=node-files /out/node/ /
# Layer 2: the libraries of Node and of the addon, and the loader.
COPY --from=node-files /out/libs/ /
# Layer 3: the production dependencies.
COPY --from=prod-deps /app/node_modules /app/node_modules
# Layer 4: the application, `nova` and the data folder.
COPY --from=app-files /out/ /
WORKDIR /app
ENV NODE_ENV=production \
    NOVA_HOST=0.0.0.0 \
    NOVA_PORT=8080 \
    NOVA_DATA_DIR=/data \
    LD_LIBRARY_PATH=/lib/x86_64-linux-gnu
# Only a number: the image has no /etc/passwd.
USER 1000:1000
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD ["/usr/local/bin/node", "-e", "fetch('http://127.0.0.1:'+(process.env.NOVA_PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
ENTRYPOINT ["/usr/local/bin/node", "src/server/main.ts"]
