#!/usr/bin/env bash
# STAGE 2 of the Dreamcast C tier: compile the sh-elf toolchain components
# (cc1, sh-elf-as, sh-elf-ld, sh-elf-objcopy, sh-elf-objdump) to WASM
# via emcc. Mirrors build-m68k-wasm-tools.sh exactly.
#
# Requires STAGE 1 (build-sh-toolchain.sh) to have produced the native
# toolchain + the gcc/binutils source trees under build/sh-toolchain/src.
#
# Flow: 1) WASM prereq libs (GMP/MPFR/MPC/ISL via emconfigure)
#       2) configure gcc --host=wasm32-unknown-emscripten → cc1.wasm
#       3) configure binutils --host=wasm32-unknown-emscripten → as/ld/objcopy/objdump
#       4) wrap each WASM binary in our MODULARIZE/EXPORT_ES6 shell
#       5) stage to src/toolchains/sh-elf-gcc/wasm/ + the package
set -euo pipefail
. "$(dirname "$0")/_lib.sh" 2>/dev/null || true
. "$(dirname "$0")/_versions.sh"
command -v emcc >/dev/null || { echo "emcc required (source emsdk_env.sh)"; exit 1; }

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ROOT="${ROMDEV_BUILD_DIR:-$PROJECT_DIR/build}/sh-toolchain"
SRC_DIR="$ROOT/src"
WASM_PREFIX="$ROOT/wasm-deps"
# Builder paths reach the binaries through __FILE__ (gcc/gmp/mpfr/isl assertions)
# and through the configured prefix (default search dirs). Map the whole tree
# to /romdev and configure with --prefix=/romdev so neither carries this
# machine's paths. The prefix is never installed to: the tools are relinked
# from the build dirs, and romdev passes every include and library path.
MAP="-ffile-prefix-map=$ROOT=/romdev"
NCPU="${JOBS:-$(nproc)}"
OUT="$PROJECT_DIR/src/toolchains/sh-elf-gcc/wasm"
PKG_OUT="$PROJECT_DIR/../romdev-toolchain-sh-gcc/wasm"
mkdir -p "$WASM_PREFIX" "$OUT" "$PKG_OUT"

GMP_VER=6.3.0; MPFR_VER=4.2.1; MPC_VER=1.3.1; ISL_VER=0.24
GCC_VER="$(pin_version heavy_toolchains.gcc)"; BINUTILS_VER="$(pin_version heavy_toolchains.binutils)"
# cc1 includes zlib.h even with LTO disabled. Populate a fresh SDK cache.
emcc --use-port=zlib -E -x c /dev/null -o /dev/null
TARGET=sh-elf

cd "$SRC_DIR"
for url in \
  "https://ftp.gnu.org/gnu/gmp/gmp-$GMP_VER.tar.xz" \
  "https://ftp.gnu.org/gnu/mpfr/mpfr-$MPFR_VER.tar.xz" \
  "https://gcc.gnu.org/pub/gcc/infrastructure/mpc-$MPC_VER.tar.gz" \
  "https://gcc.gnu.org/pub/gcc/infrastructure/isl-$ISL_VER.tar.bz2"; do
  f="${url##*/}"; [ -f "$f" ] || wget -q "$url"
done
[ -d "gmp-$GMP_VER" ]  || tar xf "gmp-$GMP_VER.tar.xz"
[ -d "mpfr-$MPFR_VER" ] || tar xf "mpfr-$MPFR_VER.tar.xz"
[ -d "mpc-$MPC_VER" ]  || tar xf "mpc-$MPC_VER.tar.gz"
[ -d "isl-$ISL_VER" ]  || tar xf "isl-$ISL_VER.tar.bz2"

# ── 1. WASM prereq libs ─────────────────────────────────────────────
if [ ! -f "$WASM_PREFIX/lib/libgmp.a" ]; then
  cd "$ROOT"; rm -rf build-wasm-gmp; mkdir build-wasm-gmp; cd build-wasm-gmp
  emconfigure "$SRC_DIR/gmp-$GMP_VER/configure" --prefix="$WASM_PREFIX" CPPFLAGS="$MAP" \
    --disable-shared --enable-static --host=none-none-none
  emmake make -j"$NCPU"; emmake make install
fi
if [ ! -f "$WASM_PREFIX/lib/libmpfr.a" ]; then
  cd "$ROOT"; rm -rf build-wasm-mpfr; mkdir build-wasm-mpfr; cd build-wasm-mpfr
  emconfigure "$SRC_DIR/mpfr-$MPFR_VER/configure" --prefix="$WASM_PREFIX" CPPFLAGS="$MAP" \
    --with-gmp="$WASM_PREFIX" --disable-shared --enable-static --host=none-none-none
  emmake make -j"$NCPU"; emmake make install
