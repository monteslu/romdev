# romdev-platform-psp

Run fixed-address homebrew ELF files with PPSSPP 2.0.1 and the MIPS tools provided by romdevtools. Check status with `platform({op:"list",platform:"psp",slim:true})`. Fork a starter to install automatically, or prefetch with `platform({op:"resolve",platform:"psp"})`. A first install needs access to the pinned archive. Subsequent runs reuse the cache offline. No external compiler or separate PSP emulator is needed.

For disc images, pass a path to a local ISO. The host copies the file into memory, so allow room for the entire image and the core. PSP plugin requests up to 93 MiB of guest RAM are supported. A rejected image reports a boot error before gameplay.

## Four arcade starters

All four use a shared `arcade.h` for font rendering, clipped drawing, vblank, music, effects and input. Edit the game rules in `main.c`. Start restarts a round. Cross (romdev B) retries after winning or losing. Circle maps to romdev A.

| Example | Goal | Controls |
| --- | --- | --- |
| `psp/platformer` Ember Ascent | Light five lanterns and reach the upper bell within 35 seconds. Falling costs two seconds. | Move left or right, press Cross to jump. Jump near each edge and change direction at the right tower. |
| `psp/shmup` Abyss Patrol | Intercept 24 jellyfish over three waves. Five misses end the dive. | Use the D-pad, hold Cross for sonar pulses, press Circle for a burst once the meter fills. |
| `psp/sports` Coral Cup | Win five rallies against the computer. | Move left or right. Press Cross to serve or jump. Touch Circle in midair to spike. Offset the contact to steer returns. |
| `psp/puzzle` Orbit Lock | Darken all nodes in each of six locks within 40 moves per lock. | Use the D-pad to select a node. Cross flips that node and its neighbors in four directions. Circle undoes one move. |

Run `node scripts/psp/arcade-test.mjs platformer /absolute/path/game.elf /absolute/path/captures` on a GPU worker using romdevtools with an approved PSP release. Substitute the corresponding example ID suffix for each exported ELF. This checks movement, sound, framebuffer size and captures three frames.

## Play Sunset Rush

Fork `psp/default` through examples and run the resulting project with build. Use the D-pad to move the paddle. Cross (romdev B) serves the ball, starts the next wave or retries after losing the third life. Moving into the ball adds spin. Consecutive hits before returning to the paddle raise the multiplier. Hold Circle (romdev A) to deploy energy wings that catch wide rebounds. Save charge for emergencies. A full meter lasts 120 ticks and each brick restores 24.

The example uses freestanding MIPS II C with a small PSP import table for vblank, display setup, button input and two PCM channels. The builder links imports.s automatically for C projects. Keep the entry point named _start and use integer math. The plugin also accepts the original main.s assembly projects.

## Race Azure Ridge

Fork `psp/racing` for a 13-second mountain time trial. Hold Cross (romdev B) to accelerate, steer with the D-pad, brake with Down and press Circle (romdev A) while accelerating for a limited boost. The NOS bar shows the remaining boost. Watch the lane markings to anticipate turns. Traffic collisions and riding the road edge cost speed. Clean overtakes at 140 km/h or faster restore 30 boost ticks, up to the initial 180. Look for arrows on the outside of bends. Release and press Cross again to retry after finishing or running out of time.

This starter submits a PSP Graphics Engine (GE) command list via sceGeListEnQueue and waits with sceGeDrawSync. It uses 3D vertices, world/view/projection matrices, Gouraud shading and a generated 64×64 ABGR texture. The GE projects the road and cars. Sky, terrain, cars and HUD all use triangle batches. The code uses painter's order and a single framebuffer. Physical hardware cache handling and synchronization are outside this emulator test.

## Rebuild the included PPSSPP core

The npm package includes the pinned upstream source, submodule sources, notices and romdev changes. See NOTICE. The optional PPGE dialog and font atlases are omitted. The starters render their own text. To rebuild from the unpacked package on Linux with Emscripten 4.0.18, GNU Make, patch, Perl and Bash, run the following in a clean directory containing the package files.

