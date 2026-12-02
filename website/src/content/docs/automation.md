---
title: Automation
description: How the workflows of Nova Imperium trigger each other – CI, release pull request, tag, release, the image next, nightly runs, security hotfix, Renovate and this website – and what each of them produces.
---

Nine workflows in `.github/workflows/` and the Renovate app carry a change
from a pull request to a published image. The decisions behind them are in
[Branching and release](/okf/ops/branching-release.md); the step by step
view of a release is in [Git workflow](git-workflow.md).

## How they fit together

```mermaid
flowchart TD
  pr["Pull request"] -->|"pull_request"| ci["CI (ci.yml)"]
  renovate["Renovate app"] -->|"renovate/… pull requests"| pr
  ci -->|"green CI Gate, merge"| push["Push to main or hotfix/**"]
  push -->|"push"| ci
  push -->|"push: rebuilds an open one (main), builds one (hotfix/**)"| rpr["Release pull request (release-pr.yml)"]
  rl(["the release loop, on the owner's word"]) -->|"workflow_dispatch on main"| rpr
  push -->|"push to main"| pages["Documentation website (pages.yml)"]
  rpr -->|"release App token"| relpr["Pull request „Release 26.11.23“ from release/…: VERSION, CHANGELOG.md, changes/"]
  relpr -->|"pull_request: cheap checks only"| ci
  relpr -->|"merge: the release"| push
  ci -->|"workflow_run: green push run on main"| nxt["Next image (next-image.yml)"]
  ci -->|"workflow_run: green push run that changed VERSION"| tag["Tag a merged release (tag.yml)"]
  tag -->|"tag pushed with the release App token"| rel["Release (release.yml)"]
  tag -->|"after a hotfix release: rebuild an open one on main"| rpr
  rel -->|"workflow_run: completed"| sec["Security hotfix (security-hotfix.yml)"]
  cron1(["every hour"]) --> sec
  sec -->|"release App: hotfix/sec-… and its fix pull request"| pr
  cron0(["01:07 UTC"]) -->|"schedule on main"| ci
  cron2(["02:23 UTC"]) --> mut["Mutation tests, nightly (mutation.yml)"]
  cron3(["03:41 UTC"]) --> mig["Migration upgrade tests, nightly (migrations-nightly.yml)"]
  nxt --> img1[("ghcr.io: next")]
  rel --> img2[("ghcr.io: 26.11.23, latest, stable; GitHub release")]
  pages --> site[("GitHub Pages")]
  mut -.->|"shard caches and weights"| ci
```

Only the release App's token starts further workflows: a pull request or a
tag created with `GITHUB_TOKEN` starts none. That is why the release pull
request, the tag and the security hotfix use the App, whose key is a secret
of the environment `release`, available only to jobs on `main` and
`hotfix/**`.

## What each workflow does

| Workflow                                                    | Starts on                                                                                                                                                                                                                                                                                 | Produces                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CI (`ci.yml`)                                               | Every pull request; pushes to `main` and `hotfix/**`; every night at 01:07 UTC on `main`.                                                                                                                                                                                                 | The check „CI Gate“, required on `main` ([CI and checks](ci.md)). The nightly run runs the unit suite, the E2E suite, the image with the Compose stack and the upgrade test, and the website, without the mutation jobs.                                                                                                                                                                                                                                                                                                                            |
| Release pull request (`release-pr.yml`)                     | By hand (`workflow_dispatch`), which creates the release pull request of `main`: the release loop starts it on the owner's word; pushes to `main`, which rebuild an open one and create none; pushes to `hotfix/**`, which build theirs at once. Only with the variable `RELEASE_APP_ID`. | The branch `release/<branch>`, rebuilt from the branch, and the pull request „Release <version>“ with the `CHANGELOG.md` section, the next `VERSION`, the pull requests since the last tag and a checklist; it changes only `VERSION`, `CHANGELOG.md` and `changes/`, and is closed when nothing is new. Created as a draft and marked ready by the same run; it stays a draft while another release branch holds its version or a released hotfix is not merged back into `main`. A release pull request of `hotfix/sec-…` is set to merge itself. |
| Next image (`next-image.yml`)                               | A green CI push run on `main` of this repository.                                                                                                                                                                                                                                         | The image `next` for linux/amd64 and linux/arm64, moved only while that run is still the head of `main`; its `VERSION` holds the short commit and it carries the OCI label `org.opencontainers.image.revision`. The game shows no version for it. For a test server with `NOVA_VERSION=next`, not for the production world.                                                                                                                                                                                                                         |
| Tag a merged release (`tag.yml`)                            | A green CI push run on `main` or `hotfix/**`.                                                                                                                                                                                                                                             | When the commit changed `VERSION`: the annotated tag `<version>` (`scripts/release.sh`). After a hotfix release: the workflow „Release pull request“ started on `main` with `rebuild=true` (`workflow_dispatch`), which rebuilds an open release pull request and creates none, and for `hotfix/sec-…` the pull request „Sicherheits-Hotfix <version> zurück nach main“.                                                                                                                                                                            |
| Release (`release.yml`)                                     | A pushed tag `YY.M.MICRO`; by hand as a dry run that builds without publishing.                                                                                                                                                                                                           | After checking that CI passed for the tagged commit: the image `<version>` for linux/amd64 and linux/arm64, the GitHub release with the German changelog section, and `latest` and `stable` pointed at the newest release tag.                                                                                                                                                                                                                                                                                                                      |
| Security hotfix (`security-hotfix.yml`)                     | Every hour at minute 17; after every run of „Release“; by hand.                                                                                                                                                                                                                           | See below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Mutation tests, nightly (`mutation.yml`)                    | 02:23 UTC; by hand.                                                                                                                                                                                                                                                                       | The complete Stryker run on `main` in 12 shards (plan, shards, gate as in the CI); the incremental result of every shard, the merged report (`stryker-weights-…`) and the plan with the weights of every mutant (`stryker-state-…`) the next plans start from; the artifact `mutation-report` for 30 days. When the gate fails on `main`, it opens or updates the issue „Mutation floor missed on main“ with the files below their floor.                                                                                                           |
| Migration upgrade tests, nightly (`migrations-nightly.yml`) | 03:41 UTC; by hand.                                                                                                                                                                                                                                                                       | The upgrade test of every migration with a random seed and 1000 generated databases.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Documentation website (`pages.yml`)                         | Every push to `main`; by hand.                                                                                                                                                                                                                                                            | This site on GitHub Pages (environment `github-pages`); one deployment at a time.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

