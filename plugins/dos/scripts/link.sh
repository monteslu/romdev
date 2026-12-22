#!/usr/bin/env bash
set -euo pipefail
OUT="$(cd "$(dirname "$0")/.." && pwd)/wasm"
mkdir -p "$OUT"
EXPORTED_FUNCTIONS='["_retro_api_version","_retro_init","_retro_deinit","_retro_set_environment","_retro_set_video_refresh","_retro_set_audio_sample","_retro_set_audio_sample_batch","_retro_set_input_poll","_retro_set_input_state","_retro_get_system_info","_retro_get_system_av_info","_retro_load_game","_retro_unload_game","_retro_run","_retro_reset","_retro_serialize_size","_retro_serialize","_retro_unserialize","_retro_cheat_reset","_retro_cheat_set","_retro_get_memory_data","_retro_get_memory_size","_retro_get_region","_retro_set_controller_port_device","_malloc","_free"]'
EXPORTED_RUNTIME='["ccall","cwrap","addFunction","removeFunction","HEAPU8","HEAPU16","HEAPU32","HEAP16","HEAP32","HEAPF32","UTF8ToString","stringToUTF8","lengthBytesUTF8","getValue","setValue","FS"]'
cp dosbox_svn_libretro_emscripten.bc dosbox.a
em++ dosbox.a -o "$OUT/dosbox_libretro.js" \
  -O1 -g2 -sERROR_ON_UNDEFINED_SYMBOLS=0 -sDISABLE_EXCEPTION_CATCHING=1 -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=node \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=67108864 -sMAXIMUM_MEMORY=268435456 \
  -sSTACK_SIZE=2097152 -sALLOW_TABLE_GROWTH=1 \
  -sEXPORTED_FUNCTIONS="$EXPORTED_FUNCTIONS" -sEXPORTED_RUNTIME_METHODS="$EXPORTED_RUNTIME"
# The CPU interpreter returns before the event queue yields to the host.
# Instrumenting its switch tables creates >28k WASM locals in one function
# and can exhaust V8 memory compiling even the first instruction.
"${WASM_OPT:-$EMSDK/upstream/bin/wasm-opt}" "$OUT/dosbox_libretro.wasm" \
  --all-features --asyncify --pass-arg=asyncify-ignore-imports \
  '--pass-arg=asyncify-removelist@romdev_co_trampoline,CPU_Core_*' --coalesce-locals --strip-debug \
  -o "$OUT/dosbox_libretro.wasm"
node "$(dirname "$0")/check-locals.mjs" "$OUT/dosbox_libretro.wasm"
