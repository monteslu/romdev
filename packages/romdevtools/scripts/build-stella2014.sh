#!/usr/bin/env bash
# Build stella2014 (Atari 2600) libretro core → WASM, with romdev's
# custom memory region patch applied (exposes TIA + 6502 snapshots via
# retro_get_memory_data for inspectSprites/Palette/getCPUState).
#
# Output: src/cores/wasm/stella2014_libretro.{js,wasm}.
set -euo pipefail
. "$(dirname "$0")/_lib.sh"
require_cmd emcc
require_cmd git
require_cmd make

# Upstream pin lives in scripts/versions.json (cores.stella2014).
DIR="$BUILD_DIR/stella2014/src"
PATCH_FILE="$PROJECT_DIR/$(pin_get cores.stella2014 patch)"
OUT="$PROJECT_DIR/src/cores/wasm"

fetch_pinned cores.stella2014 "$DIR"

cd "$DIR"
require_git_toplevel
git checkout -- \
  stella/src/emucore/M6502.hxx \
  stella/src/emucore/M6502.cxx \
  stella/src/emucore/TIA.hxx \
  libretro.cxx 2>/dev/null || true
if ! git apply --recount --check "$PATCH_FILE" 2>/dev/null; then
  if git apply --reverse --recount --check "$PATCH_FILE" 2>/dev/null; then
    echo "Patch already present; skipping apply."
  else
    echo "FATAL: patch failed to apply and reverse check failed." >&2
    exit 1
  fi
else
  git apply --recount "$PATCH_FILE"
  echo "Applied $PATCH_FILE"
fi

# ── romdev shared debug lib (0.80.0) ─ stage at the src root (on -I.) AND in
# emucore/ so M6502.cxx's #include resolves; inject via INCFLAGS_PLATFORM too.
RDBG_SRC="$PROJECT_DIR/scripts/romdev-debug"
cp "$RDBG_SRC/romdev_debug.h" "$DIR/romdev_debug.h"
cp "$RDBG_SRC/romdev_debug.h" "$DIR/stella/src/emucore/romdev_debug.h"
cp "$RDBG_SRC/romdev_debug.c" "$DIR/romdev_debug.c"
ROMDEV_INC="-I$DIR"

emmake make platform=emscripten clean >/dev/null 2>&1 || true
find . -maxdepth 2 -name "*_libretro_emscripten.a" -delete 2>/dev/null || true
emmake make platform=emscripten -j"$(nproc)" INCFLAGS_PLATFORM="$ROMDEV_INC"

# Compile the shared romdev_debug.c so its exports archive in below.
emcc -c -O2 "$DIR/romdev_debug.c" -o "$DIR/romdev_debug.o"

CORE_LIB=$(find . -maxdepth 2 \( -name "*.a" -o -name "*_libretro_emscripten.bc" \) -print -quit)
if [ -z "$CORE_LIB" ]; then
  echo "FATAL: stella2014 build did not produce a .a or .bc archive." >&2
  exit 1
fi
if [[ "$CORE_LIB" == *.bc ]] && head -c 7 "$CORE_LIB" | grep -q '!<arch>'; then
  mv "$CORE_LIB" "${CORE_LIB%.bc}.a"
  CORE_LIB="${CORE_LIB%.bc}.a"
fi

LIBRETRO_COMMON=""
for dir in "libretro-common" "src/libretro-common"; do
  if [ -d "$DIR/$dir" ]; then LIBRETRO_COMMON="$DIR/$dir"; break; fi