```sh
mkdir build
tar xzf source/ppsspp.tar.gz -C build
ROMDEV_BUILD_DIR="$PWD/build" ROMDEV_PSP_OUT="$PWD/output" JOBS=2 bash source/build-ppsspp.sh
```

## Reproduce from the romdev repository

Run from the romdevtools package directory with its workspace dependencies installed. Building the emulator itself requires a pthread-capable Emscripten SDK. The retained build was tested with Emscripten 4.0.18 and Node 24 on Linux. Running the archive needs the same native GLES support as romdev's other hardware-rendered cores.

```sh
export ROMDEV_PSP_OUT="$PWD/build/psp-core"
JOBS=2 bash scripts/build-ppsspp.sh
node scripts/psp/pack.mjs "$ROMDEV_PSP_OUT" "$PWD/build/psp-preview"
export ROMDEV_PLUGIN_CATALOG="$PWD/build/psp-preview/catalog.json"
timeout 120 node scripts/psp/race-test.mjs "$PWD/build/psp-preview/race"
timeout 90 node scripts/psp/game-test.mjs "$PWD/build/psp-preview/play"
timeout 45 node scripts/psp/probe.mjs plain "$PWD/build/psp-preview/plain.png"
timeout 45 node scripts/psp/probe.mjs ir "$PWD/build/psp-preview/ir.png"
```

To refresh the starter code without rebuilding the core, pass an unpacked trusted preview’s `package/` directory to `pack.mjs` as its first argument. Keep the `wasm/` and `assets/` subdirectories intact. The packer reuses the matching source archive from the released 0.1.0 core. For a fresh build, keep the matching pinned checkout with initialized submodules for source distribution.

The build uses a dedicated checkout under `$ROMDEV_BUILD_DIR/ppsspp` (default `build/ppsspp`) and applies source overlays there. Set `ROMDEV_PSP_INCREMENTAL=1` to reuse existing objects from the same revision and SDK. After relocating an archive, update its absolute path in the catalog. The probe installs into a fresh temporary cache, runs offline, and tears down its own host. A server started with the same catalog can use the usual platform, examples and build tools.

## What the test covers

The racing test checks textured kerbs, steering, boost consumption and recovery, progress, finish, timeout, two retries and audio over 1,670 frames. Its optional output directory receives ridge.elf and six romdev screenshots.

The game test loads main.c from a project directory and exercises 560 frames of Sunset Rush. It checks movement, energy wing extension and drain, brick destruction, score changes, three lost lives, game over, retry, a successful catch after retry and audio. Its optional output directory receives sunset.elf and five romdev screenshots.

The assembly probe checks each backend separately. Each backend assembles and links the included source using the plugin, advances 90 synchronous frames and checks the guest clock, 480×272 readback, colors before and after pressing Cross, and non-silent PCM. The optional PNG is a romdev screenshot at frame 60. The final timing includes readback. It is sensitive to GPU load and frame pacing. This CPU-written framebuffer exercises GLES presentation.

- The generated pthread filesystem forwards C file operations to main. Writing only to the worker's JS filesystem can leave the CPU uninitialized. A failed load must stop before stepping the interpreter.
- The PSP-2000 model enables 64 MiB of RAM for homebrew starting at offset 128 MiB. The flat WASM arena must include that whole range.
- The app thread owns GLES and submission. It must drain present and sync requests before waiting for the next frame fence.
- The presentation shaders must agree on the precision of shared uniforms. A failed link can leave valid pixel data in guest VRAM with a blank output.
- Both CPU settings use interpreters in this build. Keep commercial games, the browser frontend, PSPSDK ABI compatibility, general C library support, general 3D performance, save states and long play sessions outside the validated scope.

## Multiple source files

Keep a starter's entry point and move reusable game logic into `src/*.c`, assembly into `src/*.s` and declarations into project-relative headers. The [PSP guide](MENTAL_MODEL.md#split-a-game-across-files) describes the file layout, exclusions and binary includes. Use `node --test scripts/psp/build.test.mjs` from the romdevtools package to exercise directory loading, ELF linking, asset embedding and error reporting with romdev's CPU-only tools.
