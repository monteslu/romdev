# Examples

All 29 platforms include five playable genres, with additional hardware demos and specialized starters. Choose a game with similar controls or mechanics and fork it into an empty directory. Run it once before changing the code.

```js
examples({op:"list", platform:"pico8"})
examples({op:"fork", example:"pico8/racing", name:"Coast", path:"/tmp/coast"})
build({output:"run", platform:"pico8", path:"/tmp/coast", frames:60})
```

Use `examples({op:"show", example:"nes/shmup"})` to inspect another example while keeping your project open. The directory build includes the runtime, sound driver and data files selected by the fork. A single source file may depend on companion files.

## Generate a rotating landscape

[Ridge](https://github.com/monteslu/retro-3d-ridge) is generated with `encodeArt`. To try it, choose a new absolute output directory and call

```js
const game = await encodeArt({stage:"scene3d",sceneMode:"ridge",intent:"homebrew",
  platform:"snes",outputDir:"/tmp/ridge-snes"})
await loadMedia(game.loadMedia)
```

Listen for *River Walk* as you rotate. The SNES plays it on the SPC700. Change `platform` to `genesis` and choose a fresh directory to hear the YM2612 arrangement.

Use `game.controls` to explore. Edit the native source and pass `game.build` to `build`. The [asset guide](../src/platforms/_guides/ASSETS.md) covers changing the terrain and targeting other systems.

## Test a starter

Use `examples({op:"list",platform:"nes",query:"catch fruit and avoid hazards"})` to search by mechanics. The catalog has 204 examples across 25 systems. NES, GBC, Genesis, SNES and DOS share a catch game called Moon Harvest. The fork copies the rules into `game.h`, native sprites into `art.h` and hardware setup into `main.c`. Start or A begins a round, and left and right move the basket. On DOS use Space to start.

Pass the fork's `testGameplay` object to `build`. The editable copy is `romdev-test.json`. Replace its relative path with the absolute project directory when calling a remote server. For catch games, inspect `review.passed` for movement, scoring, a dodge, three hits and restart. For the original NES, GBC, Genesis and DOS platformers, inspect `gameplay.passed`. Other starters check for visible screen changes during input. Adapt those tests to the rules of your own game.

Use the [delivery guide](../README.md#replay-a-fork-and-check-the-delivered-file) to compare frames across builds and check the final ROM.

## Source layout

Each example fits the convention:
- The entry point is usually `main.c`, `main.asm`, `main.s` or `main.p8`.
- Builds with `build({output:'rom', platform, source})` (most platforms) or with
  the per-platform extra below.
- Produces a runnable ROM for the matching emulator core.

| Platform     | Source               | Toolchain | Extra build args                     |
| ------------ | -------------------- | --------- | ------------------------------------ |
| nes          | `nes/main.c`         | cc65      | `linkerConfig: "chr-ram"` (writes tiles at runtime via PPUADDR/PPUDATA; preset defines OAM segment + drops CHR-ROM region) |
| nes (full game) | `nes/space-shooter/` | cc65   | Canonical complete-game reference - a generic fixed-shooter showing "NES-shaped C": bit-packed alien state, 5-col formation for the 8-sprite/scanline limit, correct OAM-staging order, shields/HUD as BG tiles, CHR-RAM upload, APU SFX. Build with `linkerConfig: "chr-ram-runtime"` + `nes_runtime.c`. See its README. |
| c64          | `c64/main.c`         | cc65      | Direct VIC-II + screen-RAM demo: paints background, writes a greeting as screen codes into screen RAM with white-on-blue color, cycles the border color. C89 (cc65) - no mixed decl/code. |
| atari2600    | `atari2600/main.asm` | dasm      | Standard NTSC kernel (3 vsync + 37 vblank + 192 visible + 30 overscan) with a single GRP0 sprite, joystick-driven movement, and the vector table at $FFFA. |
| atari2600 (gallery shooter) | `atari2600/templates/gallery_shooter.asm` | dasm | Fixed-shooter 2600 game using the RIGHT TIA objects (not playfield "barcode" bars): P0 double-width cannon, P1 + NUSIZ1=%011 = a row of 3 hardware-replicated enemies, M0 = shot. The enemy row marches + drops at the edges; button fires. The 2600-idiomatic genre layout. `examples({op:'fork', example:"atari2600/mini_invaders", name, path})`. |
| atari7800    | `atari7800/main.c`   | cc65      | Minimal MARIA bring-up: DLL pointing at a single-zone DL, palette load, CHARBASE = 0. cc65 can't constant-fold pointer→int for static initializers, so the DL/DLL addresses are patched in at runtime in `main()`. |
| lynx         | `lynx/main.c`        | cc65      |                                      |
| snes         | `snes/main.asm`      | asar      |                                      |
| genesis      | `genesis/main.s`     | m68k-elf-as |                                      |
| gb           | `gb/main.c` (default) or `gb/main.asm` (`language:"asm"`) | sdcc sm83 port (C, default) / rgbds (asm) | C example cycles the BG palette every 32 frames. Asm example shows yellow 'H' on light BG, scrollable with A. SDCC GB hardware-register header: `gb_hardware.h` (copied in by `examples({op:'fork'})`). |
| gbc          | `gbc/main.asm`       | rgbds (asm) / sdcc sm83 (C) | The bundled example is an asm CGB-color demo (yellow 'H' on a true-blue BG, only possible on GBC). C is also supported via SDCC sm83 - same as GB. |
| sms          | `sms/main.c` (or `sms/templates/*.c`) | sdcc | Pair with the bundled `sms_crt0.s` (passed via `crt0` arg) - boots into a real cartridge with vector table + SP=$DFF0 + IM 1. Yellow 'H' on blue, scrollable with P1-B1. The 10 examples under `sms/templates/` (default, hello_sprite, tile_engine, shmup, shmup_2p, platformer, puzzle, sports, racing, music_demo) all use this crt0 - `examples({op:'fork'})` copies it in automatically. |
| gg           | `gg/templates/default.c` (or any other example) | sdcc | GG ships its own `gg_crt0.s` (byte-identical to SMS's). Real visible-and-runnable default: VDP Mode 4 init + palette + yellow 'H' centered in the 160×144 visible viewport + B1 scroll loop. The 9 examples (default, hello_sprite, tile_engine, shmup, platformer, puzzle, sports, racing, music_demo) all link the GG runtime + crt0 via `examples({op:'fork', example:"gg/<name>", name, path})`. |
| gba          | `gba/templates/*.c`  | arm-none-eabi-gcc | Default runtime = **libtonc** (`#include <tonc.h>`). 9 examples incl. `tonc_hello`, `tonc_hello_sprite`, the 5 genre games, and `maxmod_demo` (music). Pass `runtime:"libgba"` for the devkitPro API, `runtime:"none"` for bare newlib. **Always call `irq_init(NULL); irq_add(II_VBLANK, NULL);` before `VBlankIntrWait()`** - otherwise the BIOS halts forever. |
| pce          | `pce/<template>/main.c` | cc65 (HuC6280) | HuCard homebrew, no BIOS. Ships a direct-register VDC/PSG helper lib (`pce.h` + `pce.lib`) - cc65 has no PCE sprite/sound library. Examples: `sprite_move`, `catch_game`, `music_sfx`, plus the 5 genre games (shmup/platformer/puzzle/sports/racing). **`#include <stdint.h>`** for int8/16/32_t - `pce.h` only typedefs u8/u16. The genre games fill the BAT (32×32 virtual screen); the platformer smooth-scrolls via the VDC BXR register. |
| msx          | `msx/<template>/main.c` | sdcc (z80) | Boots cartridge homebrew on the open C-BIOS (no proprietary ROM). Ships an AY-3-8910 + TMS9918/V9938 VDP helper lib (`msx_hw.h` + `msx_vdp.c`). Examples: `sprite_move`, `catch_game`, `music_sfx`, plus the 5 genre games. The bundled `msx_crt0.s` (applied by the dir-build recipe automatically) emits the `"AB"` cartridge header at $4000 + INIT pointer - **C-BIOS shows its logo for ~2-3 s, then CALLs INIT**, so run ≥240 frames before screenshotting. The platformer column-streams the SCREEN 2 name table for a tile-by-tile scroll. |
| gametank | `gametank/templates/*.c` | cc65 | The fork includes the SDK, draw queue, shared HUD and ACP music and effects. Allow time for graphics RAM uploads at boot. |
| n64 | `n64/<genre>/main.c` | mips-elf-gcc (C) | The five games use F3DEX2 display lists, depth buffering and stereo AI audio. Try `n64/racing` for Alpine Rush. The `.z64` builds require RSP HLE, as provided by the bundled glide64 setup. |
| ps1 | `ps1/<template>/main.c` | mips-elf-gcc (C) | Five 3D games use GTE transforms, GPU packets and six SPU voices. Try `ps1/platformer` for jet-assisted movement or `ps1/sprite_move` for a simple input and audio demo. The PS-X EXE boots under OpenBIOS. |
| dreamcast | `dreamcast/<template>/main.c` | sh-elf-gcc (C) | Five games use `arcade.h` for software projection, RGB565 page flipping, Maple input and five AICA voices. Try `dreamcast/racing` for projected road geometry. The standalone `hello` tests color bars and controller input. The output is an ELF for Flycast. |
| sync32 | `sync32/templates/*.c` | arm-none-eabi gcc | Each standalone game draws an indexed canvas and synthesizes stereo PCM. See the [sync32 guide](../src/platforms/sync32/MENTAL_MODEL.md) for audio ring capacity and controller input. |
| pico8 | `pico8/templates/*.p8` | Lua and FAKE-08 | Fork a complete text cart as `main.p8`. Edit the Lua and the graphics and music sections together. The packager also accepts bare Lua via `source`. See the [PICO-8 guide](../src/platforms/pico8/MENTAL_MODEL.md). |

## Guides

- **[porting-across-platforms/](porting-across-platforms/README.md)** - building
  the *same* arcade game on many systems? Read this first. A per-platform matrix
  of the right rendering primitive (OAM sprites vs. VIC chars vs. Lynx blitter
  vs. 7800 display-lists vs. 2600 beam-raced TIA) so you don't get "correct but
  ugly" output. Prototype on GBA/Genesis, then port the render layer downward.
- **[art-first-workflow/](art-first-workflow/README.md)** - converting pixel-art
  editor output (Aseprite/Tiled/GIF/TexturePacker) into platform-native tiles.

## On-demand starters

romdev includes 19 platforms in the base installation. Dreamcast includes local starters and fetches Flycast and SuperH GCC on demand. DOS (`dos`), PSP (`psp`), PlayStation 2 (`ps2`), Nintendo DS (`nds`), Sega Saturn (`saturn`), Amiga 500 (`amiga`), Macintosh II (`mac`), Atari 5200 (`atari5200`) and Atari 8-bit computers (`atari800`) are public on-demand plugins. They appear in discovery immediately. The first fork, build, guide read or media load downloads and verifies the pinned package. Use `platform({op:"resolve",platform:"dos"})` to prefetch for offline work. No separate compiler, emulator or debugger installation is needed.

All 29 game platforms offer `platformer`, `shmup`, `puzzle`, `sports` and `racing`. Combine a platform ID with a genre to fork a starter, such as `dos/racing`, `psp/shmup`, `ps2/puzzle`, `nds/sports` or `saturn/racing`.

For Atari 8-bit computers, fork `atari800/platformer` or another genre. Build a 16 KiB `.car` with ca65. Allow 240 frames for boot, then use the D-pad and B for fire. The default machine is an NTSC 800XL. Load `.xex` programs or bootable `.atr` disks with their original extensions.

For Atari 5200, fork `atari5200/platformer` for Sunspire or another genre. The ca65 project builds a 32 KiB `.a52` cartridge. Allow 180 frames for startup. Move with the D-pad and use A for Fire 1. Read `system_ram` at $82–$84 for score, lives and mode (1 playing, 2 lost, 3 won). Release and press A to restart after a win or loss.

For Macintosh II, fork a color game such as `mac/platformer`, `mac/default` for Night Signal or `mac/color` for Aurora. Run `build(game.testGameplay)` for a 120-frame warmup and an input check. The plugin runs single-segment 68k MacBinary applications built by romdev. It provides a subset of QuickDraw without booting Mac OS. Use `#include "romdev_mac.h"` for 8-bit indexed, 16-bit RGB555 or 32-bit direct pixels.

Try `amiga/default` for Star Ferry. Run `build(game.testGameplay)` to allow 850 frames for PAL floppy boot and test the joystick.

Use `dos/platformer` or `dos/comet` for C and `dos/default` or `dos/plasma` for NASM. Try `psp/racing` or `psp/default`, `ps2/prism` or `ps2/default`, and `nds/default`. For NES, GBC, Genesis and DOS platformers, edit `game.h` before changing the engine.
