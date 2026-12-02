#!/bin/sh
# The Debian packages that own the libraries of layer 1 (#594 part 4b2). The
# runtime image is `scratch` and has no package database, so Trivy sees no
# hole in these packages. This records, for the files of <libs-file> (one
# absolute path per line, as `ldd` names them):
#   <out-dir>/shipped-files.txt          file, package and version (tabs)
#   <out-dir>/var/lib/dpkg/status        the dpkg entries of exactly these packages
#   <out-dir>/etc/os-release             the operating system
# Trivy reads the last two as a root file system and makes the SBOM of it; the
# first one is checked against the image by scripts/os-coverage.ts. A library
# without exactly one owner stops the build.
set -eu

libs="$1"
out="$2"
mkdir -p "$out/var/lib/dpkg" "$out/etc"
: > "$out/shipped-files.txt"
packages="$(mktemp)"

while read -r lib; do
  # The path as `ldd` names it, then the resolved one (usr-merge: the dpkg
  # database may list a file under /usr/lib or under /lib; a diversion line
  # is no owner).
  found=
  for path in "$lib" "$(readlink -f "$lib")"; do
    found="$(dpkg-query -S "$path" 2> /dev/null | grep -v '^diversion by' || true)"
    [ -n "$found" ] && break
  done
  if [ "$(printf '%s\n' "$found" | grep -c .)" != 1 ]; then
    echo "$lib has no single Debian package as owner: ${found:-none}" >&2
    exit 1
  fi
  case "$found" in
    *,*) echo "$lib has several owners: $found" >&2; exit 1 ;;
  esac
  owner="${found%%: *}"
  version="$(dpkg-query -W -f='${Version}' "$owner")"
  printf '%s\t%s\t%s\n' "$lib" "${owner%%:*}" "$version" >> "$out/shipped-files.txt"
  echo "$owner" >> "$packages"
done < "$libs"

# shellcheck disable=SC2046 # one argument per package
dpkg-query -s $(sort -u "$packages") > "$out/var/lib/dpkg/status"
cp -L /etc/os-release "$out/etc/os-release"
rm -f "$packages"
test -s "$out/var/lib/dpkg/status"
test -s "$out/etc/os-release"