Renovate is an app, not a workflow: its `renovate/…` pull requests go
through the CI like any other, and patch updates and security fixes up to
minor merge themselves when the CI Gate is green
([Git workflow](git-workflow.md#renovate)).

## Security hotfix

A hole rated High or Critical in the published release goes to `stable` at
once, as a hotfix of the last release tag without the unreleased work of
`main` ([Branching and release](/okf/ops/branching-release.md#security-hotfix-owner-2026-11-12)).

```mermaid
flowchart TD
  scan["scan: Trivy over the image of the newest release tag"] --> plan["scripts/security-hotfix.ts plan: High or Critical holes with a fix"]
  plan -->|"no hole"| done(["nothing to do"])
  plan -->|"hole, id = hash of the fix"| state{"hotfix/sec-id already there?"}
  state -->|"released, hole still there"| issue1["issue: the hotfix did not close the hole"]
  state -->|"on its way"| wait(["wait"])
  state -->|"new, no other hotfix on its way"| start["issue „Sicherheits-Hotfix sec-id“"]
  start --> job["hotfix job: hotfix/sec-id from the tag, fixed versions or newest base image, lockfile checked"]
  job --> fixpr["pull request sec-fix/id into hotfix/sec-id, merges itself on a green CI Gate"]
  fixpr --> relpr["release pull request of hotfix/sec-id, merges itself"]
  relpr --> tag["tag.yml: tag, rebuild the release pull request of main, pull request back into main"]
  tag --> owner(["the owner merges hotfix/sec-id back into main"])
```

- The scan rates npm packages by the higher of GitHub's rating and
  Trivy's own; everything else by Trivy.
- The fix is applied again on the release tag, not cherry-picked: pnpm
  overrides and fixed versions for npm packages, the newest digest of
  `node:26-slim` and fresh Debian updates (`OS_UPDATES`) for the base image;
  the fragment says „Sicherheitsupdate“ without package names.
- One hotfix at a time: a second one from the same tag would release
  without the first fix. A release older than the release pull request
  (26.11.18 and older) gets no automatic hotfix; an issue says to release
  `main` instead.
- While a released hotfix is not merged back, the release pull request of
  `main` stays a draft: its release would drop the fix from `stable`.

## Settings the automation needs

From [Branching and release](/okf/ops/branching-release.md) (tasks of the
owner) and [Operations](/docs/operations.md#releases): the release GitHub
App with „Contents“ and „Pull requests“ read and write and the variable
`RELEASE_APP_ID`; the environment `release` with the deployment branches
`main` and `hotfix/**` and the secret `RELEASE_APP_PRIVATE_KEY`; „CI Gate“
as the required check of `main`; the merge queue of `main` (O33, #553, with
the settings in [Branching and release](/okf/ops/branching-release.md#merge-queue-of-main-553)); the rulesets „hotfix“ and

„hotfix-anlegen“; the label `kein-changelog`; „Allow auto-merge“;
Dependabot alerts on and Dependabot security updates off; the Renovate app;
GitHub Pages with the source „GitHub Actions“ for this site.
