#!/usr/bin/env bash
# Emscripten 4.0.18. Supply a libretro/libretro-atari800 checkout or unpacked plugin.
set -euo pipefail
root=$(realpath "$1")
out=$(realpath -m "$2")
mkdir -p "$out"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
if [[ -f "$root/atari800-source.tar.gz" ]];then
  gzip -dc "$root/atari800-source.tar.gz" > "$work/source.tar"
else
  git -C "$root" archive 05debffb99f6c6dd51ba5206c08614bcda280762 > "$work/source.tar"
fi
echo "8160d986e70749e80ad6b77477af8fc631b4a9b0aba4268ddc1aed524482748b  $work/source.tar" |sha256sum -c
gzip -n -c "$work/source.tar" > "$out/atari800-source.tar.gz"
tar xf "$work/source.tar" -C "$work"
cp "$work/atari800/COPYING" "$out/ATARI800-COPYING"
cp "$(dirname "$(realpath "$(command -v emcc)")")/LICENSE" "$out/EMSCRIPTEN-LICENSE"
patch -d "$work" -p1 < "$(dirname "$0")/atari800.patch"
cd "$work"
export EMCC_CORES=2 BINARYEN_CORES=2
make -j2 platform=emscripten CC='emcc -fno-common' AR=emar TARGET=atari800.a
EXPORTED_FUNCTIONS='["_retro_api_version","_retro_init","_retro_deinit","_retro_set_environment","_retro_set_video_refresh","_retro_set_audio_sample","_retro_set_audio_sample_batch","_retro_set_input_poll","_retro_set_input_state","_retro_get_system_info","_retro_get_system_av_info","_retro_load_game","_retro_unload_game","_retro_run","_retro_reset","_retro_serialize_size","_retro_serialize","_retro_unserialize","_retro_cheat_reset","_retro_cheat_set","_retro_get_memory_data","_retro_get_memory_size","_retro_get_region","_retro_set_controller_port_device","_malloc","_free","_romdev_atari800_regs_get"]'
EXPORTED_RUNTIME='["ccall","cwrap","addFunction","removeFunction","HEAPU8","HEAPU16","HEAPU32","HEAP16","HEAP32","HEAPF32","UTF8ToString","stringToUTF8","lengthBytesUTF8","getValue","setValue","FS"]'

emcc atari800.a -O2 -sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=node \
  -sALLOW_MEMORY_GROWTH -sINITIAL_MEMORY=33554432 -sMAXIMUM_MEMORY=134217728 \
  -sSTACK_SIZE=4194304 -sALLOW_TABLE_GROWTH -sEXPORTED_FUNCTIONS="$EXPORTED_FUNCTIONS" \
  -sEXPORTED_RUNTIME_METHODS="$EXPORTED_RUNTIME" -sFILESYSTEM -sINVOKE_RUN=0 -o "$out/atari800_libretro.js"
