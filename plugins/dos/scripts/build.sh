#!/usr/bin/env bash
# Rebuild the four runtime payloads with emsdk 4.0.18. No native DOS tools.
set -euo pipefail
BASE="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="$(cd "$BASE/../.." && pwd)"
WORK="$(mktemp -d "$BASE/build.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
export EMCC_CORES="${JOBS:-2}" BINARYEN_CORES="${JOBS:-2}"
fetch() {
  local url="$1" sha="$2" dst="$3"
  local name="${dst##*/}.tar.gz"
  if [[ $url == *.tar.xz ]]; then name="${dst##*/}.tar.xz"; fi
  local file="$BASE/source/$name"
  mkdir -p "$BASE/source"
  # Cache names stay stable across upgrades. Replace stale sources only after verification.
  if [[ ! -f "$file" ]] || ! echo "$sha  $file" | sha256sum --check --status -; then
    curl --fail --location --retry 2 "$url" -o "$WORK/source"
    echo "$sha  $WORK/source" | sha256sum --check -
    mv "$WORK/source" "$file"
  fi
  echo "$sha  $file" | sha256sum --check -
  mkdir -p "$dst"
  tar xf "$file" --strip-components=1 -C "$dst"
}

# Smaller fake-SDL adapter with libco, conventional RAM and no native threads.
fetch https://codeload.github.com/libretro/dosbox-svn/tar.gz/cde336e86fb71a036a560912f6fa19aa6aa3ac41 \
  a365b30086457c20f6fb308171de18b24ca67b90ee05d6accdc6c5270a7e7dcf "$WORK/dosbox"
fetch https://codeload.github.com/libretro/libretro-common/tar.gz/fa8a1b572a444fcb552007019f8caf68281108aa \
  6803ff96bada0ba968cd5d9f417a217ebeca527a0e8b849145a2183ad779faff "$WORK/dosbox/libretro/deps/common"
cd "$WORK/dosbox/libretro"
if [[ -f "$ROOT/packages/romdevtools/scripts/patches/libco-wasm/libco-wasm.c" ]]; then
  cp "$ROOT/packages/romdevtools/scripts/patches/libco-wasm/libco-wasm.c" "$BASE/source/"
fi
cp "$BASE/source/libco-wasm.c" deps/common/libco/libco.c
cp "$BASE/scripts/patches/romdev-dos.h" .
patch -p1 < "$BASE/scripts/patches/romdev.patch"
EMCC_CFLAGS="-O1 -sDISABLE_EXCEPTION_CATCHING=1 -Wno-register -Wno-narrowing" \
  make -j"$EMCC_CORES" platform=emscripten WITH_IPX=0 CC=emcc CXX=em++ AR=emar
bash "$BASE/scripts/link.sh"

fetch https://www.nasm.us/pub/nasm/releasebuilds/3.02/nasm-3.02.tar.xz \
  87336eba53b4acfe917424ab5d500d2b0054d9f5148d35c2273ccf2cfb712f0d "$WORK/nasm"
cd "$WORK/nasm"
# Use the zlib objects in the pinned NASM source archive.
emconfigure ./configure --host=wasm32-unknown-emscripten --without-zlib
# Pin nasmlib/ver.c __DATE__ to the NASM release archive timestamp.
SOURCE_DATE_EPOCH=1782704677 \
emmake make -j"$EMCC_CORES" asm/nasm.o disasm/ndisasm.o libasm.a libdis.a libnasm.a CFLAGS=-O1
bash "$BASE/scripts/link-nasm.sh"

# Ship the compiler sources and license, excluding upstream executables.
if [[ ! -f "$BASE/source/smallerc/v0100/smlrc.c" || ! -f "$BASE/source/smallerc/v0100/fp.c" || ! -f "$BASE/source/smallerc/v0100/cgx86.c" || ! -f "$BASE/source/smallerc/v0100/cgmips.c" ]]; then
  fetch https://codeload.github.com/alexfru/SmallerC/tar.gz/1865d79ce7a5ad3f8a9515a571437cee084b8b1d \
  b5df9bad7fdb2de917efd1053f5488741021292a7c9cbde4ec02afc377d4a374 "$WORK/smallerc"
  mkdir -p "$BASE/source/smallerc/v0100"
  cp "$WORK/smallerc/v0100/"{smlrc,cgx86,cgmips,fp}.c "$BASE/source/smallerc/v0100/"
  cp "$WORK/smallerc/license.txt" "$BASE/source/smallerc/"
fi
cd "$BASE/source/smallerc"
echo "3a027b1142c676b1fce61b53fc11fde2ebe289ab83420d9cf17a30d6c9f3a493  v0100/smlrc.c" | sha256sum --check -
echo "70af8982cfc782514faecd85c55792c2eb90c208c5e1e6bff06bc0844f458ba8  license.txt" | sha256sum --check -
echo "4cd6ea3b061b280df9ea4ae47c3d5550e1324a1109e3ea9b7892df7b82b49780  v0100/fp.c" | sha256sum --check
echo "b65430341635b15516c7199eae92980939831e01f81c6272dee90d368a936a0a  v0100/cgx86.c" | sha256sum --check
echo "15835f60211d12c9fece89cecc53f356014d7a63c542ea1503dab8e3d3ea02a5  v0100/cgmips.c" | sha256sum --check
bash "$BASE/scripts/link-smallerc.sh"
