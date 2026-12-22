#!/usr/bin/env bash
# Build SDCC → WASM. Two-pass: native build first to produce the Z80
# runtime libraries, then emscripten build to produce sdcc.wasm + sdas{z80,
# gb}.wasm + sdld.wasm. Stages everything under src/toolchains/sdcc/.
#
# Targets enabled: z80, z180, sm83 (SM83 / Game Boy), ez80. Every
# other backend (mcs51, pic*, hc08, stm8, mos6502, etc.) is disabled -
# we have no cores that need them, and disabling them halves the build.
#
# Inspired by sehugg/8bitworkshop-compilers' SDCC recipe, but adapted to
# our Node-MEMFS pattern: runtime headers/libs ship as plain files under
# share/sdcc/ and get mounted into MEMFS at call time by sdcc.js
# (matches the cc65 wrapper layout).
set -euo pipefail
. "$(dirname "$0")/_lib.sh"
require_cmd emcc
require_cmd curl
require_cmd sha256sum
require_cmd tar
require_cmd make

SDCC_VERSION="$(pin_get toolchains.sdcc version)"
SDCC_TARBALL="sdcc-src-${SDCC_VERSION}.tar.bz2"
SDCC_URL="$(pin_get toolchains.sdcc url)"
SDCC_BUILD_DIR="$BUILD_DIR/sdcc"
SDCC_SRC_DIR="$SDCC_BUILD_DIR/sdcc-${SDCC_VERSION}"
OUT="$PROJECT_DIR/src/toolchains/sdcc/wasm"
SHARE="$PROJECT_DIR/src/toolchains/sdcc/share/sdcc"

SDCC_CONFIG_PORTS=(
  --enable-z80-port
  --enable-z180-port
  --enable-sm83-port
  --enable-ez80-port
  --disable-ucsim
  --disable-r2ka-port
  --disable-r4k-port
  --disable-r5k-port
  --disable-r6k-port
  --disable-z80n-port
  --disable-r800-port
  --disable-mos65c02-port
  --disable-f8-port
  --disable-f8l-port
  --disable-mcs51-port
  --disable-r2k-port
  --disable-r3ka-port
  --disable-tlcs90-port
  --disable-ds390-port
  --disable-ds400-port
  --disable-pic14-port
  --disable-pic16-port
  --disable-hc08-port
  --disable-s08-port
  --disable-stm8-port
  --disable-pdk13-port
  --disable-pdk14-port
  --disable-pdk15-port
  --disable-pdk16-port
  --disable-mos6502-port
  --disable-doc
  --disable-libgc
)

# Disable subprojects we don't need bundled in WASM:
# - ucsim: simulator
# - packihx: standalone Intel HEX tool
# - sdcpp: SDCC's preprocessor binary (romdev uses mcpp.wasm)
# - sdcdb: debugger
# - sdbinutils: GNU binutils-style tools (we use sdas/sdld instead)
# device-lib stays ENABLED for the native pass (we need the .lib files) but
# DISABLED for the emscripten pass (we re-use the natively-built libs).
SDCC_EMCC_EXTRA_DISABLE=(
  --without-ccache
  --disable-sdcpp
  --disable-device-lib
  --disable-packihx
  --disable-sdcdb
  --disable-sdbinutils
)
# ---- step 1: download + extract ---------------------------------------------
mkdir -p "$SDCC_BUILD_DIR"
if [ ! -f "$SDCC_BUILD_DIR/$SDCC_TARBALL" ]; then
  echo "Downloading $SDCC_TARBALL ..."
  curl -fL -o "$SDCC_BUILD_DIR/$SDCC_TARBALL" "$SDCC_URL"
fi

