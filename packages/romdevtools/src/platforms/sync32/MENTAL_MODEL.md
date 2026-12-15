# sync32 - mental model

sync32 is an open RP2350-based console: a 32-bit machine with a **flat
framebuffer and a function-pointer API** (cart extension `.s32`). If you
have written for the 8- and 16-bit platforms in this tree, unlearn the reflexes:
there are no hardware registers to poke, no VRAM to bank, no tilemap, no
scanline timing to hit. A game is an ARM binary that receives a struct of
function pointers and draws into a byte array.

## The shape of a game

```c
#include "sync32.h"

void game_main(const sync32_api_t *api) {   // the ONE symbol a cart exports
  for (;;) {
    s32_pad_t pad;
    api->pad(0, &pad);
    if (pad.buttons & S32_PAD_A) { /* ... */ }

    api->clear(0x0000);
    api->rect(10, 10, 32, 32, 0xF800);
    api->present();                          // blocks until the frame is shown
  }
}
```

`game_main` never returns in a normal game. `api->exit()` returns to the
launcher.

## Hardware

| | |
|---|---|
| CPU | ARM Cortex-M33 (ARMv8-M main), **thumb**, hard float (fpv5-sp-d16, single precision) |
| Video | 320x240 (`S32_VIDEO_240`, 4:3), 320x180 (`S32_VIDEO_180`, 16:9 letterbox), or 128x128 (`S32_VIDEO_128`, shown at an exact 3x) |
| Colour | RGB565, 16-bit |
| Sprites | `S32_MAX_SPRITES` = 128 per frame, from loaded sheets |
| Audio | 48kHz stereo s16, a ring of `S32_AUDIO_RING` (1024) frames |
| Save | 8 slots, `S32_SAVE_MAX` (64KB) each |
| Load modes | `ram` (image at 0x20030000) or `xip` (execute in place, 0x10100000) |

## The API struct

`api->api_version` says what is present. Everything through `save_write` is
**v1**; the `disk_*` functions are **v2**. A cart declares the minimum it needs
in its header (`build({api: 2})`) and the console refuses to run it on older
firmware - so check the version rather than calling a v2 pointer on a v1
console.

**Video - and the one idiom that surprises everyone.** `clear(rgb565)` and
`rect(..., rgb565)` take a COLOUR, but the canvas is 8-bit **indexed**. The
console therefore maps your colour to the **nearest entry in the 256-slot
palette** and stores that index. A colour you never put in the palette does not
render as itself; it snaps to whatever is closest - which is how a "grey road"
comes out blue when the palette holds only sprite colours.

So: **every colour a game draws with must also be in the palette.** Put your
backgrounds, HUD colours and grid lines in there alongside the sprite colours.

`sprite()` blits from a loaded sheet, and `present()` shows the frame and paces
the game. For direct pixel work, `canvas()` returns the framebuffer bytes
and `canvas_mark(y0, y1)` tells the console which rows changed - mark only what
you touched, since the console uploads marked rows.

**Video modes.** `build({platform:'sync32', video})` writes the header byte
that picks the canvas geometry, and the whole API follows it:

| `video` | Header | Canvas | Stride | On the console | In romdev |
|---|---|---|---|---|---|
| `'240'` (default) | 0 | 320x240 | 320 | 640x480 at 2x | 320x240 frames |
| `'180'` | 1 | 320x180 | 320 | 2x, black bars top and bottom | 320x240, bars drawn |
| `'128'` | 2 | 128x128 | **128** | exact 3x: 384x384 centred in 640x480, black border | **128x128** frames |

Mode `'128'` is for PICO-8-style carts. `canvas()` is then 128x128 with 128
bytes per row (index it `fb[y * S32_W128 + x]`, not `y * 320`), `clear()`
fills 16384 bytes, and `rect()`/`sprite()` clip at 128 in both axes. Pixels
are still indices into the same 256-entry palette. romdev's core emits the
frame at its NATIVE 128x128 (the 3x is the console's display, not the game's
picture), so `frame({op:'screenshot'})` returns 128x128 and a mode-2 frame
can be compared pixel for pixel against a 128x128 reference;
`memory({op:'read', region:'sync32_canvas'})` is 16384 bytes. A header byte
the console does not know runs as mode 0.

**Sprites.** `sheet_load(pixels8, w, h)` uploads an 8-bit indexed sheet and
returns a handle; `palette_set()` supplies the 256-entry RGB565 palette.
`sprite(sheet, sx, sy, w, h, x, y, flags)` blits a rect from it, with
`S32_SPRITE_FLIP_X` / `S32_SPRITE_FLIP_Y`. **Index 0 is the global transparent
key**: a sheet pixel of 0 is skipped by `sprite()`, so never quantize art into
slot 0 - reserve it, start your colours at 1 (`encodeArt({stage:'tiles',
platform:'sync32'})` does this by default). Note the asymmetry with `rect()`:
passing colour 0x0000 to `rect()` draws black (it snaps to the nearest palette
entry), while index 0 in a sheet draws nothing.

**The header is the API.** There is no register map to memorise - `sync32.h`
IS the platform: the `sync32_api_t` struct, the `S32_PAD_*` bits and the
`S32_*` limits. Read it through `platform({op:'doc', platform:'sync32',
name:'abi'})`; it is the exact header `build()` compiles against.

**Input.** `pad(player, &out)` fills `buttons` (the `S32_PAD_*` bits) plus
analog `lx/ly/rx/ry` and `connected`. Analog axes are reported when hardware has
them and are **never required** - a game that only works with sticks will not
run on every console.

