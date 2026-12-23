#!/usr/bin/env bash
# Archive pristine pinned Git objects, never local edits or build products.
set -euo pipefail
source_dir="${1:?PPSSPP checkout required}"
dest="${2:?source tarball required}"
rev=267700baf996270cbc17dc8df31d6f817f6a25b2
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
snapshot() {
  local repo=$1 commit=$2 target=$3
  shift 3
  mkdir -p "$stage/ppsspp/$target"
  git -C "$repo" archive "$commit" "$@" | tar xf - -C "$stage/ppsspp/$target" \
    --exclude='*.exe' --exclude='*.dll' --exclude='*.a' --exclude='*.so' \
    --exclude='*.lib' --exclude='*.jar' --exclude='*.dylib' --exclude='*.apk' \
    --exclude='*.png' --exclude='*.jpg' --exclude='*.ttf' --exclude='*.zip' \
    --exclude='*.so.*' --exclude='*.o' --exclude='*.res' --exclude='*.spv' \
    --exclude='Test' --exclude='Tests' --exclude='tests' --exclude='tests-*' \
    --exclude='examples' --exclude='samples' --exclude='*.chm' --exclude='*.pdf' \
    --exclude='*.chd'  --exclude='*.iso'
  printf '%s %s\n' "$commit" "$target" >> "$stage/ppsspp/SOURCE-REVISIONS"
}
snapshot "$source_dir" "$rev" . Common Core GPU UI libretro ext ppsspp_config.h \
  headless/Compare.h android/jni/app-android.h LICENSE.TXT README.md .gitmodules assets/compat.ini
for sub in libretro/libretro-common ext/armips ext/glslang ext/SPIRV-Cross ext/rapidjson \
  ext/zstd ext/cpu_features ext/discord-rpc ext/miniupnp ext/lua ext/libchdr ext/rcheevos \
  ext/OpenXR-SDK ext/aemu_postoffice; do
  pin=$(git -C "$source_dir" rev-parse "$rev:$sub")
  snapshot "$source_dir/$sub" "$pin" "$sub"
  if [[ "$sub" = ext/armips ]]; then
    snapshot "$source_dir/$sub/ext/filesystem" "$(git -C "$source_dir/$sub" rev-parse "$pin:ext/filesystem")" "$sub/ext/filesystem"
  fi
done
# Sources of the libretro build use regular files. Drop unrelated symlinks.
find "$stage/ppsspp" -type l -delete
tar -C "$stage" --sort=name --owner=0 --group=0 --mtime=@0 -cf - ppsspp | gzip -n > "$dest"
