#!/usr/bin/env bash
# Build the exact archive we ship, without picking up local patches or objects.
set -euo pipefail
rev=4081e8358e66f1ea11879560be6b813dfeaab75a
out=$(realpath -m "$2")
mkdir -p "$out"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
if [[ -d "$1" ]]; then
  git -C "$1" archive --format=tar "$rev" > "$work/source.tar"
else
  gzip -dc "$1" > "$work/source.tar"
fi
echo "5757a41f3221fd9221e11a7083456cc1f1b88e8e37ccd4933578a2e9140932f1  $work/source.tar" | sha256sum -c
gzip -n -c "$work/source.tar" > "$out/melonds-source.tar.gz"
tar -xf "$work/source.tar" -C "$work"
cd "$work"
export EMCC_CORES=2 BINARYEN_CORES=2
cp "$(dirname "$(realpath "$(command -v emcc)")")/LICENSE" "$out/EMSCRIPTEN-LICENSE"
make -j2 'GIT_VERSION=" 4081e83"' platform=emscripten HAVE_WIFI=0 STATIC_LINKING=0 CC=emcc CXX=em++ LD=emar fpic= SHARED=rcs INCLUDES= LINKOUT= LIBS= LDFLAGS= TARGET=melonds.a
mkdir -p "$out"
EXPORTED_FUNCTIONS='["_retro_api_version","_retro_init","_retro_deinit","_retro_set_environment","_retro_set_video_refresh","_retro_set_audio_sample","_retro_set_audio_sample_batch","_retro_set_input_poll","_retro_set_input_state","_retro_get_system_info","_retro_get_system_av_info","_retro_load_game","_retro_unload_game","_retro_run","_retro_reset","_retro_serialize_size","_retro_serialize","_retro_unserialize","_retro_cheat_reset","_retro_cheat_set","_retro_get_memory_data","_retro_get_memory_size","_retro_get_region","_retro_set_controller_port_device","_malloc","_free"]'
EXPORTED_RUNTIME='["ccall","cwrap","addFunction","removeFunction","HEAPU8","HEAPU16","HEAPU32","HEAP16","HEAP32","HEAPF32","UTF8ToString","stringToUTF8","lengthBytesUTF8","getValue","setValue","FS"]'

em++ melonds.a -O3 -sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=node \
  -sALLOW_MEMORY_GROWTH -sINITIAL_MEMORY=134217728 -sMAXIMUM_MEMORY=536870912 \
  -sSTACK_SIZE=4194304 -sALLOW_TABLE_GROWTH -sEXPORTED_FUNCTIONS="$EXPORTED_FUNCTIONS" \
  -sEXPORTED_RUNTIME_METHODS="$EXPORTED_RUNTIME" -sFILESYSTEM -sINVOKE_RUN=0 -o "$out/melonds_libretro.js"
