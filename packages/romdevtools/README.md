# romdevtools

romdevtools is the romdev tool server. It lets a coding agent (or you) build, run, debug, reverse-engineer and recompile retro console games: NES, SNES, Game Boy and Game Boy Color, GBA, Genesis, Master System, Game Gear, Atari 2600, 5200, 7800 and Lynx, C64, PC Engine, MSX, GameTank, sync32, and the 3D consoles N64, PlayStation and Dreamcast, plus DOS, PSP, PlayStation 2, Nintendo DS, Sega Saturn, Amiga 500, Macintosh II, PICO-8 and the wasmcart and jsgame runtimes. romdev provides the compilers, emulators and analysis tools through npm.

```bash
npx romdevtools
```

The server listens on `http://127.0.0.1:7331` (`PORT` and `HOST` override it). Node 24 or newer. `ROMDEV_GPU=<PCI address>` (or one line in `$XDG_CONFIG_HOME/romdev/gpu`) keeps every GPU library on one GPU on a machine with two; `ROMDEV_HOST_WORKERS=0` runs every session's host in the server process instead of a process per session.

On macOS, the install script checks the architecture of native GLES and Dawn binaries, including nested copies, and attempts to repair missing or incompatible builds. If install scripts were disabled, run `npm rebuild native-gles native-dawn` in your local installation with scripts enabled. For carts with both renderers, omit `wgpu` for automatic selection, pass `wgpu:false` for GL or `wgpu:true` to require WebGPU.

## On-demand systems

All 29 game platforms offer `platformer`, `shmup`, `puzzle`, `sports` and `racing`. Combine a platform ID with a genre to fork a starter, such as `dos/racing`, `psp/shmup`, `ps2/puzzle`, `nds/sports` or `saturn/racing`.

romdev includes 19 platforms in the base installation. Dreamcast starters, guides and debugging tools are always visible. Its first build fetches SuperH GCC. Running a game or calling `platform({op:"resolve",platform:"dreamcast"})` caches both the compiler and Flycast for offline use.

DOS (`dos`), PSP (`psp`), PlayStation 2 (`ps2`), Nintendo DS (`nds`), Sega Saturn (`saturn`), Amiga 500 (`amiga`), Macintosh II (`mac`), Atari 5200 (`atari5200`) and Atari 8-bit computers (`atari800`) are on-demand plugins. They appear in discovery immediately. The first fork, build, guide read or media load downloads and verifies the pinned package. Use `platform({op:"resolve",platform:"dos"})` to prefetch for offline work. No separate compiler, emulator or debugger installation is needed.

For Atari 8-bit computers, fork `atari800/platformer` or another genre. Build a 16 KiB `.car` with ca65. Allow 240 frames for boot, then use the D-pad and B for fire. The default machine is an NTSC 800XL. Load `.xex` programs or bootable `.atr` disks with their original extensions.

For Atari 5200, fork `atari5200/platformer` for Sunspire or another genre. The ca65 project builds a 32 KiB `.a52` cartridge. Allow 180 frames for startup. Move with the D-pad and use A for Fire 1. Read `system_ram` at $82–$84 for score, lives and mode (1 playing, 2 lost, 3 won). Release and press A to restart after a win or loss.

For Macintosh II, fork a color game such as `mac/platformer`, `mac/default` for Night Signal or `mac/color` for Aurora. Run `build(game.testGameplay)` for a 120-frame warmup and an input check. The plugin runs single-segment 68k MacBinary applications built by romdev. It provides a subset of QuickDraw without booting Mac OS. Use `#include "romdev_mac.h"` for 8-bit indexed, 16-bit RGB555 or 32-bit direct pixels.

