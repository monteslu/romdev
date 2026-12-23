#!/usr/bin/env bash
# Build PPSSPP (Sony PSP) libretro core → WASM, GL-RENDERED via native-gles.
#
# The PSP GE renders on the REAL GPU through native-gles: PPSSPP's GLES2 backend draws to
# WebGL2 (the same renderer it uses on Android), the host owns the EGL pbuffer via
# native-gles, and we glReadPixels the frame back - the same GPU path as glide64-N64 /
# beetle-PS1 / flycast-DC. PPSSPP is full HLE: no Sony firmware or fonts. Interpreter-only under WASM (no native JIT), which is fine for
# build/boot/screenshot/inspect.
#
# PPSSPP is a large C++ codebase with many git submodules and was written assuming a native
# (x86/ARM) target - emscripten defines __i386__ for its SSE→WASM-SIMD emulation, which trips
# a pile of "this is x86" codepaths that emit inline asm / x86-only intrinsics WASM can't
# build. This script clones + inits the needed submodules and applies the emscripten patches.
set -euo pipefail
command -v emcc >/dev/null || { echo "emcc not found (source emsdk_env.sh)"; exit 1; }

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
BUILD_DIR="${ROMDEV_BUILD_DIR:-$PROJECT_DIR/build}/ppsspp"
SRC="$BUILD_DIR"
OUT="${ROMDEV_PSP_OUT:-$PROJECT_DIR/src/cores/wasm}"
REV=267700baf996270cbc17dc8df31d6f817f6a25b2
REPO="https://github.com/hrydgard/ppsspp.git"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
mkdir -p "$SRC"
SRC="$(cd "$SRC" && pwd)"

if [[ -f "$SRC/SOURCE-REVISIONS" ]]; then
  grep -Fxq "$REV ." "$SRC/SOURCE-REVISIONS" || { echo "Wrong PPSSPP source archive" >&2; exit 1; }
  cd "$SRC"
  # The archive omits Git metadata, so embed the same revision explicitly.
  sed -i 's/^GIT_VERSION := .*/GIT_VERSION := 267700b/' libretro/Makefile.common
else
  if [ ! -d "$SRC/.git" ]; then
    git init -q "$SRC"
    git -C "$SRC" remote add origin "$REPO"
    git -C "$SRC" fetch --depth 1 origin "$REV"
    git -C "$SRC" checkout --detach FETCH_HEAD
  fi
  cd "$SRC"
  [[ "$(git rev-parse HEAD)" = "$REV" ]] || { echo "Expected PPSSPP revision $REV in $SRC" >&2; exit 1; }

  # Submodules the libretro emscripten build actually compiles from (NOT ffmpeg/pspautotests/
  # SDL/MoltenVK/freetype/nanosvg/etc. - those aren't in the emscripten source set).
  for sub in libretro/libretro-common ext/armips ext/glslang ext/SPIRV-Cross ext/rapidjson \
             ext/zstd ext/cpu_features ext/discord-rpc ext/miniupnp ext/lua \
             ext/libchdr ext/rcheevos ext/OpenXR-SDK ext/aemu_postoffice; do
    if [ ! "$(ls -A "$SRC/$sub" 2>/dev/null)" ]; then
      git submodule update --init --recursive "$sub"
    fi
  done
fi

# GCC emits TEQ after integer division to trap a zero denominator. Handle
# the conditional trap in both dispatchers, including previously built ELFs.
if ! grep -q Int_Teq Core/MIPS/Interpreter.cpp; then
  patch --batch -p1 < "$SCRIPT_DIR/psp/teq.patch"
fi

# Copy the reviewed PPSSPP overlay, including the pthread proxy. Preserve
# mtimes for unchanged files to make incremental rebuilds cheap.
PATCHES="$SCRIPT_DIR/patches/ppsspp"
while IFS= read -r -d '' file; do
  target="${file#"$PATCHES/"}"
  cmp -s "$file" "$target" || cp "$file" "$target"
done < <(find "$PATCHES" -type f -print0)

# NO_MMAP uses a single heap allocation, with guest RAM starting 128 MiB
# into it. The upstream 160 MiB ends at the original PSP's 32 MiB RAM.
# Plugins can request all three 31 MiB views, beyond the Slim model’s 64 MiB.
perl -0pi -e 's/std::(?:malloc\(0x0A000000|calloc\(1, 0x0C000000)\)/std::calloc(1, 0x0DD00000)/' Common/MemArenaPosix.cpp
perl -0pi -e 's/#if PPSSPP_PLATFORM\(UWP\)\n\tVirtualFree\(base,/#if defined(__EMSCRIPTEN__)\n\tstd::free(base);\n#elif PPSSPP_PLATFORM(UWP)\n\tVirtualFree(base,/' Core/MemMap.cpp

