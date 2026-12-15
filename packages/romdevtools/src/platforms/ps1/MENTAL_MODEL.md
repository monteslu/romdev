# PlayStation (PS1) - mental model

The PS1 is a **3D machine**: a 33.87 MHz MIPS R3000A CPU + the GPU (2D/3D
rasterizer, drawing into 1 MB VRAM) + the GTE (Geometry Transformation Engine,
a CPU coprocessor for 3D math) + the SPU (24-voice ADPCM sound). romdev runs it on
**beetle_psx_hw** (Mednafen PSX) built to WASM, presenting through the
**native-gles / WebGL2 hardware GPU**.

## The one thing to know about rendering

PS1 homebrew draws by issuing **GPU primitives** (GP0 command packets) - not by
writing a raw CPU framebuffer. The core is `beetle_psx_hw`, the **hardware** renderer
(`hwRender: true`): it rasterizes the GPU command stream on the real GPU via
GLES3/WebGL2 (through romdev's native-gles bridge), exactly like a console.

The PS1 GPU is a **2D rasterizer**: no matrices, no Z-buffer, no perspective-correct
texturing. Everything 3D is the program's job, and the bundled `psx.c` helper lib does
it the way commercial games did:

1. **Transform on the GTE.** The GTE (coprocessor 2) rotates and perspective-projects
   a 16-bit vertex in about 15 cycles (`RTPS`). The lib subtracts the eye on the CPU,
   feeds the GTE camera-relative vertices in 1/256 units and reads back screen x/y +
   depth. Anything the GTE flags as saturated (behind the eye, off its coordinate
   range) falls back to a 16.16 software path that clips against the frustum.
2. **Packets in an ordering table.** Each polygon becomes a GP0 packet linked into an
   **ordering table** (2048 depth buckets, 16 per world unit). Walking it from the far
   end is the painter sort: there is no other hidden-surface removal.
3. **One DMA.** Channel 2 in linked-list mode sends the whole table to the GPU.
4. **Double buffering.** Two 320x240 buffers in VRAM; the display flips on vertical
   blank. `psx_vsync()` waits two blanks: **30 frames a second**, like most PS1 3D games.

Textures are 32x32, 15-bit, uploaded to a VRAM texture page (16 slots). Texturing is
**affine and nearest-neighbour**: split big floors into small quads or they swim.

### What the helper gives you (`#include "psx.h"`, auto-bundled)

- frame: `psx_clear`, `psx_backdrop` (gradient bands behind the scene), `psx_vsync`,
  `psx_frame` (frame counter)
- 3D state: `psx_camera`, `psx_model` (yaw + translate), `psx_light`, `psx_fog`,
  `psx_cull`, `psx_blend`, `psx_layer`
- 3D primitives: `psx_gtri`/`psx_gquad` (Gouraud), `psx_tquad` (textured, cutout),
  `psx_box` (lit box), `psx_billboard`, `psx_lit`, plus flat `psx_tri3d`/`psx_quad3d`
- HUD: `psx_rect`, `psx_grect`, `psx_panel` (half-transparent), `psx_text`,
  `psx_text_big`, `psx_number` (built-in 8x8 font, drawn as textured quads)
- `psx_texture(slot, texels)`, `psx_pad`, `psx_sin`/`psx_cos`, `psx_rand`

The PlayStation samples also use `psx_skyline(horizon, pan, sky, haze, lamps)`
after clearing the frame and `psx_marquee(title, tip, accent)` after the scene.
The skyline is a procedural background. It avoids consuming texture slots or
changing the gameplay random sequence. The title uses tinted, slanted glyphs
from the same atlas as the HUD. Allow up to twelve uppercase characters.

The N64 helper shares much of the camera and polygon API. Its games have
different controls, art, audio and platform-specific rendering code.

### The polygon budget

The transform is cheap; the rest of a polygon (sorting, fog, packet) is C on a 33 MHz
CPU. Measured on the core: about **350 to 400 quads fit in a 30 fps frame**; past that
the frame takes a third blank and the game slows down. A lit box costs about as much
as 2.5 quads. Polygons rejected off-screen still cost their transform.

### Sorting: use `psx_layer`

Polygons sort by their average depth, so a big floor polygon can land in front of a
small thing standing on it. `psx_layer(LAYER_GROUND)` pushes floors back in the sort,
`LAYER_DECAL` is for things painted on them, `LAYER_SHADOW` for blob shadows,
`LAYER_OBJECT` (default) for everything else. Keep one floor piece under about 5 units
deep. Half-transparent polygons can be drawn at any point (they are sorted too).

## CPU / memory map (R3000A, MIPS I, 32-bit, little-endian)

| Region | Address (KUSEG/KSEG) | Notes |
|--------|----------------------|-------|
| Main RAM | `0x8001_0000`+ (kseg0) / `0x0001_0000`+ | 2 MB. Programs load at `0x8001_0000`. |
| Scratchpad | `0x1F80_0000` | 1 KB fast on-chip RAM |
| Hardware I/O | `0x1F80_1000`+ | GPU (`...1810`), SPU (`...1C00`), SIO (`...1040`), DMA, timers |
| BIOS | `0xBFC0_0000` | HLE'd by default - you don't ship a BIOS |

Addresses are **little-endian**. `memory({op:'read', region:'system_ram'})` reads
main RAM.

## Booting - PS-EXE (no BIOS, no disc)

PS1 boots from a **2048-byte PS-EXE header** (magic `PS-X EXE`, with `pc0` / `t_addr`
/ `t_size` at fixed offsets). romdev's `build`/`cart` wrap a valid PS-EXE around your
code (`wrapPsExe`) - no CD image and no Sony BIOS needed.

How the EXE starts: the core runs the embedded **OpenBIOS**, and where the BIOS would
launch its shell the core calls a loader stub that copies the EXE into RAM and jumps
to `pc0`. That hook is a romdev patch to the core
(`scripts/patches/beetle-psx-exe-openbios-shell-hook.patch`): upstream only knows the
Sony BIOS offset. **A core built without it never starts the EXE**: you get the
OpenBIOS shell, a slowly spinning teal cube on dark teal at 640x478, whatever you
built. See TROUBLESHOOTING.

## Input

Homebrew reads the pad from **hardware** - the SIO handshake at `0x1F80_1040`
(send `0x01`, `0x42`, then read the two button bytes, waiting for the pad's ACK after
each byte). `input({op:'set'})` and `build({output:'run', holdInputs})` drive the
emulated pad; the game polls SIO with `psx_pad()`. RetroPad to PS1: `b` = CROSS,
`a` = CIRCLE, `y` = SQUARE, `x` = TRIANGLE, `l`/`r` = L1/R1. The examples use
`PAD_ACTION` (CROSS, so `b`) and `PAD_ALT` (SQUARE, `y`). Racing and puzzle also use
`PAD_CIRCLE` (`a`) for boost and hold respectively.

Two details that hang a hand-rolled pad read on this core: the transmit-ready flag is
`SIO_STAT` bit 0 (bit 2 never sets), and the receiver only arms after `SIO_DATA` has
been read once, so read it to flush before the first byte.

## Sound

Call `psx_music(song, tempo)` once before each `psx_vsync()`. A song holds
16 frequencies in Hz, with zero marking a rest. Tempo is the number of game
ticks per step. Four phrase variations play before the arrangement repeats.
The synth uploads two ADPCM loops at SPU byte offsets 0x1000 and 0x1010.
It uses voices 0 and 1 for lead and bass, 2 for a pitch-bent event such as
`psx_cue(660)`, 3 for echo, 4 for kick, and 5 for percussion. For additional
sounds, use voices 6 through 23 and leave those two sample blocks intact.

## MCP debug & inspection tooling - current state

- **`memory({op:'read', region:'system_ram'})`** - main RAM. Works.
- **`disasm` / `decompile`** - MIPS via rizin/Ghidra; `decompile` loads the PS-EXE at its `t_addr` (or a splat psx project's segment at its VA with `project`/`splatYaml`), so calls, globals and jump tables resolve during analysis and `provenance` says `loadedAt`. Works. (R3000A `jal` targets are
  absolute VAs - the analysis buffer is base-aligned so call-following works; see
  TROUBLESHOOTING if a fixed-VA image misbehaves.)
- **`frame({op:'verify'})` / screenshot** - render-health + capture. Works.
- **`cart` extract/wrap** - PS-EXE. Works.
- **`cpu({op:'read'})`** - live R3000A register file (`romdev_mips_regs_get`: r0..r31,
  LO, HI, PC). Works.
- **`audioDebug({op:'inspect', chip:'spu'})`** - the SPU register block at `0x1F80_1C00`
  (`romdev_spu_get`, the 1 KB window). Works.
- **`breakpoint` / `watch`** - not yet (those need interpreter-step + memory-path hooks
  patched into beetle; cpu({op:'read'}) and audioDebug are plain reads and are wired).
- **`background({view:'renderState'})`** (the `renderingContext` capability) is **N/A** (false) - 3D GPU machine, no 2D tile VDP to decode.

## Build pipeline

`build({platform:'ps1'})` cross-compiles with the from-scratch **mips-elf-gcc → WASM**
toolchain (little-endian libs; a small `softint.c` supplies 64-bit divide helpers on
the LE side), then `wrapPsExe` produces the bootable PS-EXE. `#include` the bundled
`psx.h` for the 3D renderer + HUD + pad helpers. A project that has its own `psx.c`
(every fork does) builds that copy instead of the bundled one, so you can change the lib.

## What's NOT bundled / hardware limits

- No CD-ROM/XA/streaming or MDEC video.
- `breakpoint`/`watch` not yet (need interpreter-step hooks; cpu({op:'read'}) and audioDebug are wired).
- `background({view:'renderState'})` is N/A (3D GPU, no tile VDP).

## Matching decompilation

`decomp({op})` is parameterized for splat **psx** projects (little-endian
words, `-march=r3000 -EL`, MIPS GCC, m2c `mips-gcc-c`, permuter `gcc`) but
has NOT been run on a real PS1 checkout yet: `import` records
`platformVerified:false` and the capability manifest keeps `decomp:false`
for ps1 until a known-matching PS1 function compares exact through it. The
loop itself is documented at `platform({op:'doc', platform:'n64', name:'decomp'})`.

The PS1 toolchain runs inside romdev like the N64 one, with no host tools:

- gcc 2.6.3-psx (the `cc1-psx-26` PS1 decomp projects pin) ships as WASM in
  romdev-toolchain-decomp-gcc, and assembles with the mips-linux-gnu binutils
  from romdev-toolchain-mips-gcc.
- maspsx, the projects' assembly post-processor, is a JS port in romdevtools.
- `decomp({op:'setup', project, root})` runs a fresh checkout's setup and
  extract chain in process: splat as romdev-splat, the project's own disc
  extractor, asset tool and string encoder as WASM modules shipped in
  romdev-toolchain-decomp-gcc, and the project's small Python steps (byte
  patcher, stage-graphics staging, PNG packing) as JS ports matched by content
  hash. A step romdev has no port for is reported and fails that target; it
  is never run on the host.
