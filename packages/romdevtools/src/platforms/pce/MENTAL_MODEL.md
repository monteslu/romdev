# PC Engine / TurboGrafx-16 - mental model

One page. Read once before you write your first PC Engine game. The
troubleshooting doc (`platform({op:'doc', platform:'pce', name:'troubleshooting'})`) is for when something's broken; this is
the "what's going on" version.

For a playable rotating landscape, use `encodeArt({stage:"scene3d",sceneMode:"ridge",platform:"pce",intent:"homebrew",outputDir:"/absolute/new-ridge"})`. Omit `path` and `views`. Use the returned controls and see the [asset guide](../_guides/ASSETS.md) for terrain edits.

## Start here - don't write the register pokes from scratch

romdev ships a **hardware helper library** (`src/platforms/pce/lib/c/`:
`pce_hw.h` + `pce_video.c` + `pce_input.c` + `pce_sound.c`) so you call
`vce_set_color()`, `vram_write()`, `set_sprite()`, `satb_dma()`, `pce_joy_read()`,
`psg_tone()` instead of poking VDC/VCE registers by hand. cc65 has **no** sprite
library, so this lib is how you get pixels on screen.

The fastest way to a working game: **fork the example game whose core loop is
nearest yours - `examples({op:'fork', example:"pce/shmup", name, path})`** - or any
of `platformer` / `puzzle` / `sports` / `racing`, the full genre set. For a smaller
starting point fork `pce/sprite_move` (also `music_sfx`, `catch_game`). Either drops
a complete, *building* project - a verified playable example + the helper lib +
docs. Read the example's `main.c`, then change it. The examples live in
`examples/pce/`. The genre examples fill the BAT (32×32 virtual screen); the
`platformer` smooth-scrolls the background via the VDC BXR (R7) register.
**Gotcha:** `#include <stdint.h>` for int8/16/32_t - `pce.h` only typedefs u8/u16.

## CPU - HuC6280 (a 65C02 superset)

The HuC6280 is a 65C02 core with extras: a memory-mapping unit (MPR registers),
a built-in sound chip (PSG), a timer, and block-transfer instructions (`tii`,
`tia`, etc.). For C development with cc65 you mostly don't touch the MPR - the
`pce` target's runtime maps the HuCard and 8 KB of work RAM for you.

```
CPU address space (16-bit, banked via 8 MPRs that map $2000 windows):
  $0000-$1FFF   work RAM (8 KB) - also the stack ($21xx page)
  $4000-$BFFF   (mapped HuCard / hardware via MPR)
  $E000-$FFFF   HuCard ROM (reset/IRQ vectors at $FFF6+)
```

cc65 links your C `_CODE` into ROM and runs `pce/crt0.s`, which clears `.bss`,
copies `.data`, sets the stack, runs constructors, then calls `main`.

## Video - HuC6270 VDC + HuC6260 VCE (two chips)

The **HuC6270 VDC** owns 64 KB of VRAM (word-addressed) and the display:
- A tiled background ("BAT" = Background Attribute Table in VRAM) - there is NO
  separate nametable region; the map lives in VRAM. Virtual screen size is set
  by VDC register R9 (MWR).
- 64 hardware **sprites** via the SATB (Sprite Attribute Table), 16/32 wide ×
  16/32/64 tall. The SATB is DMA'd from VRAM (source in R19).
- VDC register **R5 (CR)** is the master switch: bit 7 = BG enable, bit 6 = SPR
  enable. If both are clear you see only the backdrop color. `background({view:'renderState'})`
  reads this and tells you.

The **HuC6260 VCE** owns color: a 512-entry table (256 BG + 256 SPR sub-palette
slots), each a **9-bit GRB** value (`0bGGG_RRR_BBB`, 3 bits per channel). Slot 0
of every 16-color sub-palette is transparent/backdrop. `palette({source:'live'})` decodes it.

## Frame heartbeat

The VDC raises VBlank once per frame (~60 Hz NTSC). cc65 gives you `waitvsync()`
(libsrc/pce/waitvsync.s) to sync to it - update VRAM during VBlank to avoid
tearing. There is no NMI; the VDC IRQ (R5 bits 2-3 enable raster/vblank IRQ)
drives interrupt-based code.