done
if [ -n "$LIBRETRO_COMMON" ]; then
  INCLUDE_FLAGS="-I$LIBRETRO_COMMON/include"
  COMMON_OBJS=""
  for src in \
    "$LIBRETRO_COMMON/encodings/encoding_utf.c" \
    "$LIBRETRO_COMMON/compat/compat_strl.c" \
    "$LIBRETRO_COMMON/compat/compat_posix_string.c" \
    "$LIBRETRO_COMMON/compat/compat_snprintf.c" \
    "$LIBRETRO_COMMON/compat/fopen_utf8.c" \
    "$LIBRETRO_COMMON/file/file_path.c" \
    "$LIBRETRO_COMMON/file/file_path_io.c" \
    "$LIBRETRO_COMMON/streams/file_stream.c" \
    "$LIBRETRO_COMMON/streams/file_stream_transforms.c" \
    "$LIBRETRO_COMMON/streams/memory_stream.c" \
    "$LIBRETRO_COMMON/streams/interface_stream.c" \
    "$LIBRETRO_COMMON/string/stdstring.c" \
    "$LIBRETRO_COMMON/time/rtime.c" \
    "$LIBRETRO_COMMON/lists/string_list.c" \
    "$LIBRETRO_COMMON/lists/dir_list.c" \
    "$LIBRETRO_COMMON/file/retro_dirent.c" \
    "$LIBRETRO_COMMON/vfs/vfs_implementation.c"; do
    if [ -f "$src" ]; then
      obj="${src%.c}.o"
      emcc -c -O2 $INCLUDE_FLAGS -D__LIBRETRO__ -o "$obj" "$src" 2>/dev/null || true
      [ -f "$obj" ] && COMMON_OBJS="$COMMON_OBJS $obj"
    fi
  done
  [ -n "$COMMON_OBJS" ] && emar rcs "$CORE_LIB" $COMMON_OBJS
fi
# Add the shared romdev_debug.o so its exports link in.
emar rcs "$CORE_LIB" "$DIR/romdev_debug.o"

EXPORTED_FUNCTIONS='["_retro_api_version","_retro_init","_retro_deinit","_retro_set_environment","_retro_set_video_refresh","_retro_set_audio_sample","_retro_set_audio_sample_batch","_retro_set_input_poll","_retro_set_input_state","_retro_get_system_info","_retro_get_system_av_info","_retro_load_game","_retro_unload_game","_retro_run","_retro_reset","_retro_serialize_size","_retro_serialize","_retro_unserialize","_retro_cheat_reset","_retro_cheat_set","_romdev_watchpoint_set","_romdev_watchpoint_set_cond","_romdev_watchpoint_get","_romdev_readwatch_set","_romdev_readwatch_get","_romdev_pcbreak_set","_romdev_pcbreak_get","_romdev_watchdog_set","_romdev_irqblock_set","_romdev_regsnap_get","_romdev_setreg","_romdev_getreg","_romdev_range_set","_romdev_range_get","_romdev_cov_set","_romdev_cov_get","_romdev_covbits_set","_romdev_covbits_get","_retro_get_memory_data","_retro_get_memory_size","_retro_get_region","_retro_set_controller_port_device","_malloc","_free"]'
EXPORTED_RUNTIME='["ccall","cwrap","addFunction","removeFunction","HEAPU8","HEAPU16","HEAPU32","HEAP16","HEAP32","HEAPF32","UTF8ToString","stringToUTF8","lengthBytesUTF8","getValue","setValue","FS"]'

mkdir -p "$OUT"
emcc "$CORE_LIB" \
  -O3 \
  -s WASM=1 \
  -s MODULARIZE=1 \
  -s EXPORT_ES6=1 \
  -s EXPORT_NAME=create_stella2014 \
  -s ENVIRONMENT=node,web,worker \
  -s ALLOW_MEMORY_GROWTH=1 \
  -s INITIAL_MEMORY=33554432 \
  -s MAXIMUM_MEMORY=268435456 \
  -s ALLOW_TABLE_GROWTH=1 \
  -s EXPORTED_FUNCTIONS="$EXPORTED_FUNCTIONS" \
  -s EXPORTED_RUNTIME_METHODS="$EXPORTED_RUNTIME" \
  -s FILESYSTEM=1 \
  -s INVOKE_RUN=0 \
  -s USE_ZLIB=1 \
  -o "$OUT/stella2014_libretro.js"

echo "stella2014_libretro staged at $OUT"
ls -lh "$OUT/stella2014_libretro."{js,wasm}

# Also stage into the carved-out binary package the registry actually resolves
# at runtime (src/cores/registry.js → romdev-platform-atari2600). Without this the
# dev tree keeps loading the OLD package copy and a rebuild appears to "do nothing".
PKG_OUT="$PROJECT_DIR/../romdev-platform-atari2600/wasm"
if [ -d "$PKG_OUT" ]; then
  cp "$OUT/stella2014_libretro.js"   "$PKG_OUT/stella2014_libretro.js"
  cp "$OUT/stella2014_libretro.wasm" "$PKG_OUT/stella2014_libretro.wasm"
  echo "also staged into romdev-platform-atari2600 package: $PKG_OUT"
fi
