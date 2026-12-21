# Cartridge hardware for precomputed scenes

Surveyed December 17, 2026. The useful tricks fall into three groups. A mapper selects a small window into a large ROM. Extra video wiring such as MMC5 extended attributes changes what the video chip can fetch during display. A coprocessor can do work while the console CPU handles input and gameplay. Only the second mechanism directly increases the number of background patterns visible at once.

## Fox Hollow

Use `examples({op:"list",platform:"gb",query:"3D adventure"})` to find the native game. Each of the 18 Ridge platforms has a `3d` starter. The Mac starter uses color and MSX targets the first generation. Fork to a fresh directory and call `build` with the returned `testGameplay` to check a camera turn. Edit the native code to change the encounters and keep the generated landscape banks with the project. See the [asset guide](../src/platforms/_guides/ASSETS.md#fox-hollow-a-rotating-3d-adventure).

## Water racing

`encodeArt({stage:"scene3d",sceneMode:"sprint",platform:"snes",intent:"homebrew",outputDir:"/absolute/new-race"})` builds a playable Reef Rush project. Each Ridge target has a corresponding race. Use `game.loadMedia` and `game.build` from the result. See the [asset guide](../src/platforms/_guides/ASSETS.md#reef-rush-water-racing) for variants, course edits and bank layouts.

## Ridge and turntable cartridges

The [Ridge projects](https://github.com/monteslu/retro-3d-ridge) use a shared terrain model with platform-specific display code. NES uses MMC5 extended attributes. SNES uses Super FX for sprite position interpolation. Atari 7800 uses SOUPER display lists in RAM, and Atari 2600 uses a 128 KiB 3F cartridge with a scanline kernel. Genesis and PC Engine use their stock video hardware. See the [per-system timing table](../src/platforms/_guides/ASSETS.md#ridge-a-playable-rotating-landscape) for all 20 builds across 18 platform IDs.

The SNES uses six background palettes for mixed riverbank tiles and one each for land and water. The SPC700 clocks the score independently of tilemap DMA. Genesis uses four palettes and six YM2612 voices. [Compare the recordings](https://github.com/monteslu/retro-3d-ridge/releases).

[Sky Estuary](../src/platforms/_guides/ASSETS.md#forward-flight) uses the same idea for a forward flight path. Generate an editable project with `encodeArt({stage:"scene3d",sceneMode:"flight",platform:"nes",intent:"homebrew",outputDir:"/absolute/new-flight"})`. NES uses MMC5 tile selections for 504 views. On `atari2600`, a 128 KiB 3F cartridge reuses 168 views three times per zone. The console handles steering, shots, collisions and fuel as you play.

With the on-demand systems installed, run `ROMDEV_RIDGE_ALL=1 node --test --test-concurrency=1 test/example-catalog.test.js test/fox-*.test.js test/ridge.test.js test/ridge-expanded.test.js test/flight.test.js test/turntable.test.js` from packages/romdevtools to rebuild the cartridges, check the demos and play through all seven Ridge pickups on each system. The table below describes individual hardware probes and the separate walk-mode projects.

## Tests on the romdev cores

From packages/romdevtools run `node scripts/cartridge-probes.mjs` and `node --test test/scene-compiler.test.js`. The script generates original cartridges, runs one at a time through loadMedia and input, reads system RAM, and cleans up. Each success requires the marker 5A C3. The scene tests build interactive NES, SNES, GBC, 7800 and C64 cartridges, check rebuilds, rotate the camera and collect all three lights. The tests cover the particular operations below. Timing accuracy, physical boards, other mapper revisions and complete instruction sets remain unverified.

| System and default core | Result | Implications for scenes |
|---|---|---|
| NES / FCEUmm | Played the [MMC5](https://github.com/libretro/libretro-fceumm/blob/master/src/boards/mmc5.c) scene with 32 PRG views and per-tile CHR banks and palettes. Inspected screenshots. | Playable export available. The PPU can address a 256 KiB pattern pool. One blank frame during a turn allows the CPU to rewrite the maps. |
| GB and GBC / Gambatte | Both passed [MBC5](https://github.com/libretro/gambatte-libretro/blob/master/libgambatte/src/mem/cartridge.cpp) banks 255 and 511 in an 8 MiB image. MBC7 explicitly rejected in source. | GBC scene export available. Store full views in ROM, stream a local tileset per turn. GBC adds a second VRAM bank and attributes. A 20 by 18 view has 360 cells. DMG needs careful tile sharing or a smaller window. |
| C64 / VICE x64 | Passed [EasyFlash](https://github.com/libretro/vice-libretro/blob/master/vice/src/c64/cart/easyflash.c) CRT startup and bank selection via $DE00. | EasyFlash scene export available. A multicolor bitmap plus screen and color data is about 10 KB per view. Copy into VIC-visible memory and budget the turn separately. |
| MSX / blueMSX | Passed [ASCII8](https://github.com/libretro/blueMSX-libretro/blob/master/Src/Memory/romMapperASCII8.c) banks 30 and 31 via $6800. | Screen 2 can use separate pattern and color data in each third. Budget VDP port writes. Detection of a different image can select another mapper. |
| Master System and Game Gear / Genesis Plus GX | Both passed [Sega mapper](https://github.com/libretro/Genesis-Plus-GX/blob/master/core/cart_hw/sms_cart.c) banks 30 and 31 via $FFFF. | 16 KiB pages fit a compact view. VRAM still holds the active tiles and map. Crop or reproject for GG. |
| Genesis / Genesis Plus GX | Passed [SSF2](https://github.com/libretro/Genesis-Plus-GX/blob/master/core/cart_hw/md_cart.c) banks 12 and 15 in 8 MiB. Also ran [SVP](https://github.com/libretro/Genesis-Plus-GX/blob/master/core/cart_hw/svp/ssp16.c) code that loaded XST and returned the word to the 68000. | SSF2 and VDP DMA are the practical first choice. SVP is a separate program and specialized board. The probe used SV at header offset $1C8. |
| SNES / Snes9x | [Super FX, SA-1 and Cx4](https://github.com/libretro/snes9x/blob/master/memmap.cpp) passed. GSU wrote R0, SA-1 multiplied through its math unit and returned via IRAM, Cx4 executed command $25. | The Super FX scene export runs a GSU program for sprite positioning and frame selection. SA-1 remains an option for geometry and game logic. Cx4 arithmetic alone proves little about full graphics output. |
| SNES / Snes9x | **Conditional**. DSP-1 cartridge refused by this build without dsp1b.data.rom or dsp1b.rom. | Keep the standard starter independent of separately supplied firmware. The probe retries automatically when data is available. Alternate bsnes core untested. |
| PC Engine / Geargrafx | Passed [SF2 mapper](https://github.com/drhelius/Geargrafx/blob/main/src/media.cpp) in a 2.5 MiB HuCard. Selected two pages with $1FF1 and $1FF3. | Practical banked scenes. Transfer patterns into VDC memory. |
| Atari 7800 / ProSystem | Passed [SuperGame](https://github.com/libretro/prosystem-libretro/blob/master/core/Cartridge.c) banks 3 and 5 with code in fixed bank 7. | The walk export uses the 144 KiB layout with eight banked views. MARIA reads five background spans plus at most four actors per zone. Newer BankSets hardware remains unverified. |
| Atari 2600 / Stella2014 | Passed [F8](https://github.com/libretro/stella2014-libretro/blob/master/stella/src/emucore/Cart.cxx) 4 KiB bank switching. | Ridge uses 28 views with 3F bank switching and a sprite kernel. F8 provides no framebuffer or tiles. DPC+ appears in this build, but [ARM execution is conditional](https://github.com/libretro/stella2014-libretro/blob/master/stella/src/emucore/CartDPCPlus.cxx). No CDFJ claim. |
| GBA / mGBA | Passed direct ARM read at $09000000, just beyond 16 MiB of ROM. | A normal cartridge has enough space for many full views. No special mapper needed. [Matrix](https://github.com/libretro/mgba/blob/master/src/gba/memory.c) support beyond the usual window was not exercised. |

## Other romdev targets checked in source

| System | Evidence and limit |
|---|---|
| Lynx / Handy | [Paged cart access](https://github.com/libretro/libretro-handy/blob/master/lynx/cart.cpp) is implemented. Load views in sequential blocks. Suzy scaling belongs to the console. |
| GameTank | The [core](https://github.com/monteslu/gametank-libretro/blob/main/src/libretro.cpp) implements VIA-driven flash bank selection. Verify large-image delivery before designing around it. |
| N64 / parallel-n64 | [PI DMA](https://github.com/libretro/parallel-n64/blob/master/mupen64plus-core/src/device/rcp/pi/pi_controller.c) streams cartridge data. The RSP and RDP are built in. |
| DS / melonDS plugin | [Slot-1 ROM transfers](https://github.com/libretro/melonds/blob/4081e8358e66f1ea11879560be6b813dfeaab75a/src/NDSCart.cpp) are implemented. Slot-2 RAM expansions unverified. |
| Saturn / Yabause plugin | [Upstream options](https://github.com/libretro/yabause/blob/master/yabause/src/libretro/libretro.c) select 1 or 4 MiB RAM expansion. Plugin selection and behavior untested. The disc remains the normal content source. |

PS1, PS2, PSP, Dreamcast and DOS have different primary media. Virtual carts such as PICO-8 do not model a physical cartridge bus. None needs an MMC5 equivalent for storing alternate views.

## Beyond the current romdev targets

These are source checks in other emulators. No romdev integration or live test is implied. The survey prioritizes cartridges that affect scene storage, graphics or computation. It excludes the long tail of peripheral, save-only, protection-only and one-off boards.

| Hardware | Emulator evidence |
|---|---|
| Atari 8-bit computers, XEGS and 5200 | [Atari800](https://github.com/atari800/atari800/blob/master/src/cartridge.c) switches XEGS banks and supports 5200 40 KB layouts. |
| ColecoVision | [MAME MegaCart](https://github.com/mamedev/mame/blob/master/src/devices/bus/coleco/cartridge/megacart.cpp) handles switched ROM. |
| SG-1000 | [Genesis Plus GX](https://github.com/libretro/Genesis-Plus-GX/blob/master/core/cart_hw/sms_cart.c) has extra RAM mappings for specific software. |
| Vectrex | [MAME](https://github.com/mamedev/mame/blob/master/src/devices/bus/vectrex/rom.cpp) supports a 64 KB banked cartridge. Store vector lists instead of tiles. |
| Odyssey² / Videopac | [MAME](https://github.com/mamedev/mame/blob/master/src/devices/bus/odyssey2/rom.cpp) implements banked ROM up to 8 KB for standard cartridges. |
| Bally Astrocade | [MAME](https://github.com/mamedev/mame/blob/master/src/devices/bus/astrocde/rom.cpp) has banked cartridge devices including 256 KB. |
| Intellivision | [MAME ECS](https://github.com/mamedev/mame/blob/master/src/devices/bus/intv/ecs.cpp) has partial paged ROM support. JLP acceleration remains unverified. |
| VIC-20 | [MAME Mega-Cart](https://github.com/mamedev/mame/blob/master/src/devices/bus/vic20/megacart.cpp) models banked memory. |
| TI-99/4A | [MAME](https://github.com/mamedev/mame/blob/master/src/devices/bus/ti99/gromport/cartridges.cpp) implements multiple paged PCB types. |
| WonderSwan / Color | [MAME](https://github.com/mamedev/mame/blob/master/src/devices/bus/wswan/rom.cpp) implements ROM bank registers. |
| Neo Geo | [MAME](https://github.com/mamedev/mame/blob/master/src/devices/bus/neogeo/rom.cpp) supports program banking beyond 1 MiB. Graphics use separate cartridge buses. |
| Neo Geo Pocket / Color | [MAME](https://github.com/mamedev/mame/blob/master/src/mame/snk/ngp.cpp) models flash cartridges. No graphics accelerator verified. |

For any new target, measure the worst view change on the actual core, including transferred bytes, blank frames, sprite dropout and input latency. ROM capacity alone cannot predict that result.