**Audio - the one real trap.** The ring holds ~1024 frames, but one video frame
of audio at 48kHz is 800 frames, so the ring is *smaller than two frames' worth*.
`audio_push()` accepts at most `audio_space()` frames and **silently drops the
rest**. Pushing a whole frame in one call therefore loses samples and leaves the
stream under 48kHz - and against the HDMI clock the console declares, a sink
resolves that mismatch by muting. Push small amounts spread across the frame,
topping up as the console drains.

**Storage.** `save_read`/`save_write` take a slot index. The v2 `disk_*`
functions stream files from the game's own directory, sandboxed to it:
`disk_list` enumerates by index until `S32_DISK_ENOENT`, then
`disk_open`/`disk_size`/`disk_seek`/`disk_read`/`disk_close`.

## Building through romdev

```js
build({ platform: 'sync32', language: 'c',
        sources: { 'main.c': src },
        title: 'My Game', id: 'mygame01', mode: 'ram', video: '240', api: 1 })
```

Compilation is the WASM `arm-none-eabi` toolchain targeting Cortex-M33; the SDK
crt0, linker scripts and `sync32.h` ship in `romdev-platform-sync32`, so nothing
external is needed. The result is a launchable `.s32`.

`mode` is `'ram'` (default) or `'xip'` (see "Memory modes" below). The whole
pipeline is WASM (cc1/as/ld/objcopy plus a JS packer): no native gcc, no Python.

A game with **resources** passes `data` (or `dataPaths`) and gets the archive
form instead - `main.s32e` + `info.txt` + your files in one tar, because a game
that reads through the disk API needs its namespace to travel with it. Set
`api: 2` when you use `disk_*`. **To RUN such a game in romdev, build it with
`form:'folder'`**: the core loads a bare executable plus a sibling `<name>/`
data directory and does not unpack the `archive` tar you would ship.

**Start from an example.** All five genre games ship
(`sync32/shmup|platformer|puzzle|sports|racing`). Fork one, then build the
project in one call:

```js
examples({ op:'fork', example:'sync32/shmup', name:'mygame', path:'/abs/path/to/projects/mygame' })
build({ platform:'sync32', output:'project', path:'/abs/path/to/projects/mygame' })
```

## Inspecting a running cart

- **`memory({op:'read', region:'system_ram'})`** is the live 520 KB SRAM at
  `0x20000000` (globals, stack, and in `ram` mode the code), so
  `memory({op:'snapshot'|'diff'|'search'})` and watchpoints all work on it.
  `sync32_canvas` is the framebuffer, `sync32_palette` the palette.
- **`cpu({op:'read'})`** decodes r0-r15 + APSR + the FPv5-SP registers. There
  is **no `execPc`**: the core is an interpreter, so r15 is already the next
  instruction.
- **`palette({source:'live'})`** reads the 256-entry RGB565 table.
- **Sprite sheets** are memory regions: the first is `sync32_sheet0`, and sheet
  n is region id `0x1B0+n`.
- **Not available:** `sprites({op:'inspect'})`, `background` and `decompile`.
  There is no OAM or tilemap to decode, and no commercial ROMs to
  reverse-engineer.

### Driving input over MCP

The core maps `input({op:'set'})` button names **straight through** to the
`S32_PAD_*` bits: `{a}`→`S32_PAD_A`, `{b}`→`S32_PAD_B`, `{x}`/`{y}`, `{l}`/`{r}`,
`{start}`/`{select}` and the d-pad. Spatial names resolve as east→A, south→B,
north→X, west→Y. Ports 0-3 are the four pads. `input({op:'layout',
platform:'sync32'})` has the exact map.

## Freestanding, and what that means

A cart links **no libc**. There is no `printf`, no `malloc`, no `string.h`.
Write your own helpers, or use what the API gives you. The compiler may still
emit calls into **libgcc** for things the CPU cannot do in one instruction -
64-bit division, double-precision float - and those are linked from the bundled
ARMv8-M libgcc.

Two consequences worth internalising:

- **Prefer `float` to `double`.** The FPU is single-precision only. A `double`
  compiles to soft-float calls that are an order of magnitude slower. Builds use
  `-fsingle-precision-constant` so `1.5` is a float, but a declared `double`
  is still a double.
- **Avoid 64-bit integer division** in a hot loop for the same reason: it is a
  library call, not an instruction.

## Memory modes - and the image budget

`ram` copies the image to RAM at 0x20030000 and runs it there - faster, and the
default. `xip` executes in place from flash at 0x10100000, which leaves more RAM
for the game at the cost of slower fetches. The mode selects a different linker
script, so it is a build-time decision, and the header records it.

The number every asset decision turns on is **how many bytes an image may
occupy**, and it is the same number `platform({op:'capabilities',
platform:'sync32'})` reports as `imageBudget`:

| mode | what counts | budget |
|---|---|---|
| `ram` | text + rodata + data + bss, all in one region | **311 296 bytes** (0x50000 − 16 KB stack) at 0x20030000 |
| `xip` | code + rodata run from the flash slot | **12 MB** at 0x10100000 |
| `xip` | data + bss in RAM | **311 296 bytes** at 0x20030000 |

The top 16 KB of the RAM region is the stack (`S32_STACK`; raise it for a
deeply recursive port with `linkOptions: ['--defsym=S32_STACK=0x8000']`, at the
cost of your own RAM). A 189 KB `ram` cart therefore has ~120 KB left for
everything else; a game whose assets alone pass 300 KB wants `xip`, or wants its
backgrounds deduped to 8×8 chr + map and its SFX at 24 kHz - decide that before
converting, not at link time.