echo "$(pin_get toolchains.sdcc sha256)  $SDCC_BUILD_DIR/$SDCC_TARBALL" | sha256sum -c -
if [ ! -d "$SDCC_SRC_DIR" ]; then
  echo "Extracting $SDCC_TARBALL ..."
  tar -xjf "$SDCC_BUILD_DIR/$SDCC_TARBALL" -C "$SDCC_BUILD_DIR"
  # SDCC's tarball extracts to a directory called just "sdcc/" not "sdcc-X.Y.Z/".
  # Rename so we can have multiple versions side by side.
  if [ -d "$SDCC_BUILD_DIR/sdcc" ] && [ ! -d "$SDCC_SRC_DIR" ]; then
    mv "$SDCC_BUILD_DIR/sdcc" "$SDCC_SRC_DIR"
  fi
fi

# ---- step 1b: our patch (toolchains.sdcc.patch in versions.json) ------------
# sdasgb links with 24-bit addresses, so an MBC5 bank n >= 256 (linked at
# n << 16 | 0x4000) wrapped onto bank n - 256. The patch makes the gb assembler
# emit 32-bit addresses (XL4); the native pass must then rebuild the sm83 libs
# with it, so a fresh apply drops the native sentinel.
PATCH_FILE="$PROJECT_DIR/$(pin_get toolchains.sdcc patch)"
if grep -q "exprmasks(4)" "$SDCC_SRC_DIR/sdas/asgb/gbmch.c"; then
  echo "SDCC patch already present (sdasgb exprmasks(4)); skipping apply."
else
  (cd "$SDCC_SRC_DIR" && patch -p1 --forward < "$PATCH_FILE")
  rm -f "$SDCC_SRC_DIR/.native-built"
  echo "Applied $PATCH_FILE"
fi

# SDCC 4.6 feeds Z80 built-in declarations through a pipe before reading
# user input. Use a MEMFS file so flex sees EOF once the preamble is read.
if ! grep -q "A seekable MEMFS file" "$SDCC_SRC_DIR/src/SDCCmain.c"; then
  (cd "$SDCC_SRC_DIR" && patch -p1 --forward < "$PROJECT_DIR/$(pin_get toolchains.sdcc preamblePatch)")
fi

# ---- step 2: native build (produces Z80 runtime libs) ----------------------
echo "Native pass: building sdcc + Z80 runtime libs ..."
cd "$SDCC_SRC_DIR"
if [ ! -f "$SDCC_SRC_DIR/.native-built" ] || [ ! -f "$SHARE/lib/ez80/ez80.lib" ]; then
  # A tree the emscripten pass already built holds WASM objects the native
  # linker cannot read (e.g. after a patch dropped the sentinel): start clean.
  if [ -f Makefile ]; then make distclean >/dev/null 2>&1 || true; fi
  ./configure "${SDCC_CONFIG_PORTS[@]}"
  make -j"$(nproc)"

  rm -rf "$SHARE/include" "$SHARE/lib"
  # Stage the runtime libs + headers BEFORE the emscripten pass touches the tree.
  # The native build leaves .lib files in device/lib/build/<port>/.
  #
  # IMPORTANT: SDCC's `device/include/` directory contains both the runtime
  # headers we want AND build artifacts (Makefile, Makefile.in, *.mk, etc.)
  # generated by `./configure`. The generated Makefile bakes in absolute
  # paths to the build host's emcc - shipping it pollutes our runtime tree
  # with the build user's $HOME. Only stage headers and device definitions.
  mkdir -p "$SHARE/include" "$SHARE/lib"
  (cd device/include && find . -type d -exec mkdir -p "$SHARE/include/{}" \;)
  (cd device/include && find . -type f \( -name "*.h" -o -name "*.inc" -o -name "*devices.txt" -o -name README \) -exec cp --parents {} "$SHARE/include/" \;)
  # Keep vendored headers free of trailing blank lines.
  sed -i '${/^$/d;}' "$SHARE/include/"{inttypes,stdio,time,wchar}.h
  for port in z80 z180 sm83 ez80; do
    mkdir -p "$SHARE/lib/$port"
    cp "device/lib/build/$port/"{crt0.rel,"$port.lib"} "$SHARE/lib/$port/"
  done
  touch "$SDCC_SRC_DIR/.native-built"
fi