# Synchronous readbacks can be queued inside a frame. Pump the queue
# before the wait, since the WASM proxy owns both ends on one thread.
# Use PPSSPP’s synchronous depth path. The proxy has no spare worker for a depth thread.
grep -q "static constexpr bool threaded_ = true;" GPU/Common/DepthRaster.h && sed -i "s/static constexpr bool threaded_ = true;/static constexpr bool threaded_ = false;/" GPU/Common/DepthRaster.h

F=Common/GPU/OpenGL/GLRenderManager.cpp
grep -q 'romdev: inline flush' "$F" || perl -0pi -e 's/(void GLRenderManager::FlushSync\(\).*?)(\n\t\{\n\t\tstd::unique_lock<std::mutex> lock\(syncMutex_\);)/$1\n\tThreadFrame();  \/\/ romdev: inline flush\n$2/s' "$F"

# Only this thread can enqueue work. After a synchronous readback, there
# may be no swap pending. Never wait for ourselves to produce the next task.
grep -q 'romdev: synchronous queue' "$F" || sed -i '/pushCondVar_\.wait(lock, .*renderThreadQueue_\.empty()/i\            if (renderThreadQueue_.empty()) return false; // romdev: synchronous queue' "$F"
grep -q 'romdev: synchronous queue' "$F"

# WebGL2 links uniform precision across stages. The shared PPSSPP
# preset matrix and tint vec2 default to highp in vertex shaders and
# lowp in fragment shaders, which fails on Mesa with FP16 enabled.
sed -i 's/precision lowp float;/precision highp float;/g' Common/GPU/ShaderWriter.cpp

# (5) ext/libchdr dr_flac.h: same x86 cpuid asm under DRFLAC_X86.
F=ext/libchdr/include/dr_libs/dr_flac.h
perl -0pi -e 's{#elif defined\(__i386\) \|\| defined\(_M_IX86\)\n    #define DRFLAC_X86}{#elif (defined(__i386) || defined(_M_IX86)) \&\& !defined(__EMSCRIPTEN__)\n    #define DRFLAC_X86}' "$F"

# (6) ext/cpu_features hwcaps.c: no ELF aux vector on WASM. Stub GetElfHwcapFromGetauxval (the
#     SIMD path is chosen at compile time via -msimd128, not probed at runtime).
F=ext/cpu_features/src/hwcaps.c
if ! grep -q "__EMSCRIPTEN__" "$F"; then
  perl -0pi -e 's{#if defined\(HAVE_STRONG_GETAUXVAL\)\n#include <sys/auxv\.h>}{#if defined(__EMSCRIPTEN__)\nstatic unsigned long GetElfHwcapFromGetauxval(uint32_t t){(void)t;return 0;}\n#elif defined(HAVE_STRONG_GETAUXVAL)\n#include <sys/auxv.h>}' "$F"
fi
# and don't force-claim getauxval on emscripten in the Makefile.
F=libretro/Makefile.common
grep -Fq 'ifneq ($(platform), emscripten)' "$F" || perl -0pi -e 's{^COREFLAGS \+= -DHAVE_STRONG_GETAUXVAL}{ifneq (\$(platform), emscripten)\nCOREFLAGS += -DHAVE_STRONG_GETAUXVAL\nendif}m' "$F"

# The socket option is only available on BSD-derived hosts.
sed -i 's/#ifndef __linux__/#if !defined(__linux__) \&\& defined(SO_NOSIGPIPE)/' \
  ext/aemu_postoffice/client/sock_impl_linux.c ext/aemu_postoffice/server_cpp/native_socket_linux.cpp
# WebAssembly does not support host MXCSR rounding-mode writes.
sed -i "s/^#if PPSSPP_ARCH(SSE2)$/#if PPSSPP_ARCH(SSE2) \&\& !defined(__EMSCRIPTEN__)/" Core/MIPS/MIPS.cpp