fi
if [ ! -f "$WASM_PREFIX/lib/libmpc.a" ]; then
  cd "$ROOT"; rm -rf build-wasm-mpc; mkdir build-wasm-mpc; cd build-wasm-mpc
  emconfigure "$SRC_DIR/mpc-$MPC_VER/configure" --prefix="$WASM_PREFIX" CPPFLAGS="$MAP" \
    --with-gmp="$WASM_PREFIX" --with-mpfr="$WASM_PREFIX" \
    --disable-shared --enable-static --host=none-none-none
  emmake make -j"$NCPU"; emmake make install
fi
if [ ! -f "$WASM_PREFIX/lib/libisl.a" ]; then
  cd "$ROOT"; rm -rf build-wasm-isl; mkdir build-wasm-isl; cd build-wasm-isl
  emconfigure "$SRC_DIR/isl-$ISL_VER/configure" --prefix="$WASM_PREFIX" CPPFLAGS="$MAP" \
    --with-gmp-prefix="$WASM_PREFIX" --disable-shared --enable-static --host=none-none-none
  emmake make -j"$NCPU"; emmake make install
fi

# emscripten's libc DECLARES psignal (const char*), but gcc's libiberty defines it
# (char*) under #ifndef HAVE_PSIGNAL → "conflicting types" building strsignal.o.
# The autoconf-cache route didn't stick (libiberty re-probes), so patch the source:
# disable libiberty's psignal outright (emscripten provides it). Idempotent.
if ! grep -q "romdev: emscripten libc provides psignal" "$SRC_DIR/gcc-$GCC_VER/libiberty/strsignal.c"; then
  sed -i 's/#ifndef HAVE_PSIGNAL/#if 0 \/* romdev: emscripten libc provides psignal *\//' \
    "$SRC_DIR/gcc-$GCC_VER/libiberty/strsignal.c"
fi
PSIGNAL_CACHE=""

# ── 2. cc1 as WASM ──────────────────────────────────────────────────
if [ ! -f "$ROOT/build-wasm-gcc/gcc/cc1.wasm" ]; then
  cd "$ROOT"; mkdir -p build-wasm-gcc; cd build-wasm-gcc
    # -ffile-prefix-map keeps the builder's absolute source path OUT of the
    # binary. It must never be scrubbed afterwards: the linker suffix-shares
    # those path strings with short literals (a 1-char register name can BE the
    # tail of ".../foo.h"), so an in-place rewrite silently corrupts unrelated
    # data. See never-byte-edit-prebuilt-binaries.
  [ -f Makefile ] || env $PSIGNAL_CACHE emconfigure "$SRC_DIR/gcc-$GCC_VER/configure" \
    CFLAGS="-O2 $MAP" \
    CXXFLAGS="-O2 $MAP" \
    --target=$TARGET --prefix=/romdev \
    --host=wasm32-unknown-emscripten --build="$(gcc -dumpmachine)" \
    --enable-languages=c --disable-nls --disable-multilib \
    --disable-shared --disable-threads --disable-libssp --disable-libstdcxx \
    --disable-bootstrap --without-headers --with-newlib \
    --with-gmp="$WASM_PREFIX" --with-mpfr="$WASM_PREFIX" \
    --with-mpc="$WASM_PREFIX" --with-isl="$WASM_PREFIX" --with-system-zlib
  # Build JUST cc1 (the C frontend we need), NOT all-gcc - the aux tools
  # (gcov-tool, lto-plugin) reference ftw/liblto_plugin.so that emscripten lacks
  # and abort the whole all-gcc target. cc1 is self-contained.
  #
  # cc1 has two classes of prerequisite:
  #   - BUILD-side (native gcc) gen* tools → need the build-side support libs.
  #     `all-build` builds those (build-x86_64-linux-gnu/{libiberty,libcpp}).
  #   - HOST-side (WASM) support libs cc1 links against: ../libcpp/libcpp.a,
  #     ../libiberty/libiberty.a, ../libdecnumber, ../libbacktrace. The gcc top
  #     makefile configures these HOST dirs lazily - `make cc1` from gcc/ does NOT
  #     trigger their *configure*, so we must configure+build them explicitly via
  #     the top-level all-<dir> targets FIRST (configure-<dir> alone is a no-op stub;
  #     all-<dir> depends on configure-<dir> and actually runs it).
  emmake make -j"$NCPU" all-build
  emmake make -j"$NCPU" all-libcpp all-libiberty all-libdecnumber all-libbacktrace
  emmake make -j"$NCPU" configure-gcc
  # configargs.h records the configure command line (CFLAGS with the prefix map,
  # --with-gmp=...); keep the builder's paths out of it as the prefix map does
  # for sources.
  sed -i "s|$ROOT|/romdev|g" gcc/configargs.h
  if grep -q "$ROOT" gcc/configargs.h; then echo "FATAL: builder path left in configargs.h" >&2; exit 1; fi
  # cc1: gcc/Makefile sets CC_FOR_BUILD=$(CC) - and emconfigure made $(CC)=emcc, so the
  # BUILD-side gen tools (genchecksum/genhooks/genmodes/...) would be built+linked as WASM
  # and fail (they must RUN natively during the build to GENERATE cc1's sources). Force
  # the build-tool compiler back to the native host gcc/g++ so the gen tools are native
  # while cc1 itself still cross-compiles to WASM via $(CC)=emcc for non-build objects.
  # Only override the build-tool COMPILER (CC/CXX_FOR_BUILD); do NOT clear BUILD_*FLAGS -
  # the gen tools need the version -D defines (BASEVER/DEVPHASE/DATESTAMP) the Makefile
  # injects via BUILD_CPPFLAGS, and clearing them breaks genversion/genchecksum.
  ( cd gcc && emmake make -j"$NCPU" cc1 \
      CC_FOR_BUILD=gcc CXX_FOR_BUILD=g++ )