For Amiga 500, fork `amiga/default` or a genre starter and call `build(game.testGameplay)`. The 850-frame preview covers cold boot from a raw 880 KiB ADF. Steer with the D-pad and use b to fire. Read the [Amiga guide](https://github.com/monteslu/romdev/tree/main/plugins/amiga) for controls and the build workflow.

Start with `platform({op:"list",platform:"dos",slim:true})`. For a new game, list examples for that system and fork the closest match. The fork result includes arguments for `build` to play and `exportRom` to write a file. Use romdev's `input` for controls and `frame` for screenshots and video. Keep one session from build through inspection.

```js
const list = await examples({op:"list", platform:"dos", query:"catch fruit and dodge hazards"})
const game = await examples({...list.fork, name:"Harvest", path:"/absolute/Harvest"})
const outputPath = "/absolute/Harvest.com"
const run = await build({...game.testGameplay, outputPath})
if (!run.review?.passed) throw Error("Inspect the catch replay before delivery")
const check = await build({...game.verifyDelivery, outputPath})
if (!check.verification?.passed) throw Error("Check the saved game against the source")
```

For example IDs and offline cache settings see the [plugin guide](src/plugins/README.md). Tool coverage varies by system. Check `platform({op:"capabilities",platform})` for the selected target.

## Choosing a starter

Call `examples({op:"list",platform:"msx",query:"catch fruit in a basket"})`. The response puts a matching starter first, gives a runnable `fork` and explains the changes in `adapt`. NES, GBC, Genesis, SNES and DOS have a dedicated catch_game with editable rules in game.h. All other starters remain available. Omit `query` to keep the regular listing order.

### Replay a fork and check the delivered file

Each fork includes an editable `romdev-test.json`. Pass the returned `testGameplay` arguments directly to `build`. When reading the file from disk, set `path` to the absolute project directory. Keep the test alongside the source when moving a game.

- The five Moon Harvest catch games support `verify:"catch"` on a directory run. They check basket movement, scoring, dodging, three hits and restart. Tune `game.h` first. Update the replay when changing positions, speed or life count.
- The supported platformer routes check objectives and restarts. Other games and technical examples receive a short control sequence and a visible-change smoke test. A moving background can satisfy that check. Add named HUD or player checks for your own rules.
- Inspect `gameplay.passed` for platformer routes or `review.passed` for input sequences. `review.diagnostics` flags solid regions, unchanged endpoints, lost colors and unexpected state changes. These observations are hints. For explicit sprite assertions set `track` to a unique color and use `expect:["visible","hidden"]` with two steps.
- To compare builds, run the same `play` sequence with `review:{baseline:"record"}`, then supply the returned `review.baseline` array in the next review. `review.differences` lists mismatched frames including boot at index zero. Use the same core, timing, inputs and region. Exact hashes can change with random seeds, persistent saves or renderer changes.
- For a final directory build, supply the requested `outputPath`. Pass the same path and build options to `build({output:"verifyDelivery",platform:"nes",path:"/tmp/harvest",outputPath:"/tmp/game.nes"})`. It rebuilds and compares SHA-256 without replacing the file. Check `verification.passed`. A missing file, symlink or mismatch fails. This checks the main compiler output only. Hardware conversions and nondeterministic builds need separate validation.

Compact sessions can use `catalog({op:"status",detail:true})` to include request telemetry and the full recent log.

## Testing a game

A fork returns `edit` with symbols and one-based source lines. A successful directory build using `run`, `project` or `rom` saves the compiler output at `.romdev/game.<ext>`. Set `outputPath` for a named file or `saveRom:false` to skip the default export. Inline previews need an explicit destination to save. Check the returned `outputPath` and any `exportError`. Failed compiles leave earlier files intact. The `starter.changed` list records edits to tracked source files. A title change alone can change a file.

For the original NES, GBC, Genesis and DOS platformer layouts, use the fork's `testGameplay` arguments or call `build({output:"run",platform:"gbc",path:"/tmp/lantern",verify:"platformer"})`. Check `gameplay.passed` separately from build success. The check reboots the same ROM to exercise pickup, win, loss and restart behavior. A failed check includes replay instructions when available. The returned preview starts from a fresh boot.

For custom games, compare named screen regions at step boundaries. This GBC example checks that the player leaves the starting area and the lives display stays steady. Adjust the coordinates and timing to your game. Step 0 is the frame before input. Read `review.passed` and `review.checks`. The same checks work with `input({op:"sequence",steps,review})`.

```js
build({output:"run",platform:"gbc",path:"/tmp/lantern",play:{
  steps:[{frames:4,input:{ports:[{start:true}]}},{frames:80},{frames:10,input:{ports:[{a:true}]}}],
  review:{checks:[
    {name:"leaves ground",region:{x:24,y:96,w:8,h:8},from:2,to:3,expect:"changed"},
    {name:"keeps lives",region:{x:152,y:136,w:8,h:8},from:2,to:3,expect:"unchanged"}
  ]}
}})
```

## N64 console builds

Compatible flat-colour LLE directory builds save a separate NTSC flashcart image with the default preview. Use `n64Export` for a named console file. The standard textured examples require graphics emulation. See the [N64 guide](src/platforms/n64/MENTAL_MODEL.md#console-exports) for the renderer requirements and experimental dual-boot option.

## Short coding sessions

OpenCode gets compact discovery automatically. Set `x-romdev-context: full` to opt out. Catalog search and help use the loaded system by default. An explicit platform takes priority.

For a small context window, add `"headers":{"x-romdev-context":"small"}` to the HTTP MCP client configuration. Reconnect to apply it. This per-client option lists all tools and top-level parameters, keeps common selectors, and defers most nested details. Call `catalog({op:"help",tool:"build",fields:["play"]})` for an individual field or add `detail:true` for the full schema. The original validators still run. Other clients on the same server keep their own settings.

Small-context connections default to short results for platform lists, guides, example lists and example source. Use `examples({op:"list",platform:"nes"})` for descriptions, then `examples({op:"show",example:"nes/platformer"})` to read source in 2,400-character pages. Pass the returned `nextOffset` as `offset` to continue. Use `slim:false` for full details. Add `platform` to catalog help for target-specific examples.

See [repeatable game benchmarks](src/cli/agent-benchmark.md) for comparing model trials and replaying a failed objective. See [DOS listings](src/mcp/tools/dos-listings.md) for MZ relocations, memory addresses and guarded edits.


Read a guide with `platform({op:"doc",platform:"gbc",name:"mental_model",slim:true})`. Use a heading's `offset` and a character `limit` to read a section, or continue with `nextOffset`. Pass `slim:false` without an offset or limit for the entire guide.

Once the game is on screen, use a distinctive pixel on the player as the tracking point. This example assumes the player starts at (64,96).

```js
input({
  op:"sequence",
  steps:[
    {frames:28,input:{ports:[{right:true}]}},
    {frames:56,input:{ports:[{left:true}]}},
    {frames:1,input:{ports:[{}]}}
  ],
  review:{track:{x:64,y:96},expect:["right","left","any"],inline:true}
})
```

Review samples the initial screen and each step endpoint. The optional PNG sheet follows that order across each row. Use `path` inside `review` for a file or omit both image options for numbers alone. Each check compares against the preceding sample. Directions use the center of all pixels matching the initial RGB value, or a supplied `track:"#29aeff"`. A missing color fails a direction check. Use `region:{x,y,w,h}` to exclude the HUD and unrelated sprites. Scrolling or reused colors can move that center even with broken controls. Confirm the outcome with a separate state or score check. Other expectations are `changed`, `unchanged`, `nonflat` and `any`. Failure indices start at one. Use up to 11 steps and 3,600 total frames. As with any input sequence, release held buttons explicitly.

For a playable NES, SNES, Game Boy Color, Atari 7800 or C64 scene, use `encodeArt({stage:"scene3d",platform:"nes",intent:"homebrew",outputDir:"/absolute/new-island"})`. Choose `nes`, `snes`, `gbc`, `atari7800` or `c64`. Add `path` for a static GLB or omit it for Tideglass. Call `loadMedia` with the returned arguments and follow `controls`. See the [asset guide](src/platforms/_guides/ASSETS.md) for limits and project files.

For a 3D adventure, fork Fox Hollow with `examples({op:"fork",example:"nes/3d",name:"Fox Hollow",path:"/absolute/new-game"})`. Replace `nes` with any of the 18 Ridge platform IDs. Run `build` with the returned `testGameplay` to check camera movement. Read `controls` and `goal` for the port’s rules. Edit `sourceFile` for gameplay and keep the bank data alongside it. The three rounds share a landscape. The NES version has a three-hit bat boss. Smaller machines use simpler guardians.

For Benj Edwards’ BX3D-inspired graphics, use `encodeArt({stage:"scene3d",sceneMode:"ridge",platform:"genesis",intent:"homebrew",outputDir:"/absolute/new-ridge"})`. [Ridge](https://github.com/monteslu/retro-3d-ridge) runs on NES, SNES, Genesis, Game Boy, GBC, GBA, Master System, Game Gear, PC Engine, C64, Atari 2600/5200/7800, Lynx, GameTank, Amiga, MSX and Mac. Add `ridgeVariant:"msx2"` with msx or `"maccolor"` with mac. For a scrolling river shooter choose `sceneMode:"flight"` on NES or Atari 2600. Omit path and views. Use the returned controls, loadMedia and build arguments. The [asset guide](src/platforms/_guides/ASSETS.md) covers editable terrain and camera paths.

Choose `sceneMode:"sprint"` to export [Reef Rush](https://github.com/monteslu/retro-3d-jetski) on any of the 20 Ridge targets. Race five riders on GBA, Amiga or Mac, or weave through a solo gate course on the other systems. Both modes accept `ridgeVariant:"msx2"` on MSX and `ridgeVariant:"maccolor"` on Mac. Omit `path` and `views`. NES `walk`, `ridge` and `sprint` return an offline HTML inspector at `game.inspector`. For NES `walk`, set `tileBudget` to limit shared background patterns.

For full recompile scenarios, pass `scenarios:[{name:"ending",frames:12000,input:"0:start:2"}]` with the cart and reference to `frame({op:"verifyRecompile",...})`. Use an input script that reaches your chosen end and assert the final layout fields with `end`. See [verification](docs/decomp-throughput.md#scenario-verification).

For a rotating model, set `sceneMode:"turntable"` in the same call. Omit `path` and `views` for the Utah teapot on NES, SNES, Game Boy Color, Atari 7800, C64, Genesis or PC Engine. NES also accepts a static GLB.

For original assets use `encodeArt({stage:"pixel",intent:"homebrew",preset:"gem",outputPath:"/absolute/gem.png"})`. Replace `preset` with `pixels:[[".1.","121",".1."]]` for your own frames. A dot selects palette entry zero, transparent by default. Use hex digits for up to 16 colors and an array of `#RRGGBB` or `#RRGGBBAA` strings for `colors`. Each frame can be up to 128 by 128 pixels, with up to 32 frames in one horizontal strip. Pass the PNG to stage `tiles` for hardware-specific output. Try `encodeAudio({target:"gbc",preset:"glide"})` for music or `pickup` and `setback` for cues. Presets support gb, gbc, sms, gg, spc, c64, lynx, atari7800 and sync32.

The animated sprite presets are `scout`, `frog`, `moth`, `slime`, `pear`, `beacon`, `spring`, `ripple`, `gem` and `comet`. Music includes `glide`, `dusk` and `race`. Short cues include `jump`, `spring`, `pickup`, `setback`, `unlock` and `win`.

Generate pitched and percussion samples with `encodeAudio({target:"brr",instrument:"bell",hz:660,durationMs:420,outputPath:"/absolute/bell.brr"})`. Choose bell, pluck, reed, kick, snare or hat. Use brr for SNES, xgm2pcm for Genesis or sync32pcm for sync32. The hat uses filtered noise and ignores pitch. These are one-shot samples. A game still needs to trigger them with its driver.

### Check an edit in one call

For an existing game, use project file search to locate the source and run it before editing. Keep the first change small. Pass the same steps to each build so a later edit gets the same check.

```js
build({
  platform:"gbc", output:"run", path:"/absolute/LightJump",
  play:{
    steps:[
      {frames:3, input:{ports:[{start:true}]}},
      {frames:64},
      {frames:12, input:{ports:[{right:true}]}}
    ],
    review:{expect:["any","any","changed"]}
  }
})
```

The first tile shows the screen after boot. Each remaining tile shows a step endpoint. The host stays at the last step. A step with only a frame count releases the buttons. The same limits as input review apply, with up to 11 steps and 3,600 frames total. Use `play.review.path` for a PNG file or `play.review.inline:false` for numbers alone. A separate `screenshotPath` saves the boot frame.

Check both `ok` for build and boot and `review.passed` for explicit expectations. A sheet with no assertions has no pass verdict. A changing picture can be idle animation. Use directional tracking as shown above to check movement.

### Replay WASM carts

Use `wasm({op:"debugState",fields:["player.*"],changedOnly:true})` for compact state and `input({op:"sequence",steps:[{frames:60}],trace:{fields:["cw.tick"]}})` for per-frame history. The [replay guide](src/platforms/_guides/WASMCART.md#replay-cli) covers `romdevtools replay` branches, rollback tests, GL and WebGPU comparisons, failure bundles and Cartwheel CPU simulation.

### Compare coding agents

From the romdevtools package directory, `node src/cli/agent-benchmark.mjs list` shows the seven systems and three tasks. The following example uses an already configured local OpenCode provider with a running romdev on port 7331.

```sh
node src/cli/agent-benchmark.mjs plan gbc orchard
node src/cli/agent-benchmark.mjs run gbc orchard here/local-coder /tmp/gbc-trial-1
node src/cli/agent-benchmark.mjs run nes orchard here/local-coder /tmp/nes-trial-1
node src/cli/agent-benchmark.mjs compare /tmp/gbc-trial-1 /tmp/nes-trial-1
node src/cli/agent-benchmark.mjs score gbc /tmp/gbc-trial-1/trace.jsonl
node src/cli/agent-benchmark.mjs verify gbc /tmp/gbc-trial-1/game /tmp/gbc-check
node src/cli/agent-benchmark.mjs verify nes /tmp/my-nes-platformer /tmp/nes-check - beacon
```

Only `run` invokes OpenCode. Each trial needs a fresh directory. It stores the exact prompt, model ID, configuration, project and trace. Use the same task and vary the model ID or system. Keep the context window, model settings, server version and hardware fixed for comparisons. Run one trial at a time under your machine's resource limits. The client permits project-local glob, read and edit while denying access to external directories through those editor tools. The runner allows 14 steps for creation and at most one 14-step recovery in the same OpenCode session. Both phases share a 25-minute agent budget. The runner leaves the model and shared romdev services under your control.

The runner registers a local OpenCode plugin that compiles the project after each source edit. The editor receives a short result and up to four compiler errors. Checks run serially in separate sessions without replacing the playable game. The exported check binary is temporary. To use the same hook outside the benchmark, add the absolute file URL of `src/cli/agent-edit.mjs` to the OpenCode `plugin` array, set `ROMDEV_EDIT_SYSTEM` to the target ID and open the project directory. The hook is inactive without the system setting. OpenCode's `--pure` disables external plugins.

After each turn the runner independently rebuilds the saved project on the local server at port 7331. It compares two contact sheets with identical startup input. The first uses movement and action buttons, the second waits. DOS uses keyboard input. The report separates compiler success, input differences, artifact export and the agent's own verification. The smoke check detects a flat screen or unchanged playback. Random animation can still differ and a game with other controls may need a tailored sequence. The `beacon` task on NES, GBC, Genesis and DOS also replays two reference routes from fresh boots. The first checks five pickups on the HUD (50 points on NES), then verifies that the game waits for the trip home before victory. The second walks into pits until defeat. Both check the ending again 30 frames later and restart into play. See `gameplay.checks` for the inputs, frames and screen captures. These visual checks use the stock platformer layout, timing and palette. Other games and changes to the reference route can fail a check even if playable. Check the images before diagnosing a failure.

Use `game.h` in these four platformers to change the title, pickup label, goal or requirement to return home. Keep internal identifiers stable. On the consoles, setting `PICKUP_GOAL` to zero restores endless mode.

The runner sends bounded diagnostics back for one recovery when the first check fails or the agent did not verify its edits. See `initial/` and `repair/` for independent results. The standalone `verify` command accepts a project directory or its parent with one source project. It uses a fresh output directory and exits nonzero on a failed check. Pass a trace after the output directory to generate a recovery prompt, or `-` to skip it. Append `beacon` to include the platformer routes. Both commands default to the shared server. Set `ROMDEV_BENCHMARK_PORT` only when testing on a separate local server. A run exits nonzero if the agent makes no edits or the final check fails. A successful check can still mean a small adaptation of a starter. Compare the source as well.

The report measures observed tool outcomes. A successful build followed by another edit loses credit for final verification. A passed review is evidence for the requested pixel checks only. Inspect playability, audio and visual quality separately. Time spans the first to last trace event. Token counts come from OpenCode step reports.

## What you get

38 tools, each a verb with an operation axis (`memory({op:'search'})`, `disasm({target:'cfg'})`, `build({output:'run'})`):

- **Build.** cc65, SDCC, RGBDS, asar, dasm, gcc and binutils for m68k, ARM, MIPS and SH, with SGDK, PVSnesLib, libtonc/libgba and other SDKs. Fork an example game with `examples({op:'fork'})`; `build({output:'run'})` builds, loads, runs and screenshots in one call. ROMs come out with the headers and checksums real hardware checks.
- **Run, see, drive.** libretro cores as WebAssembly: step frames, screenshots, controller input, save states. The 3D consoles render on the GPU through [native-gles](https://github.com/monteslu/native-gles) (headless OpenGL ES): N64 through parallel-n64's glide64, PlayStation through Beetle PSX HW with OpenBIOS embedded, Dreamcast through Flycast with its reios HLE BIOS and an SH-4 recompiler. Dreamcast support is experimental.
- **Discover Game Genie codes.** Try `cheats({op:"discover",trials:8})` with a loaded game. [Compare controlled replays](src/platforms/_guides/ROMHACKING_PLAYBOOK.md#discover-game-genie-redirects) on GB/GBC, SNES and NES mapper 0.
- **Inspect and romhack.** CPU, video and save RAM; value search; write, read and execution breakpoints; single-step; coverage; a bundled cheat database used as a labeled RAM map; mapper-aware disassembly; `disasm({target:'project'})` plus `build({output:'reassemble'})` for a byte-identical rebuild on the 15 classic platforms; ROM patching with re-injection of compressed assets; custom-font text tools.
- **[Build modified game discs](src/platforms/_guides/MOD.md).** Turn tested edits into a standalone PS1, PS2 or PSP ISO. Select features, check conflicts, redirect calls, remap controls and update prompts. Compare movement and visible frame cadence in matched replays. Start with `npx romdevtools mod --help`.
- **[16:9 camera patches](src/platforms/_guides/WIDESCREEN.md).** Find projection constants, widen the horizontal view and compare the top, bottom, HUD and new side scenery at matching frames. Try `npx romdevtools widescreen demo ps1 camera --motion --replay` and open `camera/compare.html`. Includes N64 HUD hooks, guarded Dreamcast RAM trials, native PSP framing checks, PS2 PNACH export and an optional trusted Linux CLI for PS2 gameplay with a locally supplied LRPS2 core and BIOS.
- **[ROM hacking lab and mashups](src/platforms/_guides/LAB.md).** Sweep ROM edits, test RAM redirects and export a replay-checked IPS with before and after videos. Link health, bonuses and controller handoffs across games. Try `npx romdevtools mashup demo relay` then `npx romdevtools mashup play relay/plan.json` for a playable NES and Game Boy relay.
- **[Investigate a game mechanic](src/platforms/_guides/INVESTIGATE.md).** Compare two inputs from one checkpoint, trace RAM writes and check predictions against a rebuilt cartridge. Keep evidence across agent sessions with `disasm({target:"investigate"})`. Compare individual C routines on GBA, Genesis, Dreamcast and Saturn, or resume N64 and PlayStation matching with `decomp({op:"batch",campaign:"pass1",…})`.
- **Analysis.** Rizin and Ghidra compiled to WebAssembly on 18 base platforms, including the 3D consoles' MIPS and SH-4: functions, control-flow graphs, cross-references, reachable blocks, a structural map and C pseudocode (`disasm({target:'functions'|'cfg'|'xrefs'|'reachable'|'decompile'})`, `symbols({op:'analyze'})`). `breakpoint({on:'jumptable'})` resolves computed-jump dispatchers by running the game.
- **Static recompilation.** `disasm({target:'recompile', emit:'wasmcart'})` recompiles a whole NES, SNES (with its coprocessors), Game Boy, Game Boy Color, GBA, Master System, Game Gear or Genesis ROM into a playable wasmcart. `frame({op:'verifyRecompile'})` checks it against the reference core (pixels, memory, audio, must-fail controls; `auto:true` picks the input itself), and `findDiverge` (down to `level:'instruction'`), `fuzzRecompile`, `traceInstructions` and `cycles` find and measure differences. A Genesis ROM can also be built as a native sync32 cart (`emit:'sync32'`). `emit:'ir'` exports decoded instructions for your own tools.
- **Matching decompilation.** `decomp({op})` runs the generate, compile, compare, search and integrate loop on a splat-based N64 or PlayStation project, using the project's own compiler as WebAssembly with the flags its Makefile chooses: IDO 5.3/7.1, KMC gcc 2.7.2, EGCS 1.1.2, PS1 gcc 2.6.3 with maspsx, mips-linux-gnu gcc 14, with armips and the mips-linux-gnu binutils. `setup` runs a fresh checkout's extraction in process. m2c, decomp-permuter, splat and spimdisasm run as JavaScript ports. No Python, make or host compiler is used. Project state lives in `~/.romdev/decomp/<project>/`. IDO is SGI's proprietary compiler and is not distributed: build it from a romdev source checkout with `scripts/build-ido.sh`, or set `ROMDEV_IDO_DIR` to your build. Start with `platform({op:'doc', platform:'n64', name:'decomp'})`.
- **Assets.** PNG to tiles, tilemaps and palettes (`encodeArt`), Aseprite/LibreSprite, Tiled, GIF and TexturePacker import (`importArt`), multi-sprite character capture (`sprites({op:'capture'})`), and audio for each platform (`encodeAudio`: SNES BRR and SPC driver data, Genesis XGM2 music and PCM, GBA maxmod soundbanks, NES FamiTone2, note tables for the other sound chips, sync32 synth and PCM).
- **Native runtimes.** wasmcart (`.wasc`, WebAssembly games from any language, with GL and WebGPU rendering; ABI v4 required) and jsgame (JavaScript canvas and WebGL games) on the same load, step, screenshot and input loop. `wasm({op})` validates a cart (`conformance`), reads its named debug state, drains its event log and talks to it over a `command` channel. `loadMedia({deterministicSeed, deterministicStepMs})` gives replayable runs for `regression({op:'capture'|'check'})` goldens. `pack({target:'wasc'|'jsgame'})` builds the archive; you bring your own compiler.
- **Measure.** `frame({op:'timing'})` times a span of frames in one call: wall, CPU and GPU time per frame (min/mean/p50/p95/p99/max, windows, the worst frame) from WebGPU timestamp queries or GL timer queries, with the cart's own pass timers, A/B `variants`, and the contention and the GPU that did the work reported beside the numbers. `frame({op:'flash'})` checks a range of frames for photosensitive flashing (WCAG 2.3.1 and Harding thresholds) against a strobe control that must fail; `frame({op:'record'})` writes the range to one file. Each session's host runs in its own process, so a crash or a long call in one session never touches another.
- **Record video.** `frame({op:'video'})` records a range of play to an mp4 in one call: H.264 at the native size and fixed rate and AAC of the game audio from the same run, streamed into ffmpeg through a pipe, with a frames hash for deterministic replays and a sidecar JSON of tracked targets' screen boxes and tutorial marks for overlays drawn later. Needs ffmpeg with libx264 on the server.
- **PICO-8.** The FAKE-08 player runs `.p8` and `.p8.png` carts. `build({platform:'pico8', source})` packages Lua into a `.p8`; `disasm({target:'source'})` returns a cart's Lua.
- **Active Bezels.** `.ab` companion packages that read the game's memory every frame and draw a composite scene. `frame({op:'screenshot', source:'both'})` returns the composite and the raw core frame for the same frame so a bezel's reading of the game can be checked.
- **A human in the loop.** `playtest()` opens an SDL window on the running game, with gamepads, while the agent keeps working. `host({op:'play', seconds})` shows a session moving on the `/livestream` page.

Detailed guides are served in session: `platform({op:'doc', platform, name:'mental_model'|'troubleshooting'})` per platform, `platform({op:'doc', platform:'romhacking', name:'playbook'})`, and `platform({op:'doc', platform:'guide', name})` for recompile, debugging, assets, music, wasmcart, bezels and sessions.

## Connecting an agent

- **MCP:** a streamable-HTTP MCP server at `http://127.0.0.1:7331/mcp`. For Claude Code: `claude mcp add --transport http romdev http://127.0.0.1:7331/mcp`. Other clients are listed in the [repository README](https://github.com/monteslu/romdev#connect). The session-based protocol and the stateless 2026-07-28 revision are both served; on the stateless revision pass one stable `session` argument on every call. The server sends [`AGENTS.md`](./AGENTS.md) as its connection instructions.
- **Plain HTTP:** `POST /tool/{name}` with the arguments as a JSON body. Send an `x-romdev-session` header on every call (required; without it you get a 401). Pick one unique, descriptive id per task; it keeps your emulator between calls and labels your work on `/livestream`. When running many sessions, also send a stable `x-romdev-agent` header so eviction at the caps takes your own idle sessions, and end each with `host({op:'shutdown'})`. `GET /openapi.json` is the spec and `GET /documentation` a local Swagger UI. Errors come back as non-2xx responses with the reason.
- **Agent Skill:** `GET /skills/romdev/SKILL.md` is an [Agent Skills](https://agentskills.io) file generated from the running server. Save it in your agent's skills directory; it costs little context until used.

romdev runs on the same machine as your agent. Path arguments (`path`, `outputPath`, ...) are local filesystem paths, not uploads.

## What is in this package

- **bin:** `romdevtools` (the server; `romdev-mcp` is an alias) and `romdevtools-cli` (`romdevtools-cli play <rom>` opens an SDL window with hot-plugged controllers and live fps).
- **src/:** the server, tools, WebAssembly host, recompiler, decomp engine, platform docs and the library and runtime source that forked projects link against.
- **examples/:** forkable example games and minimal references per platform.
- **AGENTS.md**, **NOTICE**, **LICENSES/** (licence texts for the emulator code carried into recompiled carts), **CHANGELOG.md**.

This package contains no emulator or compiler WebAssembly. Those ship in the `romdev-*` packages below, and each platform's binaries load the first time you use that platform.

## Dependencies

The optional `romdev-plugin-dos`, `romdev-platform-psp`, `romdev-plugin-ps2`, `romdev-plugin-nds`, `romdev-plugin-saturn`, `romdev-plugin-amiga`, `romdev-plugin-mac`, `romdev-plugin-atari5200` and `romdev-plugin-atari800` packages are pinned in the [official catalog](src/plugins/official.json). Each supplies its own notices and build sources.

Exact-pinned, so one install is a matched set:

- Emulator cores: `romdev-core-{fceumm,gambatte,gpgx,vice,handy,prosystem,geargrafx,bluemsx,gametank,bsnes,fake08,s32core}` and the GPU cores `romdev-core-{parallel-n64,beetle-psx-hw,flycast}`. `romdev-core-bsnes` is an alternate SNES core (`loadMedia({platform:'snes', core:'bsnes'})`), the accuracy reference for the ST010/ST011/ST018 coprocessors.
- Core runtime: `romdev-core-host`, `romdev-core-runner`.
- Platform bundles: `romdev-platform-{snes,gba,atari2600,sync32}`.
- Toolchains: `romdev-toolchain-{cc65,sdcc,rgbds,m68k-gcc,mips-gcc,sh-gcc,decomp-gcc}`.
- Analysis: `romdev-analysis` (Rizin) and `romdev-analysis-decompiler` (Ghidra decompiler and SLEIGH specs).
- Decomp: `romdev-m2c`, `romdev-permuter` and `romdev-splat`, which bring in `romdev-spimdisasm`, `romdev-rabbitizer` and `romdev-pycparser`.
- Audio: `romdev-famitone`, `romdev-maxmod`, `romdev-xgm2`, `romdev-audio-resampler`.
- Data: `romdev_game_codes`, the cheat database, loaded one platform at a time.
- GPU: `native-gles` and `webgl-node`, required (the 3D cores and GL wasmcarts render through them).
- Runtimes: [`wasmcart`](https://www.npmjs.com/package/wasmcart) and [`rungame`](https://www.npmjs.com/package/rungame); `active-bezel` for Active Bezels (loaded only when one is attached).
- `@kmamal/sdl` for the playtest window. npm skips its binary download when romdevtools is installed through `npx`, so romdevtools' `postinstall` fetches it and `playtest()` retries at run time. If the binary cannot be fetched, only the window is affected and the error names the command that fixes it.

## License

`"license": "SEE LICENSE IN NOTICE"`. romdev's own code is MIT ([LICENSE](./LICENSE)). The third-party components bundled or depended on keep their own licences, listed in [NOTICE](./NOTICE).

Games you build with romdev are yours, including to sell. Carts made by the static recompiler are different: they contain code ported from the reference emulator (GPL, MPL or non-commercial terms, by platform) as well as the original game's code. Each recompiled cart carries a `licence` entry naming those components; the texts are in [LICENSES/](./LICENSES) and the terms are explained in NOTICE.
