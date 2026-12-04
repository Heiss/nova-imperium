#!/bin/sh
# Tags a release after a successful CI push run (called by tag.yml). Since
# 2026-11-12 only a merged release pull request is a release: the tag is the
# version in VERSION, and only a commit that changed VERSION is tagged.
# NOVA_RELEASE_BRANCH is main, or hotfix/<name> for a hotfix.
set -eu

fail() {
  printf '%s\n' "$*" >&2
  exit 1
}

# Never a release after a newer one (owner, 2026-11-25, 108): gaps in the
# numbers are allowed, a version at or below the newest CalVer tag is not.
# The same two functions are in scripts/release-pr.sh and scripts/release.sh
# (each is tested alone, copied into a repository of its own).
calver_sort() { sort -t. -k1,1n -k2,2n -k3,3n; }
newest_tag() {
  git tag --list '[0-9]*.[0-9]*.[0-9]*' |
    grep -E '^[0-9]{2}\.([1-9]|1[0-2])\.(0|[1-9][0-9]*)$' | calver_sort | tail -n 1
}
# Whether CalVer $1 is strictly newer than CalVer $2, part by part as numbers.
newer_than() {
  [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | calver_sort | tail -n 1)" = "$1" ]
}

# Whether <2> is the merge-back of the released hotfix <1>, squashed into
# main (owner, 2026-11-25, 116a): the tag's commit is on a hotfix branch, and
# <2> is exactly its parent with that hotfix merged in, as the squash of
# hotfix-back/<name> (always built from the current main) is. A release
# commit of main that took the hotfix's version (O25) brings its own changes,
# so it is no merge-back and is refused as before.
# A hotfix that does not merge cleanly is merged back by hand (the job
# hotfix-back stops and names the files): <2> may then differ from the clean
# merge in the files that conflicted, and in no other file. A conflict in
# VERSION, CHANGELOG.md or changes/ is the mark of a release of main, so such
# a commit is never a merge-back (owner, 2026-12-04, #741).
merged_back() {
  git fetch --quiet origin '+refs/heads/hotfix/*:refs/remotes/origin/hotfix/*' || return 1
  [ -n "$(git branch -r --contains "$1^{commit}" --list 'origin/hotfix/*')" ] || return 1
  status=0
  merged=$(git merge-tree --write-tree --name-only --no-messages "$2^" "$1^{commit}") || status=$?
  [ "$status" -le 1 ] || return 1
  tree=$(printf '%s\n' "$merged" | head -n 1)
  [ -n "$tree" ] || return 1
  if [ "$status" -eq 0 ]; then
    [ "$tree" = "$(git rev-parse "$2^{tree}")" ]
    return
  fi
  conflicts=$(printf '%s\n' "$merged" | tail -n +2 | sed '/^$/d')
  [ -n "$conflicts" ] || return 1
  printf '%s\n' "$conflicts" | grep -Eq '^(VERSION|CHANGELOG\.md|changes/)' && return 1
  commit=$2
  set -- .
  old_ifs=$IFS
  IFS='
'
  for path in $conflicts; do set -- "$@" ":(exclude,literal)$path"; done
  IFS=$old_ifs
  git diff --quiet "$tree" "$commit^{tree}" -- "$@"
}

dry_run=false
case "$#:${1:-}" in
  0:) ;;
  1:--dry-run) dry_run=true ;;
  *) fail 'Usage: sh scripts/release.sh [--dry-run]' ;;
esac

[ -n "${NOVA_RELEASE_EXPECTED_SHA:-}" ] ||
  fail 'Release tags are created by GitHub Actions after successful CI.'
