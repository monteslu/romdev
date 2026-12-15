# Experimental PSP plugin

This private development archive targets fixed-address homebrew ELF files. It includes PPSSPP, a small set of PPSSPP assets, the romdev MIPS assembler and linker, and one diagnostic program with a moving band, input and sound. The official catalog does not list it. Review licensing and required source distribution before considering any release.

## Reproduce

Run from the romdevtools package directory with its workspace dependencies installed. Building the emulator itself requires a pthread-capable Emscripten SDK. The retained build was tested with Emscripten 4.0.18 and Node 24 on Linux. Running the archive needs the same native GLES support as romdev's other hardware-rendered cores.

```sh
export ROMDEV_PSP_OUT="$PWD/build/psp-core"
JOBS=2 bash scripts/build-ppsspp.sh
node scripts/psp/pack.mjs "$ROMDEV_PSP_OUT" "$PWD/build/psp-preview"
export ROMDEV_PLUGIN_CATALOG="$PWD/build/psp-preview/psp-catalog.json"
timeout 45 node scripts/psp/probe.mjs plain "$PWD/build/psp-preview/plain.png"
timeout 45 node scripts/psp/probe.mjs ir "$PWD/build/psp-preview/ir.png"
```

The build uses a dedicated checkout under `$ROMDEV_BUILD_DIR/ppsspp` (default `build/ppsspp`) and applies source overlays there. Set `ROMDEV_PSP_INCREMENTAL=1` to reuse existing objects from the same revision and SDK. After relocating an archive, update its absolute path in the catalog. The probe installs into a fresh temporary cache, runs offline, and tears down its own host. A server started with the same catalog can use the usual platform, examples and build tools. Keep the preview opt-in.

## What the test covers

Each backend assembles and links the included source using the plugin, advances 90 synchronous frames and checks the guest clock, 480×272 readback, colors before and after pressing Cross, and non-silent PCM. The optional PNG is a romdev screenshot at frame 60. The final timing includes readback. It is sensitive to GPU load and frame pacing. This CPU-written framebuffer exercises GLES presentation.

- The generated pthread filesystem forwards C file operations to main. Writing only to the worker's JS filesystem can leave the CPU uninitialized. A failed load must stop before stepping the interpreter.
- The PSP-2000 model enables 64 MiB of RAM for homebrew starting at offset 128 MiB. The flat WASM arena must include that whole range.
- The app thread owns GLES and submission. It must drain present and sync requests before waiting for the next frame fence.
- The presentation shaders must agree on the precision of shared uniforms. A failed link can leave valid pixel data in guest VRAM with a blank output.
- Both CPU settings use interpreters in this build. Keep commercial games, the browser frontend, PSPSDK ABI compatibility, C, 3D performance, save states and long play sessions outside the validated scope.
