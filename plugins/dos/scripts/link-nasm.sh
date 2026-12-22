#!/usr/bin/env bash
set -euo pipefail
OUT="$(cd "$(dirname "$0")/.." && pwd)/wasm"
mkdir -p "$OUT"
emcc asm/nasm.o libasm.a libnasm.a -O1 -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=node \
    -sALLOW_MEMORY_GROWTH=1 -sINVOKE_RUN=0 -sEXPORTED_RUNTIME_METHODS=FS,callMain -o "$OUT/nasm.js"
emcc disasm/ndisasm.o libdis.a libnasm.a -O1 -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=node \
    -sALLOW_MEMORY_GROWTH=1 -sINVOKE_RUN=0 -sEXPORTED_RUNTIME_METHODS=FS,callMain -o "$OUT/ndisasm.js"
cp LICENSE "$OUT/NASM-LICENSE"
cp zlib/LICENSE "$OUT/ZLIB-LICENSE"
