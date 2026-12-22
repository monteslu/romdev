#!/usr/bin/env bash
# Build the sh-elf cross-toolchain (binutils + gcc + newlib + libgcc)
# natively, into build/sh-toolchain/install/. STAGE 1 of the Dreamcast C tier.
#
# Build native xgcc first for libgcc. build-sh-wasm-tools.sh builds
# the WebAssembly frontend and assembler/linker separately.
# Dreamcast uses little-endian SH-4 with single-precision floating point.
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
TARGET=sh-elf

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ROOT="${ROMDEV_BUILD_DIR:-$PROJECT_DIR/build}/sh-toolchain"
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
    --with-endian=little --with-cpu=m4-single-only \
    --disable-shared --disable-threads --disable-libssp \
    --disable-libstdcxx --without-headers --with-newlib --with-system-zlib
  make -j"$NCPU" all-gcc; make install-gcc
  cd "$SRC_DIR"
fi

# ── 3. newlib (target C library, built with the new gcc) ────────────
# -ffile-prefix-map: newlib's assert() strings bake __FILE__ into .rodata, so
# without this the BUILDER'S absolute source path ships inside libc.a. Rewrite
# it to a stable prefix that carries no information about this machine.
NEWLIB_TARGET_CFLAGS="-Wno-implicit-function-declaration -Wno-int-conversion -Wno-return-mismatch -Wno-implicit-int -ffile-prefix-map=$SRC_DIR=/newlib"
if [ ! -f "$PREFIX/$TARGET/lib/libc.a" ]; then
  rm -rf build-newlib; mkdir build-newlib; cd build-newlib
  "$SRC_DIR/newlib-$NEWLIB_VER/configure" \
    --target="$TARGET" --prefix="$PREFIX" \
    --disable-nls --disable-multilib
  make -j"$NCPU" CFLAGS_FOR_TARGET="$NEWLIB_TARGET_CFLAGS"; make install
  cd "$SRC_DIR"
fi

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