fi

# ── 3. binutils as WASM ─────────────────────────────────────────────
# binutils has its OWN libiberty/strsignal.c - patch it too (same psignal fix).
if ! grep -q "romdev: emscripten libc provides psignal" "$SRC_DIR/binutils-$BINUTILS_VER/libiberty/strsignal.c"; then
  sed -i 's/#ifndef HAVE_PSIGNAL/#if 0 \/* romdev: emscripten libc provides psignal *\//' \
    "$SRC_DIR/binutils-$BINUTILS_VER/libiberty/strsignal.c"
fi
if [ ! -f "$ROOT/build-wasm-binutils/gas/as-new.wasm" ]; then
  cd "$ROOT"; mkdir -p build-wasm-binutils; cd build-wasm-binutils
  [ -f Makefile ] || emconfigure "$SRC_DIR/binutils-$BINUTILS_VER/configure" \
    CFLAGS="-O2 $MAP" \
    CXXFLAGS="-O2 $MAP" \
    --target=$TARGET --prefix=/romdev \
    --host=wasm32-unknown-emscripten --build="$(gcc -dumpmachine)" \
    --disable-nls --disable-werror --disable-multilib
  # Build the support libs then the tool subdirs via the TOP makefile (all-gas /
  # all-ld / all-binutils configure + build their subdirs; a bare `all` would also
  # pull in gprofng/aux tools that reference ftw etc. and abort).
  emmake make -j"$NCPU" all-libiberty all-bfd all-opcodes all-libsframe all-libctf
  emmake make -j"$NCPU" all-gas all-ld all-binutils
fi

# ── 4. Wrap + stage ─────────────────────────────────────────────────
# Each tool is RE-LINKED through its own Makefile with the MODULARIZE/EXPORT_ES6
# knobs injected via LDFLAGS - NOT `emcc <built>` directly, because the tool's
# object list (libbackend.a + the per-language objects for cc1, etc.) is known
# only to the Makefile. Output goes straight to the staging dir.
# GCC can exceed Emscripten’s default stack during optimization. Match ARM.
KNOBS_BASE="-O2 -g0 -s MODULARIZE=1 -s EXPORT_ES6=1 -s ALLOW_MEMORY_GROWTH=1 -s INITIAL_MEMORY=268435456 -s STACK_SIZE=8388608 -s EXIT_RUNTIME=1 -s INVOKE_RUN=0 -s ENVIRONMENT=node -s EXPORTED_RUNTIME_METHODS=callMain,FS"

relink() { # <build-subdir> <make-target> <out-name> <export-name>
  local sub="$1" tgt="$2" out="$3" exp="$4"
  echo "  re-linking + staging $out"
  ( cd "$sub" && rm -f "$tgt" "$tgt.wasm" && \
    emmake make "$tgt" LDFLAGS="$KNOBS_BASE -s EXPORT_NAME=$exp" )
  cp "$sub/$tgt"      "$OUT/$out.mjs"
  cp "$sub/$tgt.wasm" "$OUT/$out.wasm"
  cp "$OUT/$out.mjs" "$OUT/$out.wasm" "$PKG_OUT/" 2>/dev/null || true
}
relink "$ROOT/build-wasm-gcc/gcc"        cc1     cc1              createMipsCc1
relink "$ROOT/build-wasm-binutils/gas"   as-new  sh-elf-as      createMipsAs
relink "$ROOT/build-wasm-binutils/ld"    ld-new  sh-elf-ld      createMipsLd
relink "$ROOT/build-wasm-binutils/binutils" objcopy sh-elf-objcopy createMipsObjcopy
relink "$ROOT/build-wasm-binutils/binutils" objdump sh-elf-objdump createMipsObjdump

echo "STAGE 2 complete. sh-elf tools staged → $OUT/"
