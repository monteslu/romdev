# Sega Dreamcast - mental model

The Dreamcast is a **3D machine**: a 200 MHz Hitachi SH-4 CPU (with an on-die FPU/
vector unit) + the PowerVR2 (CLX2) **tile-based deferred renderer** drawing into
8 MB VRAM, plus the AICA sound system (an ARM7 CPU + DSP). romdev runs it on
**Flycast** built to WASM, presenting through the **native-gles / WebGL2 hardware
GPU**, with the **reios HLE BIOS** so you don't ship a real `dc_boot.bin`.

## The one thing to know about rendering

Flycast is **GPU-first**: the PowerVR2 is a Tile Accelerator (TA) - homebrew normally
submits TA display lists (polygon/vertex lists) that the GPU rasterizes. romdev runs
Flycast `hwRender: true` (the real GPU via WebGL2). **BUT** the core is configured
with `flycast_emulate_framebuffer: enabled`, which gives a working **direct-framebuffer
scanout** path - a program that writes the DC framebuffer displays (verified: a
framebuffer-writing program captured ~727k pixels). So both routes work:

- **Direct framebuffer** (simplest for 2D / first pixels): write VRAM and let the
  emulated-framebuffer path scan it out. The starting point for "just show something."
- **TA / GPU** (the real path for 3D): submit PowerVR2 TA lists. The native SDK,
  **KallistiOS (KOS)**, wraps the TA and ships an OpenGL port - lean on KOS rather than
  hand-rolling the TA command encoding.

Decide which your homebrew uses; the bundled helper lib targets the framebuffer path
first (like a software front end) and grows toward TA.

## CPU / memory map (SH-4, 32-bit, little-endian)

| Region | Address | Notes |
|--------|---------|-------|
| System RAM | `0x8C00_0000`+ | 16 MB main RAM (KOS links code here) |
| VRAM | `0xA500_0000`+ | 8 MB texture/framebuffer RAM |
| Hardware regs | `0xA05F_xxxx` | PowerVR2 (TA/CORE), Holly, GD-ROM, AICA, Maple |
| AICA RAM | `0x00800000` (AICA bus) | ARM7 sound RAM |

Addresses are **little-endian**. SH-4 uses **PC-relative loads** for constants/
addresses (`mov.l @(disp,PC)`) heavily - relevant for RE base-address alignment.
`memory({op:'read', region:'system_ram'})` reads main RAM.

## Booting - KOS ELF + reios HLE (no disc needed for the dev loop)

A real Dreamcast boots from a GD-ROM with an `IP.BIN` bootstrap (a CDI/CHD disc image).
For homebrew, that's heavy. romdev uses Flycast's **reios HLE BIOS** (`flycast_hle_bios:
enabled`), and KallistiOS produces a ready-to-boot **ELF** - Flycast loads the raw KOS
ELF directly, so you skip the disc-image dance. (Build a disc image only if a specific
title demands it.) `build({platform:'dreamcast'})` produces the loadable image.

## Playable examples

```js
examples({op:"fork",example:"dreamcast/racing",path:"/tmp/sunset",name:"Sunset"})
build({output:"run",platform:"dreamcast",path:"/tmp/sunset",frames:60})
```

Press Start to play. All five genre forks include `arcade.h`. Its software renderer projects 3D points onto a 320×240 grid and doubles each pixel horizontally and vertically for 640×480 output. To add a model, use `project(x,y,z)` on each vertex with positive depth and submit the faces from far to near with `face()`. There is no depth buffer. Use `dreamcast/racing` for an example of keeping a car on a curve by sampling the same road centre for the car and its lane.

The renderer draws to a second VRAM page and updates both field addresses at the scanline wrap. Updating only the first field can leave every other field reading a page being redrawn.

## Input

Homebrew reads controllers over the **Maple bus** (`0xA05F_6C00`+) - the DC's
peripheral protocol. KOS abstracts this (`maple_enum_*`, controller state). The host's
`input({op:'set'})` / `build({output:'run', holdInputs})` drive the emulated controller; the game polls Maple.

With romdev input, `b` presses Dreamcast A, `a` presses B, `y` presses X and `x` presses Y. In the games, call `controls()` once per tick. Use `held` for steering and `pressed` for actions like switching lanes.

The bundled dc_pad() submits two words (command and function) and waits for the Maple DMA reply. Test it with the input lights in dreamcast/hello. When handling single presses, compare the new button mask against the previous one.

## Sound

The **AICA** = an ARM7 CPU + DSP with its own RAM. The SH-4 uploads a sound program +
samples to AICA RAM and triggers channels. KOS ships an AICA sound driver
(`snd_stream`). `audioChips` lists `aica`.

The games generate two PCM16 samples at startup. Channels 0 and 1 play melody and bass, 2 plays event cues, 3 plays harmony and 4 plays short noise accents. Edit the sixteen frequencies in `main.c` to change the tune. A zero is a rest. The final argument to `present()` sets the number of game ticks per note.

## MCP debug & inspection tooling - current state

- **`run` / `screenshot` / `frame({op:'verify'})`** - boots + presents + render-health.
  Works. (reios HLE; the framebuffer path captures pixels.)
- **`memory({op:'read', region:'system_ram'})`** - SH-4 main RAM. Works.
- **`disasm` / `decompile`** - SH-4 via rizin (`sh`) + Ghidra (SuperH4 SLEIGH). Works.
  (Good decompile quality; SH-4 is a clean 32-bit RISC.)
- **`build`** - sh-elf-gcc → WASM toolchain. Works.
- **`cpu({op:'read'})`** - live SH-4 register file (`romdev_sh4_regs_get`: r0..r15, pc,
  pr, gbr, vbr, sr, mac, fpul + decoded SR flags). Works.
- **`audioDebug({op:'inspect', chip:'aica'})`** - the AICA's 64 PCM/ADPCM channels
  (key-on / volume / pitch / loop / format) + master volume (`romdev_aica_get`). Works.
- **`breakpoint` / `watch`** - not yet (need interpreter-step + memory-path hooks in
  flycast; cpu({op:'read'}) and audioDebug are plain reads and are wired).
- **`background({view:'renderState'})`** (the `renderingContext` capability) is **N/A** - 3D TA machine, no 2D tile VDP to decode.

## Build pipeline

`build({platform:'dreamcast'})` cross-compiles with an **sh-elf-gcc → WASM** toolchain
(adapted from KOS's `dc-chain`; SH-4 is single-endian little, so no be/el split). The bundled bare startup code and dc.h provide framebuffer setup and input. Keep the .elf extension so Flycast selects its executable loader.

## What's NOT bundled / hardware limits

- No GD-ROM/CDDA streaming or VMU save emulation in the dev loop.
- `breakpoint`/`watch` not yet (need interpreter-step hooks; cpu({op:'read'}) and audioDebug are wired).
- `background({view:'renderState'})` is N/A (3D TA, no tile VDP).