# Defensive: strip any absolute-path leakage from any text-shaped file
# that might have snuck through. .h files shouldn't reference build host
# paths but check anyway - fail loudly if they do.
if grep -r "$(echo "$HOME" | sed 's/[\/&]/\\&/g')" "$SHARE/" 2>/dev/null | head -3; then
  echo "FATAL: build-host absolute path leaked into $SHARE/ - refusing to ship." >&2
  echo "Check what's in $SHARE and adjust the filter above." >&2
  exit 1
fi

# ---- step 3: emscripten build (the actual sdcc.wasm) -----------------------
echo "Emscripten pass: rebuilding sdcc.wasm + sdas{z80,gb}.wasm + sdld.wasm ..."
EMCC_LD_FLAGS="${EM_CLI_FLAGS[*]} -s ERROR_ON_UNDEFINED_SYMBOLS=0 -s USE_BOOST_HEADERS=1 -s USE_ZLIB=1"
# Clean .o files from the native pass - they're for the host arch and will
# confuse the emscripten link.
make clean || true

# `-s USE_BOOST_HEADERS=1` makes emcc fetch & install the boost headers
# into its sysroot the first time it's invoked. We need them present
# during the configure preprocess test too, so do a no-op compile to
# trigger emcc's boost port install BEFORE configure runs its header
# probes. After this, `emcc -c -include boost/graph/adjacency_list.hpp`
# resolves cleanly through emcc's sysroot.
echo "Priming emcc boost port ..."
echo "#include <boost/graph/adjacency_list.hpp>" > ./_boost_prime.cpp
echo "int main(){}" >> ./_boost_prime.cpp
emcc -s USE_BOOST_HEADERS=1 -c ./_boost_prime.cpp -o ./_boost_prime.o
rm -f ./_boost_prime.cpp ./_boost_prime.o

# Same priming for the emscripten zlib port. SDCC's configure runs a
# `checking for zlib.h` probe; under emconfigure that probe compiles against
# emcc's *sysroot*, NOT /usr/include - so native zlib1g-dev does NOT satisfy
# it. `-s USE_ZLIB=1` makes emcc fetch + install its own zlib port into the
# sysroot; prime it with a no-op compile so zlib.h is present BEFORE the
# probe runs. (Previously this "worked" only because the build host's emcc
# happened to have libz.a cached from an earlier project - invisible on a
# clean machine / in the build container. The container caught it.)
echo "Priming emcc zlib port ..."
echo "#include <zlib.h>" > ./_zlib_prime.c
echo "int main(){return 0;}" >> ./_zlib_prime.c
emcc -s USE_ZLIB=1 ./_zlib_prime.c -o ./_zlib_prime.js
rm -f ./_zlib_prime.c ./_zlib_prime.js ./_zlib_prime.wasm

emconfigure ./configure \
  --host=i686-pc-linux-gnu \
  --build=x86_64-pc-linux-gnu \
  "${SDCC_CONFIG_PORTS[@]}" \
  "${SDCC_EMCC_EXTRA_DISABLE[@]}" \
  CPPFLAGS="-s USE_BOOST_HEADERS=1 -s USE_ZLIB=1" \
  CFLAGS="-O2 -g0" \
  CXXFLAGS="-O2 -g0 -ffile-prefix-map=$(em-config CACHE)=/emscripten-cache -s USE_BOOST_HEADERS=1 -s USE_ZLIB=1" \
  EMCC_CFLAGS="-O2" \
  EMCC_LDFLAGS="$EMCC_LD_FLAGS"

# 8bitworkshop's known patch: backtrace_symbols_fd isn't usable under emscripten
# and SDCC's autoconf detection lies about it.
sed -i 's|#define HAVE_BACKTRACE_SYMBOLS_FD 1||g' sdccconf.h

# Build the main sdcc driver. The top-level Makefile under emmake also
# builds sdas/* and sdld/* (sdldz80, sdldgb) and stages them into bin/.
emmake make -j"$(nproc)" -C src \
  EMCC_CFLAGS="-O2 -s EXPORT_NAME=createSdcc" \
  LDFLAGS="$EMCC_LD_FLAGS -s EXPORT_NAME=createSdcc"

