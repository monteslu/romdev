# romdev

[romdev.org](https://romdev.org/) · [Join the romdev Discord](https://discord.gg/y7fBeNWBrX)

romdev is a tool server that lets a coding agent (or you) build, run, debug, reverse-engineer and recompile retro console games. It supports 29 game platforms including PICO-8, plus the wasmcart and jsgame runtimes. Every compiler, emulator core and analysis engine ships as WebAssembly through npm, so there is nothing else to install.

```
npx romdevtools
```

That starts the server on `http://127.0.0.1:7331`. It works the same on Linux, Windows and macOS (Node 24 or newer). Builds produce standard files such as `.nes`, `.gb`, `.bin`, `.sfc` and `.gba`. Hardware compatibility depends on the target and renderer. See the [release notes](packages/romdevtools/CHANGELOG.md) for Fox Hollow and recompile scenarios and the guide to [Game Genie discovery by replay](packages/romdevtools/src/platforms/_guides/ROMHACKING_PLAYBOOK.md#discover-game-genie-redirects).

Or just tell your coding agent you want to use https://romdev.org. The site has the setup steps for agents at [romdev.org/llms.txt](https://romdev.org/llms.txt).

## Make a 3D game on cartridge hardware

**Fox Hollow** brings a 3D adventure to 18 systems. Turn the camera to find treasure, jump on guardians and clear three rounds. Try the NES version with a coding agent.

```js
const game = await examples({op:"fork", example:"nes/3d", name:"Fox Hollow", path:"/absolute/new-game"})
await build(game.testGameplay)
```

Inspired by [Benj Edwards’ BX3D](https://www.bxfoundry.com/bx3d/), romdev bakes camera views into graphics the target can draw. The game handles your input, opponents and collisions as you play. Ask your agent to generate [Ridge](https://github.com/monteslu/retro-3d-ridge) or try a flight through a river canyon.

```js
const game = await encodeArt({
  stage: "scene3d", sceneMode: "flight", platform: "nes",
  intent: "homebrew", outputDir: "/absolute/new-flight"
})
await loadMedia(game.loadMedia)
await frame({op:"stepAndShot", frames:90, inline:true})
```

Use a new folder. Choose `atari2600` for the 3F cartridge, or switch to `sceneMode:"ridge"` for a rotating landscape. See [targets, controls and terrain options](packages/romdevtools/src/platforms/_guides/ASSETS.md#ridge-a-playable-rotating-landscape). The generators produce editable projects and playable binaries.

Choose `sceneMode:"sprint"` to export [Reef Rush](https://github.com/monteslu/retro-3d-jetski) on any of the 20 Ridge targets. Race five riders on GBA, Amiga or Mac, or weave through a solo gate course on the other systems. Both modes accept `ridgeVariant:"msx2"` on MSX and `ridgeVariant:"maccolor"` on Mac. Omit `path` and `views`. NES `walk`, `ridge` and `sprint` return an offline HTML inspector at `game.inspector`. For NES `walk`, set `tileBudget` to limit shared background patterns.

For browser and worker integrations, see [loading a core from bytes](packages/romdev-core-host/README.md#browser--bytes-only-use). For recompiles, [run scripted scenarios](packages/romdevtools/docs/decomp-throughput.md#scenario-verification) to find the first frame where state, graphics or audio diverge.

## What it does

romdev exposes 38 tools over MCP and plain HTTP. Each tool is a verb with an operation axis, such as `memory({op:'search'})` or `disasm({target:'cfg'})`.

- **Building.** Per-platform toolchains (cc65, SDCC, RGBDS, asar, gcc and binutils for m68k/ARM/MIPS/SH, SGDK, PVSnesLib, libtonc and more) compiled to WebAssembly. Fork a working example game with `examples({op:'fork'})`, then `build({output:'run'})` builds, loads, runs and screenshots it in one call. Output ROMs get the checksums and headers real hardware needs.
- **Assets.** `encodeArt` turns PNGs into tiles, tilemaps and palettes; `importArt` reads Aseprite/LibreSprite, Tiled, GIF and TexturePacker files; `sprites({op:'capture'})` lifts a multi-sprite character from a running game; `encodeAudio` produces SNES BRR, Genesis XGM2, GBA maxmod soundbanks, NES FamiTone2 data and note tables for the other sound chips.
- **Running and inspecting.** libretro emulator cores as WebAssembly: step frames, take screenshots, drive input, read and write memory, inspect sprites, palettes, tilemaps, CPU and sound-chip state, save and restore states. `frame({op:'verify'})` reports whether a game is rendering without needing to look at the picture.
- **Reverse engineering.** Value search, write/read/execution breakpoints, single-stepping, coverage traces, byte-exact rebuildable disassembly (`disasm({target:'project'})` and `build({output:'reassemble'})`), a bundled cheat database as a labeled RAM map, ROM patching with re-injection of compressed assets, custom-font text tools, and a [romhacking playbook](packages/romdevtools/src/platforms/_guides/ROMHACKING_PLAYBOOK.md).
- **[Build modified game discs](packages/romdevtools/src/platforms/_guides/MOD.md).** Turn tested edits into a standalone PS1, PS2 or PSP ISO. Select features, check conflicts, redirect calls, remap controls and update prompts. Compare movement and visible frame cadence in matched replays. Start with `npx romdevtools mod --help`.
- **[16:9 camera patches](packages/romdevtools/src/platforms/_guides/WIDESCREEN.md).** Find projection constants, widen the horizontal view and compare the top, bottom, HUD and new side scenery at matching frames. Try `npx romdevtools widescreen demo ps1 camera --motion --replay` and open `camera/compare.html`. Includes N64 HUD hooks, guarded Dreamcast RAM trials, native PSP framing checks, PS2 PNACH export and an optional trusted Linux CLI for PS2 gameplay with a locally supplied LRPS2 core and BIOS.
- **[ROM hacking lab and mashups](packages/romdevtools/src/platforms/_guides/LAB.md).** Sweep ROM edits, test RAM redirects and export a replay-checked IPS with before and after videos. Link health, bonuses and controller handoffs across games. Try `npx romdevtools mashup demo relay` then `npx romdevtools mashup play relay/plan.json` for a playable NES and Game Boy relay.
- **[Investigate a game mechanic](packages/romdevtools/src/platforms/_guides/INVESTIGATE.md).** Compare two inputs from one checkpoint, trace RAM writes and check predictions against a rebuilt cartridge. Keep evidence across agent sessions with `disasm({target:"investigate"})`. Compare individual C routines on GBA, Genesis, Dreamcast and Saturn, or resume N64 and PlayStation matching with `decomp({op:"batch",campaign:"pass1",…})`.
- **Analysis and decompilation.** Rizin and Ghidra compiled to WebAssembly: function detection, control-flow graphs, cross-references, reachable-block sets and C pseudocode on 18 platforms, including the MIPS and SH-4 3D consoles. `breakpoint({on:'jumptable'})` resolves computed-jump dispatchers by running the game.
- **Static recompilation.** `disasm({target:'recompile', emit:'wasmcart'})` recompiles a whole NES, SNES (including its coprocessor carts), Game Boy, Game Boy Color, GBA, Master System, Game Gear or Genesis ROM into a wasmcart. `frame({op:'verifyRecompile'})` checks the result against the reference emulator core frame by frame (pixels, memory, audio, must-fail controls); `findDiverge`, `fuzzRecompile` and `traceInstructions` locate differences down to the instruction. A Genesis ROM can also be built as a native cart for the sync32 console.
- **Matching decompilation.** `decomp({op})` drives a splat-based N64 or PlayStation decomp project: generate candidate C with m2c, compile it with the project's original compiler, compare per instruction, search with the permuter, and integrate with a full-ROM byte check. Everything runs as JavaScript and WebAssembly in process; no Python, make or host compiler. IDO, SGI's compiler, is proprietary and not distributed; build it once with `packages/romdevtools/scripts/build-ido.sh` from this repository or point `ROMDEV_IDO_DIR` at your own build. KMC gcc 2.7.2, EGCS 1.1.2, PS1 gcc 2.6.3 and mips-linux-gnu gcc 14 ship as WebAssembly.
- **Native runtimes.** wasmcart (`.wasc`, WebAssembly games written in any language, with GL and WebGPU rendering) and jsgame (JavaScript canvas and WebGL games) run through the same load, step, screenshot and input loop, with cart introspection through `wasm({op})`.
- **Measuring.** `frame({op:'timing'})` reports per-frame wall, CPU and GPU time over a span of frames in one call (WebGPU timestamp queries, GL timer queries, the cart's own pass timers, A/B variants, and the contention and the GPU that did the work). `frame({op:'flash'})` checks a range of frames for photosensitive flashing with a strobe control that must fail; `frame({op:'record'})` captures the range to one file.
- **Active Bezels.** `.ab` companion packages that read a game's memory every frame and draw a composite scene (maps, HUDs). romdev returns the composite and the raw core frame for the same frame so a bezel can be checked against the game.
- **A human in the loop.** `playtest()` opens an SDL window with gamepad support on the running game while the agent keeps working; `host({op:'play'})` shows a session on the `/livestream` page.

```
your agent <--MCP / HTTP--> romdev server <-> WASM libretro core <-> your game
                                 |
                                 +-> WASM toolchains, Rizin/Ghidra, recompiler
```

The tools work just as well called by hand or from scripts.

## Supported systems

The table covers the base systems, Dreamcast and two runtimes. See [on-demand platform plugins](#on-demand-platform-plugins) for DOS, PSP, PS2, Nintendo DS, Sega Saturn, Amiga 500, Macintosh II, Atari 5200 and Atari 8-bit computers.

**Build** is writing a new game; **Hack** is modifying an existing one. Ratings describe how much friction to expect with romdev's current examples and libraries, not the hardware in the abstract. A dash means there is no romhack tooling beyond code analysis for that system yet.

| System | Year | Languages (toolkit) | Build | Hack | Notes |
|---|---|---|---|---|---|
| Atari 2600 | 1977 | 6502 asm (dasm) | Hardest | Hard | No framebuffer, 128 bytes of RAM, every scanline cycle-counted. |
| Commodore 64 | 1982 | C / 6502 asm (cc65) | Easy | - | Forgiving hardware and decades of documentation. Boots on the MEGA65 Open ROMs. |
| MSX / MSX2 | 1983 | C / Z80 asm (SDCC) | Easy | - | Z80 with the TMS9918/V9938 VDP family. Runs on the open C-BIOS. |
| NES / Famicom | 1983 | C / 6502 asm (cc65) | Hard | Medium | The PPU is unforgiving (OAM/NMI timing, CHR-RAM). Many games store data plainly; the disassembler is mapper-aware. |
| Master System | 1985 | C / Z80 asm (SDCC) | Easy | Medium | Simple Z80 and VDP; near twin of the Game Gear. |
| Atari 7800 | 1986 | C / 6502 asm (cc65) | Hard | Hard | MARIA display-list graphics with sparse documentation. |
| PC Engine / TurboGrafx-16 | 1987 | C / HuC6280 asm (cc65) | Medium | - | romdev ships a direct-register helper library; HuCards need no BIOS. |
| Genesis / Mega Drive | 1988 | C (SGDK) / 68000 asm (Motorola syntax, GNU as) | Medium | Easy | Flat 68000 addressing and no bank switching make it the easiest to hack. |
| Game Boy | 1989 | C / SM83 asm (SDCC, RGBDS) | Easy | Easy | The recommended starting point. |
| Atari Lynx | 1989 | C / 6502 asm (cc65) | Medium | - | Suzy/Mikey sprite engine with few references. |
| Game Gear | 1990 | C / Z80 asm (SDCC) | Easy | Medium | Master System VDP with a smaller window and 12-bit colour. |
| Super Nintendo | 1990 | C (PVSnesLib) / 65816 asm (asar) | Medium | Medium | PVSnesLib has "renders nothing" traps; the mental model lists them. |
| Game Boy Color | 1998 | C / SM83 asm (SDCC, RGBDS) | Easy | Easy | The Game Boy toolchain plus CGB colour. |
| Game Boy Advance | 2001 | C (libtonc, libgba) | Medium | - | 32-bit ARM with a large hardware surface. |
| GameTank | 2024 | C / 6502 asm (cc65) | Medium | - | An open-hardware W65C02S console: a 128x128 framebuffer drawn by a blitter, and a second 65C02 for audio. |
| sync32 | 2026 | C (arm-none-eabi, Cortex-M33) | Easy | - | An open RP2350-based console: a flat framebuffer and a function-pointer ABI, no PPU, tilemap or banking. |
| Nintendo 64 | 1996 | C (mips-elf-gcc, libdragon) | Hard | - | Rendered on the GPU through parallel-n64's glide64. |
| PlayStation | 1994 | C (mips-elf-gcc, PSn00bSDK) | Hard | - | Rendered on the GPU through Beetle PSX HW; boots OpenBIOS, no Sony firmware. |
| Dreamcast | 1998 | C (sh-elf-gcc) | Hard | - | Rendered on the GPU through Flycast with its reios HLE BIOS; bare-metal C. |
| PICO-8 | 2015 | Lua (FAKE-08) | Easiest | Easy | Carts are Lua source, so building is packaging and hacking is editing. |
| wasmcart | 2026 | Any language that targets WebAssembly | Easy | - | You bring the compiler; romdev runs, inspects and packs the cart. Carts need wasmcart ABI v4. |
| jsgame | 2024 | JavaScript (canvas, WebGL2) | Easy | - | JavaScript games run like carts, with V8 introspection. |

The Rizin/Ghidra analysis engine covers 18 of the base systems, whatever the Hack rating; the rating is about editing data, not analysing code. Decompiler output is most readable on ARM (GBA) and 68000 (Genesis), good on Z80 and the MIPS/SH-4 consoles, and rough on the 6502 family. Byte-exact rebuildable disassembly covers the 15 classic 2D systems.

To ship something quickly, start with Game Boy, Game Boy Color, Master System, Game Gear, C64 or PICO-8. To modify an existing game, Genesis and Game Boy are the gentlest.

### On-demand platform plugins

romdev includes 19 platforms in the base installation. Dreamcast starters, guides and debugging tools are always visible. Its first build fetches SuperH GCC. Running a game or calling `platform({op:"resolve",platform:"dreamcast"})` caches both the compiler and Flycast for offline use.

DOS (`dos`), PSP (`psp`), PlayStation 2 (`ps2`), Nintendo DS (`nds`), Sega Saturn (`saturn`), Amiga 500 (`amiga`), Macintosh II (`mac`), Atari 5200 (`atari5200`) and Atari 8-bit computers (`atari800`) are on-demand plugins. They appear in discovery immediately. The first fork, build, guide read or media load downloads and verifies the pinned package. Use `platform({op:"resolve",platform:"dos"})` to prefetch for offline work. No separate compiler, emulator or debugger installation is needed.

Start with `platform({op:"list",platform:"dos",slim:true})`. For a new game, list examples for that system and fork the closest match. The fork result includes arguments for `build` to play and `exportRom` to write a file. Use romdev's `input` for controls and `frame` for screenshots and video. Keep one session from build through inspection.

```js
const game = await examples({op:"fork", example:"dos/platformer", name:"Beacon", path:"/absolute/Beacon"})
await build(game.build)
await build(game.exportRom)
```

For example IDs and offline cache settings see the [plugin guide](packages/romdevtools/src/plugins/README.md). These experimental targets support a narrower range of homebrew and debugging operations than the classic consoles. Check `platform({op:"capabilities",platform})` for the selected target.

| On-demand system | Starter | Current scope |
| --- | --- | --- |
| [DOS](plugins/dos/README.md) | Skywire, Star Ferry, Comet Run, Aurora, Night Orchard, Causeway 84, Lantern Logic, Solar Rally | C and NASM, includes and binary assets, VGA, PC speaker, AdLib, Sound Blaster, held keys and 16-bit disassembly |
| [PSP](packages/romdevtools/scripts/psp/README.md) | Sunset Rush, Azure Ridge, Ember Ascent, Abyss Patrol, Coral Cup, Orbit Lock | Freestanding MIPS II C, fixed-address ELF, GLES presentation, input and PCM |
| [PS2](plugins/ps2/README.md) | Orbit Run, Prism Relay, Ember Peak, Comet Patrol, Amber Sprint, Frost Rally, Ion Garden | Freestanding C ELF, software 3D on the EE, fixed GS framebuffer and PADMAN input |
| [Atari 8-bit computers](plugins/atari800/README.md) | Sunspire, Mist Wing, Firefly Code, Moon Volley, Dusk Sprint | ca65 assembly, .car cartridges, 400/800 and XL/XE profiles, PAL and NTSC |
| [Atari 5200](plugins/atari5200/README.md) | Sunspire, Mist Wing, Firefly Code, Moon Volley, Dusk Sprint | ca65 assembly, raw .a52 cartridges, ANTIC playfields, GTIA players, POKEY sound and controls |
| [Macintosh II](plugins/mac/README.md) | Night Signal, Aurora, Cloud Courier, Umbra Patrol, Lantern Key, Breakwater, Copper Pass | 68k MacBinary homebrew, monochrome and Color QuickDraw in Mini vMac WASM |
| [Amiga 500](plugins/amiga/README.md) | Star Ferry, Cloud Courier, Umbra Patrol, Lantern Key, Breakwater, Copper Pass | Bootable ADF, Copper, four bitplanes, Paula audio |
| [Sega Saturn](plugins/saturn/README.md) | Neon Pass, Cloud Reef, Aurora Wing, Sunline GP, Prism Bloom, Polar Cup | SH-2 C, VDP1 polygons, VDP2 bitmap, SCSP sound |
| [Nintendo DS](plugins/nds/README.md) | Starfall, Cloudbound, Nova Wasp, Jet Mile, Reef Rally, Halo Grid | Freestanding C, dual displays, stylus and D-pad |

Try the [color Macintosh II version of Ridge](https://github.com/monteslu/retro-3d-ridge#macintosh-ii-preview). Its 68k code draws into an indexed pixel map and uses QuickDraw to present each frame. The Mac plugin runs romdev homebrew directly without a System disk or Apple ROM.

## Examples, sound and docs per platform

All 29 platforms have five playable examples covering shooters, platformers, puzzles, sports and racing. Fork a game with `examples({op:'fork', example:'nes/platformer', name, path})` and build that directory with `build({output:'run', platform:'nes', path})`. Use `platform({op:'doc', platform, name:'mental_model'})` for machine-specific guidance and `name:'troubleshooting'` for common pitfalls.

| Platform | Core | Compiler / SDK | Music engine |
|---|---|---|---|
| NES | fceumm | cc65 | FamiTone2 |
| Game Boy / Color | gambatte | SDCC, RGBDS | hUGEDriver |
| SNES | snes9x (bsnes as an alternate) | PVSnesLib, asar | SPC700 driver |
| Genesis | genesis_plus_gx | SGDK (m68k gcc), 68000 asm (m68k GNU as) | XGM2 |
| Master System / Game Gear | genesis_plus_gx | SDCC | PSG tracker |
| C64 | VICE x64 | cc65 | SID sequencer |
| GBA | mGBA | libtonc, libgba (arm gcc) | maxmod |
| Atari Lynx | handy | cc65 | Lynx audio |
| Atari 2600 | stella2014 | dasm | 2-voice TIA |
| Atari 8-bit computers | Atari800 with Altirra firmware | ca65 and ld65 | POKEY |
| Atari 5200 | a5200 with Altirra firmware | ca65 and ld65 | POKEY |
| Atari 7800 | prosystem | cc65 | 2-voice TIA tracker |
| PC Engine | geargrafx | cc65 | HuC6280 PSG |
| MSX / MSX2 | blueMSX | SDCC | AY-3-8910 PSG |
| GameTank | GameTank core | cc65 | ACP audio coprocessor |
| sync32 | s32core | arm-none-eabi gcc | game-side software synth |
| Nintendo 64 | parallel-n64 (glide64, GPU) | mips gcc | AI stereo PCM |
| PlayStation | Beetle PSX HW (GPU) | mips gcc | SPU sample playback |
| Dreamcast | Flycast (GPU) | sh gcc | AICA PCM |
| PICO-8 | FAKE-08 | Lua | built in |
| DOS | DOSBox-SVN | Smaller C, NASM | PC speaker, AdLib, Sound Blaster |
| PSP | PPSSPP | MIPS C | PCM |
| PS2 | Play! | MIPS C | SPU2 |
| Amiga 500 | PUAE (PAL, AROS fallback) | 68000 GCC and GNU assembler | Paula PCM |
| Macintosh II | Mini vMac (homebrew preview) | 68k GCC and GNU assembler | SysBeep chime |
| Sega Saturn | Yabause (software) | SuperH GCC (SH-2) | SCSP PCM |
| Nintendo DS | melonDS | ARM C | dual screen and touch |
| wasmcart | wasmcart host (no emulator) | your own | 48 kHz PCM ring |
| jsgame | rungame (no emulator) | your own | WebAudio |

N64, PlayStation, Dreamcast and PSP render on the GPU through [native-gles](https://github.com/monteslu/native-gles) (headless OpenGL ES, no browser).

## Packages

The package you install is `romdevtools`. It depends on `romdev-*` packages that carry the WebAssembly binaries, so each one can be versioned and reused separately. A platform's binaries load the first time you use that platform.

| Package group | Packages |
|---|---|
| Server | [`romdevtools`](./packages/romdevtools): the tool server (MCP, HTTP, Agent Skill), examples, libraries, docs. Bins: `romdevtools`, `romdevtools-cli`, `romdev-mcp` (alias). |
| Emulator cores (15) | `romdev-core-fceumm`, `-gambatte`, `-gpgx`, `-vice`, `-handy`, `-prosystem`, `-geargrafx`, `-bluemsx`, `-gametank`, `-bsnes`, `-fake08`, `-s32core`, `-parallel-n64`, `-beetle-psx-hw`, `-flycast` |
| On-demand plugins (9) | `romdev-plugin-dos`, `romdev-platform-psp`, `romdev-plugin-ps2`, `romdev-plugin-nds`, `romdev-plugin-saturn`, `romdev-plugin-amiga`, `romdev-plugin-mac`, `romdev-plugin-atari5200`, `romdev-plugin-atari800` |
| Core runtime (2) | [`romdev-core-host`](./packages/romdev-core-host) (the libretro host, usable without the server) and [`romdev-core-runner`](./packages/romdev-core-runner) (an SDL window over it) |
| Platform bundles (4) | `romdev-platform-snes`, `-gba`, `-atari2600`, `-sync32`: a core and compiler used by no other platform |
| Toolchains (7) | `romdev-toolchain-cc65`, `-sdcc`, `-rgbds`, `-m68k-gcc`, `-mips-gcc` (also armips and mips-linux-gnu binutils), `-sh-gcc`, `-decomp-gcc` (KMC, EGCS and PS1 gcc for decomp projects) |
| Analysis (2) | `romdev-analysis` (Rizin), `romdev-analysis-decompiler` (Ghidra decompiler and SLEIGH specs) |
| Decomp tools (6) | `romdev-splat`, `romdev-spimdisasm`, `romdev-rabbitizer`, `romdev-m2c`, `romdev-permuter`, `romdev-pycparser`: JavaScript and WebAssembly ports of the community decomp tools |
| Audio (4) | `romdev-famitone`, `romdev-maxmod`, `romdev-xgm2`, `romdev-audio-resampler` |
| Data (1) | `romdev_game_codes`: the cheat database used as a labeled RAM and code map, loaded one platform at a time |

`romdev-toolchain-ido` is private and never published; see "Matching decompilation" above.

The WebAssembly binaries are build outputs shipped through npm; this repository holds the sources, build scripts, patches and version pins. [packages/romdevtools/scripts/BUILD_MAP.md](./packages/romdevtools/scripts/BUILD_MAP.md) maps each binary to the script that builds it.

## Connect

```bash
npx romdevtools      # MCP on http://127.0.0.1:7331/mcp
```

The first run downloads the packages; later runs start from the npm cache. `PORT` and `HOST` change the bind address; `ROMDEV_GPU=<PCI address>` keeps all GPU work on one GPU on a machine with two. Each session's emulator runs in its own process (`ROMDEV_HOST_WORKERS=0` turns that off). `http://127.0.0.1:7331/livestream` shows tool calls and running sessions live for a human watching.

Each host worker has a **4 GiB resident memory limit** by default. Set `ROMDEV_RUNNER_MAX_RSS_MB` to a positive integer in MiB before starting romdev to change it. Check `catalog({op:"status"})` under `serverHealth.hostRunners` for each worker’s `rssMb` and `maxRssMb`. When a worker exceeds the limit, romdev stops that session’s process, including any playtest window. Unsaved emulator state is lost. Reload the game in that session to continue.

The **combined worker budget** defaults to 8 GiB per server. Set `ROMDEV_RUNNERS_MAX_RSS_MB` (plural) in MiB to change it. See `serverHealth.maxHostRunnersRssMb`. The server first removes individual offenders from the calculation. If the rest still exceed the budget it stops idle workers first, then active calls, then workers with open playtest windows. The largest worker in each group goes first. Shared resident pages can count toward more than one process.

The watchdog samples every 100 ms. Linux checks from the server even during a blocked frame. On other systems the worker reports when its event loop runs. Allocations can exceed the threshold between checks. Both limits exclude subprocesses and apply only with host workers enabled. Use an OS memory limit for a hard ceiling across the whole server.

### Claude Code

```bash
claude mcp add --transport http romdev http://127.0.0.1:7331/mcp
```

### opencode

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "romdev": {
      "type": "remote",
      "url": "http://127.0.0.1:7331/mcp",
      "enabled": true
    }
  }
}
```

### Codex CLI

```bash
codex mcp add romdev --url http://127.0.0.1:7331/mcp
```

or in `~/.codex/config.toml`:

```toml
[mcp_servers.romdev]
url = "http://127.0.0.1:7331/mcp"
```

### Other MCP clients and plain HTTP

Any streamable-HTTP MCP client can use `http://127.0.0.1:7331/mcp`. Both the session-based protocol (an `initialize` handshake and `Mcp-Session-Id`) and the stateless 2026-07-28 revision are served on that endpoint; on the stateless revision, pass one stable `session` argument on every call so your calls reach the same emulator.

Without MCP, every tool is an HTTP route: `POST /tool/{name}` with a JSON body and an `x-romdev-session` header. `GET /openapi.json` describes them, `GET /documentation` is a browsable console, and `GET /skills/romdev/SKILL.md` is an Agent Skill generated from the running server.

### From a starter to a tested ROM

`examples({op:"fork",example:"gbc/platformer",name:"Lantern",path:"/tmp/lantern"})` returns file and line hints in `edit`. Change the game rules, then pass the returned `testGameplay` object to `build`. Check `gameplay.passed` and give the player the file at `outputPath`. Every successful directory build or preview saves `.romdev/game.<ext>` by default. Choose a different destination with `outputPath` or skip the default export with `saveRom:false`.

The built-in platformer check covers the original NES, GBC, Genesis and DOS starter layouts. For different rules or levels, use [custom input and region checks](packages/romdevtools/README.md#testing-a-game).

To find a starter for a particular game, add `query` to `examples({op:"list",platform:"gbc",query:"catch falling fruit"})`. The response suggests a fork and describes the gameplay changes to make. NES, GBC, Genesis, SNES and DOS include editable catch games. Every fork ships a replay in `romdev-test.json`. The [testing guide](packages/romdevtools/README.md#replay-a-fork-and-check-the-delivered-file) covers control checks, visual regressions, diagnostics and verifying an exported file with `build({output:"verifyDelivery",platform,path,outputPath})`.

For a Nintendo 64 flashcart, see [console exports](packages/romdevtools/src/platforms/n64/MENTAL_MODEL.md#console-exports). Compatible flat-colour games can produce a separate NTSC console image alongside the emulator preview.

### Small context windows

OpenCode gets compact tool descriptions automatically. Set `x-romdev-context: full` to opt out. Catalog searches use the current game system unless you name another one. For a smaller response on a single MCP connection, set the HTTP header `x-romdev-context: small`. Starter lists and source pages support `slim:false` for full detail. See [benchmark and replay instructions](packages/romdevtools/src/cli/agent-benchmark.md) and [DOS executable inspection](packages/romdevtools/src/mcp/tools/dos-listings.md).

Start the server with `ROMDEV_COMPACT=1 npx romdevtools` to shorten MCP descriptions. All tool names, operations and validation rules stay available. Reconnect the client after changing modes. The default skill and connection instructions list supported systems even when a local core is missing. Check the selected system with `platform({op:"list",platform:"nes",slim:true})`.

Use the built-in compiler, emulator, debugger and capture tools. Search before writing a helper.

```js
catalog({op:"search",query:"take a screenshot"})
catalog({op:"help",tool:"frame",fields:["path","frames"]})
frame({op:"screenshot",inline:true})
frame({op:"video",frames:480,path:"/absolute/game.mp4"})
```

The last two calls use the loaded game. Video uses the server’s ffmpeg integration. For a complete tool description use `catalog({op:"help",tool:"frame",detail:true})`. The full HTTP manual is at `/skills/romdev/SKILL.md?full=1`. Refresh saved skills from `/skills/romdev/SKILL.md` after updating.

Then describe what you want

```
> Make me a tiny NES game where a sprite moves around the screen.

[agent: examples({op:"fork", example:"nes/platformer", name:"mygame", path:"/path/to/mygame"})]
[agent: build({output:"run", platform:"nes", path:"/path/to/mygame"}) -> builds, loads, runs, screenshots]
[agent looks at the result and iterates]
```

`romdevtools-cli play game.gba` also works as a plain emulator: an SDL window with hot-plugged controllers and live fps in the title bar.

## Development

An npm-workspaces monorepo (Node 24 or newer):

```bash
git clone https://github.com/monteslu/romdev.git
cd romdev
npm install
npm test
```

The WebAssembly binaries are built from pinned upstream sources in a reproducible Emscripten container; see [BUILD_MAP.md](./packages/romdevtools/scripts/BUILD_MAP.md). You only rebuild them when bumping an upstream or adding a platform. [docs/decomp-throughput.md](./packages/romdevtools/docs/decomp-throughput.md) describes the measured decompilation workflow, bounded permuter search and Z80 IR export.

## License

romdev's own code is MIT ([LICENSE](./LICENSE)). The third-party components it bundles keep their own licences, listed in [NOTICE](./NOTICE).

Games you build with romdev are yours, including to sell; the bundled runtime libraries they link are permissively licensed (see NOTICE).

Recompiled carts are different: a cart made by the static recompiler contains code ported from the reference emulator (GPL, MPL or non-commercial terms depending on the platform) as well as the original game's code. Each recompiled cart carries a `licence` entry naming those components, and NOTICE explains the terms.
