#!/usr/bin/env bash
set -euo pipefail
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
read -r repository branch revision patch toolchain < <(python3 - "$root/sources.json" <<'PY'
import json, sys
with open(sys.argv[1]) as file:
    sources = json.load(file)
wm = sources["shojiwm"]
print(wm["repository"], wm["branch"], wm["revision"], wm["patch"], sources["reference_runtime"]["rust_for_shojiwm"])
PY
)
mkdir -p "$root/.build"
checkout="$(mktemp -d "$root/.build/shojiwm.XXXXXX")"
git clone --branch "$branch" "$repository" "$checkout"
git -C "$checkout" checkout --detach "$revision"
git -C "$checkout" apply "$root/$patch"
echo "Building upstream ShojiWM $revision with $patch and Rust $toolchain."
(cd "$checkout" && cargo +"$toolchain" build --locked --release -p shoji_wm -p xdg-desktop-portal-shojiwm)
echo "Build ready in $checkout"
echo "Review upstream dist/install.sh, then install the system components:"
printf 'cd %q && ./dist/install.sh --no-build --no-config\n' "$checkout"
