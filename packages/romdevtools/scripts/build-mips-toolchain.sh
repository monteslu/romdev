#!/usr/bin/env bash
# Build the mips-elf cross-toolchain (binutils + gcc + newlib + libgcc)
# natively, into build/mips-toolchain/install/. STAGE 1 of the N64/PS1 C tier.
#
# Mirrors build-m68k-toolchain.sh exactly (same bootstrap reason: gcc must run
# its in-progress native xgcc to build libgcc, so STAGE 1 is native; STAGE 2
# re-compiles cc1/as/ld to WASM via build-mips-wasm-tools.sh).
#
# Target: mips-elf, big-endian default (N64 R4300). PS1 (R3000, little-endian)
# is reached from the SAME toolchain with -EL -mabi=32. libdragon (N64) and
# PSn00bSDK (PS1) build on top in STAGE 3.
#
# Pins (modern libdragon / PsyQ-free practice):
#   binutils 2.47   gcc 14.4.0   newlib 4.6.0
# Host deps: gawk texinfo libgmp-dev libmpfr-dev libmpc-dev libisl-dev
# ~30-60 min, ~5 GB disk.
set -euo pipefail
. "$(dirname "$0")/_lib.sh" 2>/dev/null || true
. "$(dirname "$0")/_versions.sh"
command -v make >/dev/null || { echo "make required"; exit 1; }
command -v gcc >/dev/null || { echo "gcc required"; exit 1; }
command -v makeinfo >/dev/null || { echo "makeinfo (texinfo) required"; exit 1; }

BINUTILS_VER="$(pin_version heavy_toolchains.binutils)"
GCC_VER="$(pin_version heavy_toolchains.gcc)"
NEWLIB_VER="$(pin_version heavy_toolchains.newlib)"
TARGET=mips-elf

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ROOT="${ROMDEV_BUILD_DIR:-$PROJECT_DIR/build}/mips-toolchain"
SRC_DIR="$ROOT/src"
PREFIX="$ROOT/install"
NCPU="${JOBS:-$(nproc)}"
mkdir -p "$SRC_DIR" "$PREFIX"
cd "$SRC_DIR"

# GCC 15 defaults to C23, where `static_assert` is a keyword; binutils 2.47's
# opcodes/mips-formats.h uses `static_assert` as an identifier (typedef name).
# Force gnu11 for the HOST-compiler builds so it parses. (Doesn't affect the
# generated MIPS code - only how the toolchain itself is compiled.)
export CFLAGS="-std=gnu11 ${CFLAGS:-}"
export CXXFLAGS="-std=gnu++11 ${CXXFLAGS:-}"

# ── Fetch + extract ─────────────────────────────────────────────────
if [ ! -d "binutils-$BINUTILS_VER" ]; then
  fetch_pinned_tarball heavy_toolchains.binutils "binutils-$BINUTILS_VER.tar.xz"
  tar xf "binutils-$BINUTILS_VER.tar.xz"
fi
if [ ! -d "gcc-$GCC_VER" ]; then
  fetch_pinned_tarball heavy_toolchains.gcc "gcc-$GCC_VER.tar.xz"
  tar xf "gcc-$GCC_VER.tar.xz"
fi
if [ ! -d "newlib-$NEWLIB_VER" ]; then
  fetch_pinned_tarball heavy_toolchains.newlib "newlib-$NEWLIB_VER.tar.gz"
  tar xf "newlib-$NEWLIB_VER.tar.gz"
fi

export PATH="$PREFIX/bin:$PATH"

# ── 1. binutils ─────────────────────────────────────────────────────
if [ ! -x "$PREFIX/bin/$TARGET-as" ]; then
  rm -rf build-binutils; mkdir build-binutils; cd build-binutils
  "$SRC_DIR/binutils-$BINUTILS_VER/configure" \
    --target="$TARGET" --prefix="$PREFIX" \
    --disable-nls --disable-werror --disable-multilib
  make -j"$NCPU"; make install
  cd "$SRC_DIR"
fi

# ── 2. gcc (stage 1: C compiler, no target libs yet) ────────────────
if [ ! -x "$PREFIX/bin/$TARGET-gcc" ]; then
  rm -rf build-gcc; mkdir build-gcc; cd build-gcc
  "$SRC_DIR/gcc-$GCC_VER/configure" \
    --target="$TARGET" --prefix="$PREFIX" \
    --enable-languages=c --disable-nls --disable-multilib \
    --disable-shared --disable-threads --disable-libssp \
    --disable-libstdcxx --without-headers --with-newlib --with-system-zlib
  make -j"$NCPU" all-gcc; make install-gcc
  cd "$SRC_DIR"
fi

# ── 3. newlib (target C library, built with the new gcc) ────────────
# Console startup code replaces libgloss. Its generic MIPS HAL requires
# CP0 definitions that don't apply to these consoles. Build both byte orders.
NEWLIB_TARGET_CFLAGS="-O2 -ffile-prefix-map=$SRC_DIR=/newlib"
for endian in be el; do
  dest="$PREFIX"
  flags="-EB"
  if [ "$endian" = el ]; then dest="$PREFIX/el"; flags="-EL"; fi
  if [ ! -f "$dest/$TARGET/lib/libc.a" ]; then
    mkdir -p "build-newlib-$endian"; cd "build-newlib-$endian"
    "$SRC_DIR/newlib-$NEWLIB_VER/configure" \
      --target="$TARGET" --prefix="$dest" \
      --disable-nls --disable-multilib --disable-libgloss
    make -j"$NCPU" CFLAGS_FOR_TARGET="$NEWLIB_TARGET_CFLAGS $flags" ASFLAGS_FOR_TARGET="$flags"
    make install
    cd "$SRC_DIR"
  fi
done

# ── 4. libgcc (needs newlib headers) ────────────────────────────────
# libgcc keeps its DWARF (the configure default -g -O2), and DWARF records the
# source, build and install directories; map the whole tree to /romdev so the
# shipped libgcc.a carries no builder path.
LIBGCC_TARGET_CFLAGS="-g -O2 -ffile-prefix-map=$ROOT=/romdev"
if [ ! -f "$PREFIX/lib/gcc/$TARGET/$GCC_VER/libgcc.a" ]; then
  cd build-gcc
  make -j"$NCPU" all-target-libgcc CFLAGS_FOR_TARGET="$LIBGCC_TARGET_CFLAGS"; make install-target-libgcc
  cd "$SRC_DIR"
fi

echo "STAGE 1 done: $PREFIX/bin/$TARGET-gcc"
"$PREFIX/bin/$TARGET-gcc" --version | head -1
