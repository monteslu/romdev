# Experimental PSP plugin

This private development archive targets fixed-address homebrew ELF files. It includes PPSSPP, a small set of PPSSPP assets, the romdev MIPS compiler, assembler and linker, a playable C starter and an assembly diagnostic. The official catalog does not list it. Review licensing and required source distribution before considering any release.

## Play Sunset Rush

Fork `psp/default` through examples and run the resulting project with build. Use the D-pad to move the paddle. Cross (romdev B) serves the ball, starts the next wave or retries after losing the third life. Moving into the ball adds spin. Consecutive hits before returning to the paddle raise the multiplier.

The example uses freestanding MIPS II C with a small PSP import table for vblank, display setup, button input and two PCM channels. The builder links imports.s automatically for C projects. Keep the entry point named _start and use integer math. The installed preview also accepts the original main.s assembly projects.

## Reproduce

Run from the romdevtools package directory with its workspace dependencies installed. Building the emulator itself requires a pthread-capable Emscripten SDK. The retained build was tested with Emscripten 4.0.18 and Node 24 on Linux. Running the archive needs the same native GLES support as romdev's other hardware-rendered cores.

```sh
export ROMDEV_PSP_OUT="$PWD/build/psp-core"
JOBS=2 bash scripts/build-ppsspp.sh
node scripts/psp/pack.mjs "$ROMDEV_PSP_OUT" "$PWD/build/psp-preview"
export ROMDEV_PLUGIN_CATALOG="$PWD/build/psp-preview/psp-catalog.json"
timeout 90 node scripts/psp/game-test.mjs "$PWD/build/psp-preview/play"
timeout 45 node scripts/psp/probe.mjs plain "$PWD/build/psp-preview/plain.png"
timeout 45 node scripts/psp/probe.mjs ir "$PWD/build/psp-preview/ir.png"
```

The build uses a dedicated checkout under `$ROMDEV_BUILD_DIR/ppsspp` (default `build/ppsspp`) and applies source overlays there. Set `ROMDEV_PSP_INCREMENTAL=1` to reuse existing objects from the same revision and SDK. After relocating an archive, update its absolute path in the catalog. The probe installs into a fresh temporary cache, runs offline, and tears down its own host. A server started with the same catalog can use the usual platform, examples and build tools. Keep the preview opt-in.

## What the test covers

The game test loads main.c from a project directory and exercises 560 frames of Sunset Rush. It checks movement, brick destruction, score changes, three lost lives, game over, retry, a successful catch after retry and audio. Its optional output directory receives sunset.elf and four romdev screenshots.

The assembly probe checks each backend separately. Each backend assembles and links the included source using the plugin, advances 90 synchronous frames and checks the guest clock, 480×272 readback, colors before and after pressing Cross, and non-silent PCM. The optional PNG is a romdev screenshot at frame 60. The final timing includes readback. It is sensitive to GPU load and frame pacing. This CPU-written framebuffer exercises GLES presentation.

- The generated pthread filesystem forwards C file operations to main. Writing only to the worker's JS filesystem can leave the CPU uninitialized. A failed load must stop before stepping the interpreter.
- The PSP-2000 model enables 64 MiB of RAM for homebrew starting at offset 128 MiB. The flat WASM arena must include that whole range.
- The app thread owns GLES and submission. It must drain present and sync requests before waiting for the next frame fence.
- The presentation shaders must agree on the precision of shared uniforms. A failed link can leave valid pixel data in guest VRAM with a blank output.
- Both CPU settings use interpreters in this build. Keep commercial games, the browser frontend, PSPSDK ABI compatibility, general C library support, 3D performance, save states and long play sessions outside the validated scope.
