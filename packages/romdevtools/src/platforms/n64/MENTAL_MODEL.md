# Nintendo 64 - mental model

The N64 is a **3D machine**: a 93.75 MHz MIPS R4300i CPU + the RCP (Reality
Co-Processor = RSP vector unit + RDP rasterizer) drawing into RDRAM, scanned out
by the VI (Video Interface). romdev runs it on **parallel_n64** (libretro) built to
WASM, rendering through the **glide64 GL HLE plugin** on the real GPU via romdev's
native-gles / WebGL2 bridge (`hwRender: true`).

## The one thing to know about rendering

The N64 core renders through **glide64** - a GL HLE plugin that interprets the game's
**GBI display lists** and rasterizes them on the real GPU. So romdev N64 homebrew draws
by building a **GBI (F3DEX2) display list** each frame and kicking the RSP, the way a
real game does; glide64 HLEs it onto the GPU. A software framebuffer (poking pixels
into RDRAM) shows **black** on glide64 - so don't do that.

**Use the bundled `n64.c` helper** (`#include "n64.h"`, auto-bundled). It writes the
display list a commercial game would:

- **hardware transform**: vertices go to the RSP as 16-bit, eye-relative positions
  (1/256 units) through a view matrix + a perspective projection (`G_MTX`, `G_VTX`,
  `G_TRI2`); the RSP clips them
- a **Z-buffer** (depth image cleared each frame): solid polygons draw in any order
- **textures** loaded into TMEM (`G_SETTIMG`/`G_LOADBLOCK`/`G_SETTILE`): 32x32 RGBA
  5551, perspective-correct and bilinear filtered, with cutout alpha
- the **colour combiner** (texel x shade) and **render modes** (opaque, texture edge,
  blended, decal), **hardware fog** through the two-cycle blender
- HUD text as **textured rectangles** from a 4-bit font in TMEM

How glide64 accepts the list without shipping Nintendo microcode: the RSP-HLE treats an
OSTask with `type==1` as graphics, and glide64 picks its command table by summing the
first 3072 bytes of the task's "ucode" - so the helper builds a block that *sums* to a
real F3DEX2 checksum (the bytes are never executed under HLE). GLideN64 uses the separate
F3DEX2 identifier in the task data. The default renderer needs RSP HLE.

For games using the original flat-colour API, pass
`options: ["-DROMDEV_N64_LLE"]` to `build` to select the bundled
`lib/c/lle/n64.h` and `n64.c` instead. Keep `#include "n64.h"` in your game.
This version projects triangles on the CPU and emits RDP fill rectangles.
Its RSP program forwards native commands to the RDP under low-level emulation.
It also supports HLE. It uses 16-bit colours and lacks the default renderer's
textures, lighting and text API. The current 3D genre examples need the default
renderer.

### Console exports

For a flat-colour project without its own renderer, use the bundled LLE helper.
When the project contains its own n64.c and n64.h those files take priority.
The default textured examples use HLE and cannot be converted just by
changing the boot code.

```js
build({platform:"n64",output:"project",path:"/absolute/game",
  options:["-DROMDEV_N64_LLE"],
  outputPath:"/absolute/preview.z64",
  n64Export:{path:"/absolute/cartridge.z64",title:"SKY RACE",code:"SR"}})
```

The preview keeps the romdev loader for parallel_n64. The second file uses
the libdragon NTSC compatibility loader and the original 1 MiB payload.
A game using this path has run on SummerCart64. With default directory
exports, compatible builds automatically pair `.romdev/game.z64` with
`.romdev/game.flashcart.z64`. Use only the current result's `n64.path`.
An older file can remain after a failed or incompatible build.

Set `n64Export.boot` to `"universal"` for an experimental dual-boot image.
The dev trampoline starts a modified RAM initializer and loads the same
payload at 0x80000400 from ROM offset 0x2000. This has reached gameplay on
parallel_n64. Real hardware and OpenEmu still require separate checks.
Both console modes require the bundled RSP forwarder or a matching copy.
Detection checks the compiled instructions and cannot guarantee playability.

The API is the PS1 lib's with an `n64_` prefix (`n64_clear`, `n64_backdrop`,
`n64_camera`, `n64_model`, `n64_light`, `n64_fog`, `n64_layer`, `n64_gquad`,
`n64_tquad`, `n64_box`, `n64_billboard`, `n64_text`, `n64_flip`...). The genres
share a starting structure with PS1 and use different sets of models and rules.
`n64_taper(rx,rz,height,ratio,base,tip)` builds an octagonal mesh with a top cap
and an open base. Use `FIX(1)` for the ratio to get a cylinder, or zero for a
cone. See the round mallets in Frost Cup and the roadside trees in Alpine Rush.
`n64_logo(y,scale,text,top,bottom)` draws a centered gradient heading.

### Order matters for three things

The Z-buffer sorts solid polygons, but: the **backdrop** must come first, **half-
transparent** polygons after the solid ones (they test Z but do not write it), and the
**HUD** last. Polygons lying exactly on another surface (road markings, a platform top,
blob shadows) need `n64_layer(LAYER_DECAL)` or `LAYER_SHADOW` (the RDP decal mode) or
they Z-fight.

### Limits worth knowing

- world coordinates must stay within about 127 units of the camera (16-bit vertices)
- TMEM is 4 KB: one 32x32 16-bit texture at a time (the lib reloads on change, so
  batch polygons by texture)
