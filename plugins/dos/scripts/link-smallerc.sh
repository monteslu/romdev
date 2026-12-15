#!/usr/bin/env bash
set -euo pipefail
OUT="$(cd "$(dirname "$0")/.." && pwd)/wasm"
mkdir -p "$OUT"
emcc v0100/smlrc.c -O1 -DNO_ANNOTATIONS -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=node \
    -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=2097152 -sINVOKE_RUN=0 \
    -sEXPORTED_RUNTIME_METHODS=FS,callMain -o "$OUT/smlrc.js"
cp license.txt "$OUT/SMALLERC-LICENSE"
