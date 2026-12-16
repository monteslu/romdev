#!/usr/bin/env bash
# Reproduced with Emscripten 4.0.18 and GNU make. Source: https://github.com/libretro/yabause
# Usage: core.sh /path/to/libretro/yabause-or-source.tar.gz output-directory
# The source archive is git archive of the pinned commit, without local edits.
set -euo pipefail
rev=80f30ebb54f5799b5eab577cef4fffb94c9f5ece
out=$(realpath -m "$2")
mkdir -p "$out"
work=$(mktemp -d)
trap 'rm -r -- "$work"' EXIT
if [[ -d "$1" ]]; then
  git -C "$1" archive --format=tar "$rev" > "$work/source.tar"
else
  gzip -dc "$1" > "$work/source.tar"
fi
echo "d91e261f3f643c08932640180982b8fc48465c9c053a33b63431b8cb1e42b10b  $work/source.tar" | sha256sum -c
gzip -n -c "$work/source.tar" > "$out/yabause-source.tar.gz"
tar -xf "$work/source.tar" -C "$work"
cp "$work/yabause/COPYING" "$out/YABAUSE-COPYING"
cp "$(dirname "$(realpath "$(command -v emcc)")")/LICENSE" "$out/EMSCRIPTEN-LICENSE"
cd "$work/yabause/src/libretro"
export EMCC_CORES=2 BINARYEN_CORES=2
# The Emscripten target assumes a threaded RetroArch frontend. Run the
# interpreter and software video synchronously with romdev's frame steps.
# Include libretro-common's VFS, normally supplied by RetroArch at link time.
sed -i '/^else ifeq ($(platform), emscripten)/,/^$/s/-pthread //g' Makefile
sed -i 's/^ifneq ($(STATIC_LINKING), 1)$/ifeq ($(STATIC_LINKING), 1)/' Makefile.common
# Match the core's existing HighWram memory descriptor for the generic
# system_ram window. T2 storage exposes byte address (SH2 offset ^ 1).
sed -i '/^void \*retro_get_memory_data(/,/^}/s/return NULL;/return id == RETRO_MEMORY_SYSTEM_RAM ? HighWram : NULL;/; /^size_t retro_get_memory_size(/,/^}/s/return 0;/return id == RETRO_MEMORY_SYSTEM_RAM \&\& HighWram ? 0x100000 : 0;/' libretro.c
# TitanPutBackHLine fills an entire row. The fast compositor indexes
# the first scanline for every y unless it uses the full pixel index i.
sed -i 's/tt_context\.backscreen\[y\]\.pixel/tt_context.backscreen[i].pixel/' ../titan/titan.c
# Prevent Make's version probe from reading a surrounding checkout.
sed -i '/^GIT_VERSION :=/d' Makefile
make -j2 platform=emscripten HAVE_THREADS=0 CC=emcc CXX=em++ AR=emar \
  'GIT_VERSION=" 80f30eb"' TARGET=yabause.a
EXPORTED_FUNCTIONS='["_retro_api_version","_retro_init","_retro_deinit","_retro_set_environment","_retro_set_video_refresh","_retro_set_audio_sample","_retro_set_audio_sample_batch","_retro_set_input_poll","_retro_set_input_state","_retro_get_system_info","_retro_get_system_av_info","_retro_load_game","_retro_unload_game","_retro_run","_retro_reset","_retro_serialize_size","_retro_serialize","_retro_unserialize","_retro_cheat_reset","_retro_cheat_set","_retro_get_memory_data","_retro_get_memory_size","_retro_get_region","_retro_set_controller_port_device","_malloc","_free"]'
EXPORTED_RUNTIME='["ccall","cwrap","addFunction","removeFunction","HEAPU8","HEAPU16","HEAPU32","HEAP16","HEAP32","HEAPF32","UTF8ToString","stringToUTF8","lengthBytesUTF8","getValue","setValue","FS"]'

emcc yabause.a -msimd128 -O3 -sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=node \
  -sALLOW_MEMORY_GROWTH -sINITIAL_MEMORY=134217728 -sMAXIMUM_MEMORY=536870912 \
  -sSTACK_SIZE=4194304 -sALLOW_TABLE_GROWTH -sEXPORTED_FUNCTIONS="$EXPORTED_FUNCTIONS" \
  -sEXPORTED_RUNTIME_METHODS="$EXPORTED_RUNTIME" -sFILESYSTEM -sINVOKE_RUN=0 -o "$out/yabause_libretro.js"