release_branch=${NOVA_RELEASE_BRANCH:-main}
case "$release_branch" in
  main|hotfix/*) ;;
  *) fail "Releases come from main or hotfix/*, not $release_branch." ;;
esac

repo=nova-imperium-game/nova-imperium
origin_pattern='^(https://github[.]com/|git@github[.]com:|ssh://git@github[.]com/)(nova-imperium-game|heiss)/nova-imperium([.]git)?/?$'
branch=$(git branch --show-current)
[ "$branch" = "$release_branch" ] || fail "Switch to $release_branch before creating a release."
changes=$(git status --porcelain)
[ -z "$changes" ] || fail 'Commit or stash local changes before creating a release.'
fetch_url=$(git remote get-url --all origin)
push_url=$(git remote get-url --push --all origin)
# Exactly one fetch URL and one push URL must match.
if ! printf '%s\n' "$fetch_url" "$push_url" |
  awk -v pattern="$origin_pattern" 'tolower($0) ~ pattern { valid++ } END { exit !(NR == 2 && valid == 2) }'; then
  fail "Set origin to the canonical GitHub repository ($repo)."
fi

git fetch --tags origin "$release_branch"
tip=$(git rev-parse 'FETCH_HEAD^{commit}')
commit=$(git rev-parse "$NOVA_RELEASE_EXPECTED_SHA^{commit}")
# The CI run's own commit is tagged, also when the branch has moved on since:
# a pull request merged right after the release must not drop its tag.
git merge-base --is-ancestor "$commit" "$tip" ||
  fail "$commit is not on $release_branch: no tag."
# Only the merge of a release pull request changes VERSION.
if git diff --quiet "$commit^" "$commit" -- VERSION; then
  printf '%s\n' 'VERSION is unchanged: no release pull request, no tag.'
  exit 0
fi
git merge-base --is-ancestor HEAD "$tip" ||
  fail "Local $release_branch has commits that are not on origin/$release_branch."

# Let GitHub filter by commit, workflow, branch, event and successful status.
api="https://api.github.com/repos/$repo/actions/workflows/ci.yml/runs"
set --
if [ -n "${NOVA_RELEASE_CI_TOKEN:-}" ]; then
  set -- --header "Authorization: Bearer $NOVA_RELEASE_CI_TOKEN"
fi
result=$(curl --fail --silent --show-error --max-time 15 "$@" \
  "$api?branch=$release_branch&event=push&head_sha=$commit&status=success&per_page=1") ||
  fail 'Could not check GitHub CI.'
successful_runs='^[[:space:]]*\{[[:space:]]*"total_count"[[:space:]]*:[[:space:]]*[1-9][0-9]*[[:space:]]*,'
short_commit=$(printf '%.7s' "$commit")
printf '%s' "$result" | tr '\r\n' '  ' | grep -Eq "$successful_runs" ||
  fail "Wait for successful CI on $release_branch at $short_commit. https://github.com/$repo/actions/workflows/ci.yml"

tag=$(git show "$commit:VERSION" | tr -d '[:space:]')
printf '%s' "$tag" | grep -Eq '^[0-9]{2}\.([1-9]|1[0-2])\.(0|[1-9][0-9]*)$' ||
  fail "VERSION holds \"$tag\", not CalVer YY.M.MICRO."
existing=''
if git rev-parse -q --verify "refs/tags/$tag" > /dev/null; then
  if [ "$(git rev-parse "$tag^{commit}")" = "$commit" ]; then
    existing=$tag
  elif git merge-base --is-ancestor "$tag^{commit}" "$commit" ||
    merged_back "$tag" "$commit"; then
    # A hotfix merged back into main carries the hotfix's VERSION, as a
    # merge or squashed (116a).
    printf '%s\n' "$tag is the release of a merged-back hotfix: nothing to tag."
    exit 0
  else
    # A hotfix released the version first, while this release head was
    # green and merged in the window before its rebuild (O25): the release
    # commit stays untagged and this job red. Only the owner's word starts a
    # release pull request (#387), so the message names the way out.
    fail "$tag is already the tag of another release: this release is not tagged. Recovery: a new release pull request of $release_branch on the owner's word (workflow \"Release pull request\"), which takes the next free version."
  fi
fi

# A new tag only for a version newer than every release: a merge that
# slipped past the CI of the release head is never tagged, so nothing is
# published and no alias moves (owner, 2026-11-25, 108).
if [ -z "$existing" ]; then
  newest=$(newest_tag)
  if [ -n "$newest" ] && ! newer_than "$tag" "$newest"; then
    fail "$tag is not newer than the newest release $newest: this release is not tagged, a release is never published after a newer one. Recovery: a new release pull request of $release_branch on the owner's word (workflow \"Release pull request\"), which takes the next free version."
  fi
fi

if "$dry_run"; then
  printf 'Would push %s for %.7s.\n' "$tag" "$commit"
  exit 0
fi

if [ -z "$existing" ]; then git tag -a "$tag" "$commit" -m "Release $tag"; fi
git push origin "refs/tags/$tag" ||
  fail "Could not push $tag. Retry with: git push origin refs/tags/$tag"
printf 'Release tag %s is on GitHub (%.7s).\n' "$tag" "$commit"
