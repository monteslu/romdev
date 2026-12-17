#!/usr/bin/env bash
# Reproduced with Emscripten 4.0.18 and GNU make. Source: https://github.com/libretro/libretro-uae
# Usage: core.sh /path/to/libretro/libretro-uae-or-source.tar.gz output-directory
# The source archive is git archive of the pinned commit, without local edits.
set -euo pipefail
rev=cf9ae8b26fdb9a8c81f49cb4cc2345df9e758c53
out=$(realpath -m "$2")
mkdir -p "$out"
work=$(mktemp -d)
trap 'rm -r -- "$work"' EXIT
if [[ -d "$1" ]]; then
  git -C "$1" archive --format=tar "$rev" > "$work/source.tar"
else
  gzip -dc "$1" > "$work/source.tar"
fi
echo "1d0c12ac69617bf2f81cdf3f097a73c6562f7d378f5e9a4548730f23006bb027  $work/source.tar" | sha256sum -c
gzip -n -c "$work/source.tar" > "$out/puae-source.tar.gz"
tar -xf "$work/source.tar" -C "$work"
cp "$work/COPYING" "$out/PUAE-COPYING"
cp "$(dirname "$(realpath "$(command -v emcc)")")/LICENSE" "$out/EMSCRIPTEN-LICENSE"
patch -d "$work" -p1 < "$(dirname "$0")/puae.patch"
cd "$work"
export EMCC_CORES=2 BINARYEN_CORES=2
make -j2 platform=emscripten CC=emcc CXX=em++ AR=emar TARGET=puae.a STATIC_LINKING=0 STATIC_LINKING_LINK=1 NO_7ZIP=1 PLATFLAGS="-D_7ZIP_ST -Wno-error=implicit-function-declaration -Wno-error=incompatible-pointer-types -Wno-error=int-conversion -Wno-error=incompatible-function-pointer-types"
EXPORTED_FUNCTIONS='["_retro_api_version","_retro_init","_retro_deinit","_retro_set_environment","_retro_set_video_refresh","_retro_set_audio_sample","_retro_set_audio_sample_batch","_retro_set_input_poll","_retro_set_input_state","_retro_get_system_info","_retro_get_system_av_info","_retro_load_game","_retro_unload_game","_retro_run","_retro_reset","_retro_serialize_size","_retro_serialize","_retro_unserialize","_retro_cheat_reset","_retro_cheat_set","_retro_get_memory_data","_retro_get_memory_size","_retro_get_region","_retro_set_controller_port_device","_malloc","_free","_romdev_amiga_regs_get"]'
EXPORTED_RUNTIME='["ccall","cwrap","addFunction","removeFunction","HEAPU8","HEAPU16","HEAPU32","HEAP16","HEAP32","HEAPF32","UTF8ToString","stringToUTF8","lengthBytesUTF8","getValue","setValue","FS"]'

emcc puae.a -O2 -sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=node \
  -sALLOW_MEMORY_GROWTH -sINITIAL_MEMORY=134217728 -sMAXIMUM_MEMORY=536870912 \
  -sSTACK_SIZE=4194304 -sALLOW_TABLE_GROWTH -sEXPORTED_FUNCTIONS="$EXPORTED_FUNCTIONS" \
  -sEXPORTED_RUNTIME_METHODS="$EXPORTED_RUNTIME" -sFILESYSTEM -sINVOKE_RUN=0 -o "$out/puae_libretro.js"