- the display list holds 30000 commands and 12000 vertices a frame; past that polygons
  are dropped, not corrupted
- **frame pacing**: this core hands the host a frame at every buffer swap AND every
  vertical blank, so `n64_flip()` waits ONE blank and the game runs at 30 fps in romdev
  (two host frames per game frame). `VI_PER_FRAME` in `n64.c` is the knob.

### ROMs built with other SDKs

Current **libdragon** (rdpq, tiny3d) draws through its own RSP microcode. An HLE plugin
only understands the original microcodes, so such a ROM runs but never presents a frame
here (`frame` tools answer "no frame produced yet"). Inside romdev, build with the
bundled helper.

## CPU / memory map (R4300i, MIPS III, 64-bit, big-endian)

| Region | KSEG | Address (virtual) | Notes |
|--------|------|-------------------|-------|
| RDRAM (cached)   | kseg0 | `0x8000_0000`+ | main RAM, 4 MB (8 MB with Expansion Pak) |
| RDRAM (uncached) | kseg1 | `0xA000_0000`+ | same RAM, bypasses cache - use for the framebuffer |
| Cart / PIF / RCP MMIO | kseg1 | `0xA300_0000`+ | SP/DP/VI/AI/PI/SI registers |

Addresses are **big-endian**. `memory({op:'read', region:'system_ram'})` reads RDRAM.

## Booting - header + IPL3

A flat code image is not a bootable ROM. parallel_n64 HLEs the PIF boot: it copies
ROM `0x40..0xFFF` into RSP DMEM and **executes it as the IPL3**. romdev's
`build`/`cart` wrap a valid 64-byte header (magic `0x8037_1240`) + a minimal
clean-room IPL3 (PI-DMA the game cart→RDRAM, jump to entry) + the game image. You
don't write the header/IPL3 - the toolchain does (`wrapN64Rom`).

## Input

Homebrew reads controllers from **hardware** (the PIF/JoyBus), not via injection. The
host's `input({op:'set'})` / `build({output:'run', holdInputs})` drive the emulated pad; the game polls JoyBus and
sees them. `n64_pad()` sends the PIF a 64-byte command block through the SI and reads
the reply (buttons + stick); it also folds the analog stick into the four direction
bits. RetroPad to N64: `b` = A, `y` = B, `l2` = Z, `start` = START, `l`/`r` = L/R.
The examples use `PAD_ACTION` (A, so `b`) and `PAD_ALT` (B, `y`).

## Sound

The Audio Interface reads stereo samples from RDRAM by DMA. The examples call
`n64_music(song, tempo)` once per frame. The helper writes through the uncached
alias and refills free AI slots. It advances by samples generated, so a slow
render frame does not change note lengths. A song has 16 frequencies in Hz.
Each tempo unit advances by 267 samples. With the default HLE renderer this
gives roughly one game tick per unit. Trigger a short effect with
`n64_cue(660)`. Use audioDebug to inspect the AI registers.

Check `audio.fromHost` and `audio.paddedSamples` when recording a video. This
core can deliver audio for VI frames only while reporting both VI and swap
frames for video. That can leave a silent tail of about half a recording.
For a synchronized preview, keep only the first `fromHost` samples and stretch
that audio to the video duration while preserving pitch.

## MCP debug & inspection tooling

N64 is at **full parity** with the tile systems wherever the hardware allows:

- **`cpu({op:'read'})`** - live R4300i register file (`romdev_mips_regs_get`).
- **`breakpoint` / `watch`** - PC breakpoints + memory watchpoints, hooked into the
  interpreter step + memory R/W paths.
- **`audioDebug({op:'inspect'})`** - AI registers.
- **`memory({op:'read', region:'system_ram'})`** - RDRAM.
- **`disasm` / `decompile`** - MIPS via rizin/Ghidra (R4300 is well-supported).
- **`frame({op:'verify'})`** - render-health (nearlyBlank guard) for no-vision agents.
- **`background({view:'renderState'})`** (the `renderingContext` capability) is **N/A** (false) - that decodes 2D tile/sprite VDP state,
  which a 3D framebuffer machine doesn't have. Not a missing feature.

## Build pipeline

`build({platform:'n64'})` cross-compiles with a from-scratch **mips-elf-gcc → WASM**
toolchain (cc1 → as → ld → objcopy orchestrated from JS, like the m68k path), big-
endian libs, then `wrapN64Rom` produces the bootable image. `#include` the bundled
`n64.h` for the 3D helpers (display-list build + VI setup + pad). A project that has its
own `n64.c` (every fork does) builds that copy instead of the bundled one.

## What's NOT bundled / hardware limits

- No custom RSP microcode path (glide64 HLEs the standard F3DEX-style display lists).
- No real-hardware Expansion Pak detection beyond the standard 4/8 MB split.
- `background({view:'renderState'})` is N/A (3D, no tile VDP).

## Reverse engineering and matching decompilation

`disasm({target:'decompile', platform:'n64', address, project})` resolves the
address through a registered splat project's segment map (a relocated code
segment or an overlay is NOT where the header's entry formula says), loads
that segment at its true VA and names the project's symbols; without
`project` it falls back to the boot-segment formula and says so in
`provenance.warning`. The full matching loop - the project's own IDO/GCC,
compile-and-compare with one aggregate verdict, permuter search, integrate
with full-ROM verify, live trace/coverage (real PC breaks)
- is `decomp({op})`: read `platform({op:'doc', platform:'n64', name:'decomp'})`.
