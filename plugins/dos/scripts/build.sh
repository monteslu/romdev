#!/usr/bin/env bash
# Rebuild the three runtime payloads with emsdk 4.0.18. No native DOS tools.
set -euo pipefail
BASE="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="$(cd "$BASE/../.." && pwd)"
WORK="$(mktemp -d "$BASE/build.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
export EMCC_CORES="${JOBS:-2}" BINARYEN_CORES="${JOBS:-2}"
fetch() {
  local url="$1" sha="$2" dst="$3"
  curl --fail --location --retry 2 "$url" -o "$WORK/source"
  echo "$sha  $WORK/source" | sha256sum --check -
  mkdir -p "$dst"
  tar xf "$WORK/source" --strip-components=1 -C "$dst"
}

# Smaller fake-SDL adapter with libco, conventional RAM and no native threads.
fetch https://codeload.github.com/libretro/dosbox-svn/tar.gz/46a3164fc0f1e808ae56143d81698b00fb6b4781 \
  0ce46bf48d3d2da235e6ab06924fb6caa970dff62f8df906780e5148a74b64f2 "$WORK/dosbox"
fetch https://codeload.github.com/libretro/libretro-common/tar.gz/fa8a1b572a444fcb552007019f8caf68281108aa \
  6803ff96bada0ba968cd5d9f417a217ebeca527a0e8b849145a2183ad779faff "$WORK/dosbox/libretro/deps/common"
cd "$WORK/dosbox/libretro"
cp "$ROOT/packages/romdevtools/scripts/patches/libco-wasm/libco-wasm.c" deps/common/libco/libco.c
cp "$BASE/scripts/patches/romdev-dos.h" .
patch -p1 < "$BASE/scripts/patches/romdev.patch"
EMCC_CFLAGS="-O1 -sDISABLE_EXCEPTION_CATCHING=1 -Wno-register -Wno-narrowing" \
  make -j"$EMCC_CORES" platform=emscripten WITH_IPX=0 CC=emcc CXX=em++ AR=emar
bash "$BASE/scripts/link.sh"

fetch https://www.nasm.us/pub/nasm/releasebuilds/2.16.03/nasm-2.16.03.tar.xz \
  1412a1c760bbd05db026b6c0d1657affd6631cd0a63cddb6f73cc6d4aa616148 "$WORK/nasm"
cd "$WORK/nasm"
emconfigure ./configure --host=wasm32-unknown-emscripten
emmake make -j"$EMCC_CORES" asm/nasm.o libnasm.a CFLAGS=-O1
bash "$BASE/scripts/link-nasm.sh"

fetch https://codeload.github.com/alexfru/SmallerC/tar.gz/1865d79ce7a5ad3f8a9515a571437cee084b8b1d \
  b5df9bad7fdb2de917efd1053f5488741021292a7c9cbde4ec02afc377d4a374 "$WORK/smallerc"
cd "$WORK/smallerc"
bash "$BASE/scripts/link-smallerc.sh"
