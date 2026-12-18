#!/usr/bin/env bash
# Emscripten 4.0.18, GNU make. Input is a git checkout with the pinned
# submodule, or the directory containing both source archives from the pack.
set -euo pipefail
out=$(realpath -m "$2")
mkdir -p "$out"
work=$(mktemp -d)
trap 'rm -r -- "$work"' EXIT
source_tree(){
  local name=$1 sub=$2 rev=$3 sha=$4
  if [[ -f "$root/$name-source.tar.gz" ]];then
    gzip -dc "$root/$name-source.tar.gz" > "$work/$name.tar"
  else
    git -C "$root/$sub" archive --format=tar "$rev" > "$work/$name.tar"
  fi
  echo "$sha  $work/$name.tar" | sha256sum -c
  gzip -n -c "$work/$name.tar" > "$out/$name-source.tar.gz"
  tar -xf "$work/$name.tar" -C "$work/$sub"
}
root=$(realpath "$1")
source_tree minivmac . babdf7b53d361a7225858b68a8a64efe8b06f5e5 4b7e6d41d373c9c710d829cf658ef35e903fbf95d689e9c9334b621e9d05b28f
source_tree common libretro-common 996376e36d3f4f56eba202cb96230568628d2583 93d87b21c4288622894d9b8138bee002de706d8a993d84e08b940fe2804a3fa9
cp "$work/minivmac/COPYING.txt" "$out/MINIVMAC-COPYING"
cp "$(dirname "$(realpath "$(command -v emcc)")")/LICENSE" "$out/EMSCRIPTEN-LICENSE"
sed -i 's/[[:space:]]*$//' "$work/libretro/libretro-core.c"
patch -d "$work" -p1 < "$(dirname "$0")/minivmac.patch"
cp "$(dirname "$0")/quickdraw.h" "$work/minivmac/src/quickdraw.h"
cd "$work"
export EMCC_CORES=2 BINARYEN_CORES=2
make -j2 platform=emscripten CC='emcc -fno-common -Wno-error=implicit-function-declaration -Wno-error=incompatible-pointer-types -Wno-error=int-conversion -Wno-error=incompatible-function-pointer-types' AR=emar TARGET=mac.a
EXPORTED_FUNCTIONS='["_retro_api_version","_retro_init","_retro_deinit","_retro_set_environment","_retro_set_video_refresh","_retro_set_audio_sample","_retro_set_audio_sample_batch","_retro_set_input_poll","_retro_set_input_state","_retro_get_system_info","_retro_get_system_av_info","_retro_load_game","_retro_unload_game","_retro_run","_retro_reset","_retro_serialize_size","_retro_serialize","_retro_unserialize","_retro_cheat_reset","_retro_cheat_set","_retro_get_memory_data","_retro_get_memory_size","_retro_get_region","_retro_set_controller_port_device","_malloc","_free","_romdev_mac_regs_get"]'
EXPORTED_RUNTIME='["ccall","cwrap","addFunction","removeFunction","HEAPU8","HEAPU16","HEAPU32","HEAP16","HEAP32","HEAPF32","UTF8ToString","stringToUTF8","lengthBytesUTF8","getValue","setValue","FS"]'

emcc mac.a -O2 -sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=node \
  -sALLOW_MEMORY_GROWTH -sINITIAL_MEMORY=134217728 -sMAXIMUM_MEMORY=536870912 \
  -sSTACK_SIZE=4194304 -sALLOW_TABLE_GROWTH -sEXPORTED_FUNCTIONS="$EXPORTED_FUNCTIONS" \
  -sEXPORTED_RUNTIME_METHODS="$EXPORTED_RUNTIME" -sFILESYSTEM -sINVOKE_RUN=0 -o "$out/minivmac_libretro.js"
