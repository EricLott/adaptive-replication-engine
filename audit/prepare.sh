#!/usr/bin/env bash
# Ubuntu 24.04 amd64. No installer scripts or system package changes.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=${ARE_R_ROOT:-"$HOME/.local/share/adaptive-r"}
if [[ -z ${ARE_R_ROOT:-} && -d /mnt/d ]] && grep -qi microsoft /proc/version; then
  root=/mnt/d/Adaptive-R-20270101
fi
if [[ $(dpkg --print-architecture) != amd64 || $(. /etc/os-release && echo "$VERSION_CODENAME") != noble ]]; then
  echo "Use Ubuntu 24.04 amd64." >&2
  exit 1
fi
for tool in python3 bwrap prlimit apt-cache apt-get dpkg-deb; do
  command -v "$tool" >/dev/null || { echo "Missing host tool: $tool" >&2; exit 1; }
done
mkdir -p "$root"
cd "$root"
export ARE_R_ROOT="$PWD"
stage=$(mktemp -d ./runtime.XXXXXXXX)
while read -r name version digest; do
  file="${name}_${version}_amd64.deb"
  if ! apt-cache show "$name=$version" | grep -Fx "SHA256: $digest" >/dev/null; then
    echo "Pinned $name=$version is missing from the Ubuntu apt indexes, or its digest changed." >&2
    exit 1
  fi
  if [[ ! -f "$file" ]]; then
    apt-get download "$name=$version"
  fi
  printf '%s  %s\n' "$digest" "$file" | sha256sum --check
  dpkg-deb --extract "$file" "$stage"
  printf '%s %s %s\n' "$name" "$version" "$digest" >> "$stage/packages"
done <<'LOCK'
r-base-core 4.3.3-2build2 086f046230727fc896f70cfb459d693023a30a9f6877492554aa7041dac2e576
libblas3 3.12.0-3build1.1 1b0ef0ad0893ff77bf7d5ab75723771788e16137ea1efde557dbac7b7b83a758
liblapack3 3.12.0-3build1.1 05ced5049d4fd393e0ae6dc71211e7c07ed0c85e8099649d679cf4b5a1aed59b
libgfortran5 14.2.0-4ubuntu2~24.04.2 97476f3e8e20729471d7593b80b7fc5f080fe574325e738373ff9a1e66f10189
LOCK
cp "$stage/usr/lib/R/etc/Renviron.ucf" "$stage/etc/R/Renviron"
python3 -I "$here/worker.py" --check "$stage"
ln -s "$stage" "$stage.link"
mv -Tf "$stage.link" current
echo "Prepared R runtime in $PWD/$stage"