## Build pipeline

`build({output:'rom', platform: "pce"})` → cc65 (C89) → ca65 → ld65 with `pce.cfg`
→ a HuCard `.pce` image. The fastest visible output is cc65's **conio** text
library (`#include <conio.h>`): `clrscr()` inits the VDC+VCE and uploads a font,
`cputs()`/`gotoxy()` draw text. The `hello_pce.c` starter snippet does exactly
this.

## The one trap that will bite you

cc65's `pce/crt0.s` clears `.bss` with a block instruction sized `__BSS_SIZE__-1`.
If your program has **no globals/statics**, `__BSS_SIZE__` is 0, the `-1`
underflows, and you get a **"Range error in pce/crt0.s"** at link AND a black
screen. Keep at least one (2+ byte) global. See TROUBLESHOOTING.md.

## Art + input

- `encodeArt({stage:'tiles', platform: "pce"})` - PNG → 4bpp HuC6270 tiles (the
  "planar-pairs" layout: 32 B/tile, 16 B plane 0+1 then 16 B plane 2+3). Returns
  a suggested 16-color palette too. DMA the bytes to your VRAM pattern base.
- `input({op:'layout', platform: "pce"})` - the 2-button pad + how the joyport
  scan works. **Driving input over MCP:** geargrafx maps `input({op:'set'})` straight
  through (verified live, no inversion): `{a}`→button I, `{b}`→button II,
  `{start}`→Run, `{select}`→Select; spatial east→I, west→II. So
  `input({op:'set', a: true})` presses button I as expected - unlike the
  genesis_plus_gx platforms, there's no surprise here.

## Debugging tools

- `cpu({op:'read'})` - HuC6280 PC/A/X/Y/S/P + flags + timer/IRQ state.
- `background({view:'renderState'})` - VDC R5 screen-enable, BG scroll, SATB source.
- `palette({source:'live'})` - VCE 512-entry 9-bit GRB (area:'bg'|'sprite').
- `sprites({op:'inspect'})` - SATB 64 sprites (x/y/tile/palette/size/flip).
- `symbols({op:'map'})` - where cc65 placed your variables (after build({output:'romWithDebug'})).
- `audioDebug({op:'inspect', chip: "pce"})` - the HuC6280 PSG: 6 wavetable channels
  (per-channel freq/volume/wave; channels 4-5 can also do noise) + main amplitude
  + LFO.
- `memory({op:'read'})` regions: `pce_vdc_vram`, `pce_vdc_satb`, `pce_vdc_regs`,
  `pce_vce_palette`, `pce_cpu_regs`, `pce_psg_regs`.
- `disasm({target:'rom'|'references'|'project'})` - da65's native `huc6280`
  CPU mode. HuCards >32 KB are handled per 8 KB page (page 0 at `$E000`,
  where MPR7 maps it at reset - the vectors live there; pages 1+ at `$8000`,
  an assumed window since the game's MPR writes decide at runtime).
  `references` tags refs with `romBank`; `disasm({target:'project'})` emits
  per-page regions + segment wrappers + a generated `.cfg`, and - because the
  PCE asm toolchain IS cc65/ca65 - a **one-call byte-identical `build()`
  rebuild** via `rebuild.json` (flat and banked; a 512-byte copier header is
  split out and re-emitted as a HEADER segment).

## Reverse-engineering & decompilation

The Rizin/Ghidra analysis engine works here like everywhere: `disasm({target:'functions'})` to carve the program, `disasm({target:'cfg'|'xrefs'})` to trace it, `symbols({op:'analyze'})` for a one-shot structural map.

**Decompiler quality on HuC6280: MEDIUM.** The Ghidra HuC6280 SLEIGH covers all custom opcodes + MPR banking; pseudocode is usable. `disasm({target:'decompile', address})` returns C-like pseudocode (the `qualityNote` field restates this). Read it to UNDERSTAND a routine; use `disasm({target:'project'})` to actually edit + rebuild. The full loop is in the ROM-hacking playbook, section 5f (`platform({op:'doc', platform:'romhacking', name:'playbook'})`).