# Linker. sdld lives under sdas/linksrc (it's the same source as
# the per-port sdldz80/sdldgb/etc binaries in bin/).
emmake make -j"$(nproc)" -C sdas/linksrc \
  EMCC_CFLAGS="-O2 -s EXPORT_NAME=createSdldz80" \
  LDFLAGS="$EMCC_LD_FLAGS -s EXPORT_NAME=createSdldz80" \
  sdcc-ldz80 sdcc-ldgb

# Per-port assemblers - the top-level `make -C src` doesn't recurse into
# these in modern SDCC. Build them individually so bin/sdasz80(.wasm) +
# bin/sdasgb(.wasm) land in place. Each one is a distinct emscripten link.
emmake make -j"$(nproc)" -C sdas/asz80 \
  EMCC_CFLAGS="-O2 -s EXPORT_NAME=createSdasz80" \
  LDFLAGS="$EMCC_LD_FLAGS -s EXPORT_NAME=createSdasz80"
emmake make -j"$(nproc)" -C sdas/asgb \
  EMCC_CFLAGS="-O2 -s EXPORT_NAME=createSdasgb" \
  LDFLAGS="$EMCC_LD_FLAGS -s EXPORT_NAME=createSdasgb"

# ---- step 4: stage the .wasm + .js artifacts -------------------------------
# Emscripten produces TWO files per link: <name> (JS glue) and <name>.wasm.
# SDCC's Makefile uses extension-less target names, so we copy the JS glue
# to <name>.js for our wrapper to import as ESM. Source locations:
#   - main driver: src/sdcc + src/sdcc.wasm
#   - assemblers/linkers: bin/sdas{z80,gb} + bin/sdld{z80,gb} (+ .wasm)
mkdir -p "$OUT"
# SDCC's link step writes <name> (JS glue) + <name>.wasm. For sdld, the
# Makefile builds bin/sdld + bin/sdld.wasm once, then cp's the JS to
# sdldz80/sdldgb without copying the .wasm - they all share sdld.wasm.
# We unify by staging sdld once and using it as the linker for every port
# (the JS glue is identical; per-port behavior is selected by CLI flags).
stage_tool() {
  local src_base="$1"
  local dst_name="$2"
  local wasm_src="${3:-${src_base}.wasm}"
  if [ -f "${src_base}" ] && [ -f "${wasm_src}" ]; then
    cp "${src_base}" "$OUT/${dst_name}.js"
    cp "${wasm_src}" "$OUT/${dst_name}.wasm"
    echo "staged ${dst_name}"
  else
    echo "Missing ${src_base} or ${wasm_src}" >&2
    exit 1
  fi
}

stage_tool src/sdcc sdcc
stage_tool bin/sdasz80 sdasz80
stage_tool bin/sdasgb sdasgb
# sdldgb / sdldz80 are sdld JS glue copies; the .wasm is sdld.wasm.
stage_tool bin/sdld sdld

# Also stage into the shipping package (the same step the core recipes have),
# so a rebuild - e.g. after a patch change - reaches romdev-toolchain-sdcc
# without a separate sync. mcpp comes from build-mcpp.sh; its files stay.
PKG_DIR="$PROJECT_DIR/../romdev-toolchain-sdcc"
if [ -d "$PKG_DIR" ]; then
  mkdir -p "$PKG_DIR/wasm"
  for t in sdcc sdasz80 sdasgb sdld; do
    cp "$OUT/$t.js" "$OUT/$t.wasm" "$PKG_DIR/wasm/"
  done
  rm -rf "$PKG_DIR/share/sdcc/include" "$PKG_DIR/share/sdcc/lib"
  cp -R "$SHARE/include" "$SHARE/lib" "$PKG_DIR/share/sdcc/"
  echo "also staged into romdev-toolchain-sdcc package: $PKG_DIR"
fi

echo
echo "SDCC ${SDCC_VERSION} WASM staged at $OUT"
echo "Runtime libs + headers staged at $SHARE"
ls -lh "$OUT"