# xxHash otherwise pulls in both NEON and SSE emulation headers.
grep -q "^#undef __wasm_simd128__" ext/xxhash.c || sed -i "1i#undef __wasm_simd128__" ext/xxhash.c
sed -i "s/^\([[:space:]]*\)pthread_setname_np(tid, name.c_str());/\1(void)tid; (void)name;/" ext/aemu_postoffice/server_cpp/common.cpp
# ── compile (produces 800+ .o + the .bc archive) ──
cd "$SRC/libretro"
if [[ "${ROMDEV_PSP_INCREMENTAL:-0}" != 1 ]]; then
  emmake make platform=emscripten clean
  rm -f romdev_proxy.o
fi
emmake make platform=emscripten -j"${JOBS:-2}"
emmake make platform=emscripten ../libretro/romdev_proxy.o

# ── link ALL .o directly (NOT the .bc archive - the archive route drops GL objects so the
#    core never calls SET_HW_RENDER). Exclude armips' precompiled MIPS test fixtures. ──
mapfile -d '' OBJ_FILES < <(find "$SRC" -name '*.o' -print0 |
  grep -zvE '/Tests/|/test/|/tests/|object_code|/(minixmlvalid|listdevices|upnpc-.*)\.o$' | LC_ALL=C sort -z)
EXPORTED='["_retro_api_version","_retro_init","_retro_deinit","_retro_set_environment","_retro_set_video_refresh","_retro_set_audio_sample","_retro_set_audio_sample_batch","_retro_set_input_poll","_retro_set_input_state","_retro_get_system_info","_retro_get_system_av_info","_retro_load_game","_retro_unload_game","_retro_run","_retro_reset","_retro_serialize_size","_retro_serialize","_retro_unserialize","_retro_cheat_reset","_retro_cheat_set","_retro_get_memory_data","_retro_get_memory_size","_retro_get_region","_retro_set_controller_port_device","_malloc","_free","_emscripten_GetProcAddress"]'
EXPORTED_RT='["ccall","cwrap","addFunction","removeFunction","HEAPU8","HEAPU16","HEAPU32","HEAP16","HEAP32","HEAPF32","UTF8ToString","stringToUTF8","lengthBytesUTF8","getValue","setValue","FS","dynCall","GL","PThread"]'

# PSP wants big memory (32MB main + upscale buffers); -pthread with a real pool (PPSSPP is
# heavily threaded - POOL_SIZE=0 aborts on the first thread spawn). GL knobs identical to the
# other 3D cores: -lGL + GL_ENABLE_GET_PROC_ADDRESS + "GL" in EXPORTED_RUNTIME_METHODS.
emcc "${OBJ_FILES[@]}" -O3 -g2 -s WASM=1 -s MODULARIZE=1 -s EXPORT_ES6=1 \
  -s "EXPORT_NAME=create_ppsspp" -s "ENVIRONMENT=node,web,worker" -s ALLOW_MEMORY_GROWTH=1 \
  -s INITIAL_MEMORY=536870912 -s MAXIMUM_MEMORY=2147483648 -s STACK_SIZE=8388608 -s ALLOW_TABLE_GROWTH=1 \
  -s EXPORTED_FUNCTIONS="$EXPORTED" -s EXPORTED_RUNTIME_METHODS="$EXPORTED_RT" \
  -s FILESYSTEM=1 -s INVOKE_RUN=0 -s USE_ZLIB=1 \
  -s MIN_WEBGL_VERSION=2 -s MAX_WEBGL_VERSION=2 -s FULL_ES3=1 \
  -s GL_ENABLE_GET_PROC_ADDRESS=1 -lGL \
  -pthread -s PTHREAD_POOL_SIZE=8 \
  -o "$OUT/ppsspp_libretro.js"

# Module.GL must be reachable for the host's LibretroGL native-gles bridge.
sed -i 's/var GL={/var GL=Module.GL={/' "$OUT/ppsspp_libretro.js" 2>/dev/null || true

for name in _romdev_proxy_init _romdev_proxied_run_start _romdev_using_ir; do
  grep -q "$name" "$OUT/ppsspp_libretro.js" || { echo "Missing $name in PPSSPP glue" >&2; exit 1; }
done
# The core uses these files in its virtual /system/PPSSPP directory.
ASSETS="$OUT/assets/PPSSPP"
mkdir -p "$ASSETS"
cp "$SRC/assets/compat.ini" "$ASSETS/"
echo "Built: $OUT/ppsspp_libretro.{js,wasm} (GLES2 HW / native-gles, HLE no-BIOS)"
