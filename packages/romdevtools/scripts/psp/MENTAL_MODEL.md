# PSP homebrew

Check the plugin with `platform({op:"list",platform:"psp",slim:true})`. When a catalog entry is available, the first fork installs it automatically. Use `platform({op:"resolve",platform:"psp"})` to prefetch.

Fork Sunset Rush with `examples({op:"fork",example:"psp/default",path:"/absolute/project",name:"Sunset"})`. Edit main.c and run `build({platform:"psp",output:"run",path:"/absolute/project",frames:20})`. A first black frame during boot is normal. Use romdev input, screenshots and audio capture.

- Steer with Left and Right. Press Cross (romdev B) or Start to serve, continue or retry. The paddle edge and movement change the return angle. Consecutive bricks multiply points until the next paddle touch. Each run starts with three lives. Hold Circle (romdev A) to widen the paddle for up to 120 ticks. Each broken brick adds 24 ticks, capped at 120. Release Circle to save energy.
- The plugin compiles freestanding little-endian MIPS II C with O32, soft float and no small-data references. Keep `void _start(void)` and the external declarations used by your game. The builder links the import table at build time. Use integer math and static storage. No C library, runtime helpers, PSPSDK or firmware are required by this example.
- The ELF loads at 0x08804000. Sunset Rush uses 32-bit ABGR in uncached VRAM at 0x44000000. The visible area is 480 by 272 and rows have 512 pixels. Wait for vblank before each update. Restore covered areas from the background instead of redrawing everything.
- The button mask is the second word of a 16-byte controller record. PCM samples are signed 16-bit mono at 44.1 kHz. The example reserves separate channels for music and effects.

## Four arcade starters

All four use a shared `arcade.h` for font rendering, clipped drawing, vblank, music, effects and input. Edit the game rules in `main.c`. Start restarts a round. Cross (romdev B) retries after winning or losing. Circle maps to romdev A.

| Example | Goal | Controls |
| --- | --- | --- |
| `psp/platformer` Ember Ascent | Light five lanterns and reach the upper bell within 35 seconds. Falling costs two seconds. | Move left or right, press Cross to jump. Jump near each edge and change direction at the right tower. |
| `psp/shmup` Abyss Patrol | Intercept 24 jellyfish over three waves. Five misses end the dive. | Use the D-pad, hold Cross for sonar pulses, press Circle for a burst once the meter fills. |
| `psp/sports` Coral Cup | Win five rallies against the computer. | Move left or right. Press Cross to serve or jump. Touch Circle in midair to spike. Offset the contact to steer returns. |
| `psp/puzzle` Orbit Lock | Darken all nodes in each of six locks within 40 moves per lock. | Use the D-pad to select a node. Cross flips that node and its neighbors in four directions. Circle undoes one move. |

## Azure Ridge

Fork `psp/racing` for a 3D time trial. Hold Cross (romdev B) to launch and accelerate. Steer with Left and Right, brake with Down, and hold Circle (romdev A) with Cross to spend a limited boost. Pass traffic cleanly at 140 km/h or more to earn 30 boost ticks per pass. Follow the roadside arrows. A crash cuts speed. Beat the 13-second clock and release then press Cross to retry.

- Edit `asphalt` to change the 64×64 ABGR road texture. `strip` emits two triangles. Coordinates are signed 16-bit, +Y is up and +Z points away. The PSP Graphics Engine (GE) performs projection, shading and perspective texture sampling.
- Keep the display list, vertices and texture aligned and live through `ge_sync(0)`. The code writes GE commands into RAM, calls `ge_submit` and waits before reusing RAM. It draws from back to front with depth testing disabled. Use a new batch before changing texture state.
- This preview covers CPU framebuffer presentation and an emulated GE triangle pipeline. General SDK compatibility, physical PSP cache coherency, VFPU support, PRX, UMD and commercial games remain unverified.

## Split a game across files

Keep the entry in `main.c`. Put extra C and assembly files under `src/` and shared declarations in `lib/game.h`. Include headers with project-root paths such as `#include "lib/game.h"`. Use `.incbin "art/ship.bin"` from assembly to embed a raw asset. Each helper is compiled separately and linked after the entry, so declare shared globals with `extern` in the header and define them in exactly one source file.

When reading a project directory, the builder selects `main.c`, falling back to `main.s`. To use another entry, set `entry:"demo/start.c"`. All other `.c` and `.s` files under `src/` join the build in sorted order. Leave standalone demos outside that directory or exclude them with `exclude:["src/experimental/**"]`. Use lowercase suffixes. The builder collects `.h`, `.inc`, `.bin`, `.dat`, `.pal` and `.raw` from the project tree, skipping dotfiles, symlinks and directories named build, dist or node_modules. Keep inputs within 256 files and 8 MiB.
