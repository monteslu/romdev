# True 16:9 camera editing

Use `cheats({op:"widescreen",platform,path,outputDir,plan})`. The same request works through POST /tool/cheats. Use absolute paths. For offline work, save the JSON and run `npx romdevtools widescreen request.json`. Paths in that file resolve relative to it. Jobs that write files need a new output directory.

The goal is **Hor+**. Keep the original vertical field of view, reveal more world on both sides, and preserve object and HUD proportions. For 4:3 → 16:9 multiply the horizontal projection coefficient by 0.75. Leave the vertical coefficient unchanged. The old picture should occupy the center 75% of the wide display, with a new eighth on each side. A horizontal angle needs a trigonometric adjustment. Romdev converts it using twice the arctangent of the original half-angle tangent times the aspect ratio change.

## Run a reference case

```sh
npx romdevtools widescreen demo ps1 ./camera --motion --replay
```

Choose ps1, ps2, n64, dreamcast or psp. The demo builds original sources and images with the bundled toolchain. The four 4:3 targets include a known camera parameter. The scanner must find it, and patching it must reproduce the independently compiled wide image. PSP already uses the full 480×272 screen. It gets an unchanged native reference and keeps all 272 lines. The replay needs a graphics-capable host for hardware-rendered cores. Omit --replay for a build-only check. Through the tool use `plan:{action:"demo",motion:true,replay:true}` with platform and outputDir. No input path is needed.

The moving scene checks frames 60, 90 and 120. Open compare.html and use the opacity slider to check alignment. Open report.json to see the measured landmarks, both cockpit meters and, for Hor+, the illuminated towers on each new side. The original raster PNGs are preserved. The 16x9.png viewing copies remap only horizontal pixel positions. Compare the sunset, runway and cockpit against the original. The viewing copy alone cannot establish a camera change.

## Scan an existing game

```json
{"op":"widescreen","platform":"ps2","path":"/absolute/boot.elf","plan":{"action":"scan","limit":8}}
```

Review the candidates. A 4:3 value can control the camera, a menu, a video or something unrelated. Keep sourceHash and the exact candidate fields. Use start and length to focus a search on one **file byte range**. Offsets remain relative to the whole input. The scanner looks for perspective matrices, aspect ratios, inverse ratios and common horizontal angles. A scan is a list of hypotheses.

| System | Input and limits |
|---|---|
| PlayStation | PS-X EXE, little endian. Check gte.sites for likely H, OFX, RTPS and RTPT instructions. Inspect these addresses with disasm. H scales both axes, so changing it alone loses the original vertical framing. An empty boot scan can mean the game loads its 3D code later. |
| Nintendo 64 | z64, v64 and n64 byte orders. Check cartridge.title, code and revision before testing. Split fixed-point matrices are supported. Live system_ram uses word-swapped storage. Check the reported checksum status. Recognized valid cartridges can have CRC1 and CRC2 repaired. Unknown or placeholder boot headers get no hardware guarantee. |
| Dreamcast | SH-4 ELF or plain extracted binary. Use the actual executable for projection search. No GDI reconstruction. |
| PlayStation 2 | R5900 ELF or EE memory slice. Export PNACH using the mapped EE addresses. Romdev's experimental Play! plugin runs supported homebrew ELF files. See [PS2 disc replays](LRPS2.md) for the optional native Linux CLI. The scan returns replaySupport for known loader constraints. |
| PSP | Full native display by default. For a game known to draw a narrow 4:3 camera inside that screen only, pass `sourceAspect:1.3333333333333333` consistently. Native mode checks preservation, with no additional horizontal reveal. |

For plain 2048-byte-sector ISO9660 images on PS1, PS2 and PSP set `disc:true` inside the scan and patch plans. Romdev reads the executable named by SYSTEM.CNF or PSP_GAME/SYSDIR/EBOOT.BIN, up to 64 MiB. The result includes disc byte offset, length and name. Hashes and target offsets refer to that executable. Patching writes a separate executable. It does not rebuild discs or decrypt protected files. Raw binaries and RAM slices have a 128 MiB limit.

### Disc and instruction lookup

Use `disc:true` on a Dreamcast high-density data track (2048, 2352 or 2448 bytes per sector). For a Dreamcast or PS1 CHD, explicitly add `chd:true`. This optional path uses an existing chdman on the server. It reads bounded extents into temporary storage. Dreamcast expects CHGD with MODE1_RAW data. PS1 expects CHT2, a MODE1_RAW or MODE2_RAW Form 1 first data track without pregap and a boot file up to 16 MiB. Offsets are logical 2048-byte positions within the data track. Keep the original disc for replay. An extracted executable can depend on other disc files.

On PS1, PS2, PSP and N64, the scanner recognizes a float assembled by adjacent LUI and ORI or ADDIU instructions using the same register. Keep the returned `mipsPair` intact. A patch checks both instructions and preserves the registers and opcodes. A PS2 pair produces two mapped PNACH words. For a confirmed standalone LUI that materializes a float, specify `format:"mipsUpper"` explicitly. For example, a HUD width of 88 becomes 66. Verify the register use in disassembly first. Romdev rejects an adjacent recognized pair or a replacement requiring nonzero low bits. Check horizontal masks and overlays along with the panel width. Floating-point aspect candidates have priority over incidental fixed-point values. With a wrapped PSP executable, use matched native screenshots or a plain executable you already have.

## Patch or try candidates

Use `plan:{action:"patch",sourceHash,targets:[candidate]}` with a new outputDir. Keep a backup. Romdev checks the file hash and target values, writes a new variant and records edits and guards in JSON. Originals stay untouched. Use `eeElf:true` for a PS2 ELF with mapped load segments or `eeBase` for the known physical address of byte zero of a PS2 EE RAM dump. The resulting PNACH contains unconditional writes for that revision only. Confirm the game serial, CRC, effects and target addresses before enabling it. Never treat a disc offset as a RAM address.

Each target has offset, format, kind and original value. Kinds include aspect, inverseAspect, matrix, xScale, hfovDegrees and hfovRadians. Use f32, q12 or q16 for scalar values and conventional matrices. Use n64 for split matrices. For known integer X scale, HUD and culling fields i16 and i32 are also available. Specify endian only when storage order is known. Use the following extra targets only after identifying the fields.

- **hudX** scales a horizontal position about the required center. A screen spanning 0 to 320 uses center 160, centered coordinates use 0.
- **hudWidth** scales horizontal width by 0.75 on a 4:3 conversion. Keep the original Y coordinates and heights.
- **cullXLimit** expands a symmetric horizontal half-frustum extent by 4/3. Some games use separate culling code, multiple cameras or per-level values. Check for objects appearing late at the edges.

With a loaded game use `plan:{action:"scan",live:true}` without path or outputDir. Pause first. Use `plan:{action:"apply",sourceHash,targets:[candidate]}` for a one-time guarded RAM change. Step and inspect. Use `plan:{action:"undo"}` on the same host to restore if the edited bytes still match. If the game regenerates the matrix, reload and find its source instead. Live changes do not persist in the game file.

## Narrow down an unknown camera

Use the same loaded session for this sequence. Pass each plan through `cheats({op:"widescreen",platform,plan})`. Omit path and outputDir.

1. Pause in gameplay. Run `{action:"scan",live:true,limit:64}`. Keep the returned candidates. If the list fills up, scan narrower RAM ranges using start and length.
2. Zoom in using a game control, pause again and run `{action:"track",zoom:"in",targets:scan.candidates}`. Romdev rereads those same locations even when a horizontal FOV has moved off a round angle. It ranks rising projection scales and falling angles first. Inspect rejected fields separately.
3. Zoom back out and run `{action:"track",zoom:"out",targets:inResult.candidates}`. Prefer fields that reverse direction and return to the starting value. Repeat once with no zoom to identify unrelated animation. A fixed aspect constant may stay unchanged throughout. Walking forward may move the camera without changing its FOV.
4. While still paused, try **one** candidate with `{action:"apply",sourceHash:outResult.sourceHash,targets:[outResult.candidates[0]]}` after reviewing it. Keep the same sourceAspect and endian settings throughout. Step a frame and check `{action:"status"}`. Repeat after a camera switch.
5. If the edit held, capture the result and undo it. If the game restored every guarded byte, status clears the obsolete undo record. Look for the code that rebuilds the projection each frame. If only part changed, status lists the first differing RAM offsets. Reload in a fresh session to avoid stale writes.

Live offsets refer to system_ram. Establish a file mapping independently before making a permanent patch. For cameras with separate gameplay, aiming and vehicle modes, test each transition. Check menus and cutscenes separately.

## Verify framing, HUD and culling

Each completed replay variant reports the first failing frame when available and suggests follow-up checks in nextSteps. Start there in compare.html. A failed probe can also mean the scene or input timing changed.

For a bootable image use `action:"trial"` with the same targets and hash, or omit both to try up to three scan results independently (limit 1–4). Use `action:"run",afterPath` to replay two existing builds. Use trusted programs. Each replay uses a fresh emulator worker with a two-minute deadline, or five minutes for Dreamcast. Set frames (default 120) or steps such as `[{frames:60},{frames:30,input:{ports:[{right:true}]}}]`. Use up to 3600 frames total. Set longReplay:true for up to 9000 frames when menus or an intro delay gameplay. Use at most 512 input steps. Supply up to six increasing checkpoints, or the final frame alone is used.

To isolate cameras, use `groups:[[a],[b],[a,b]]` with sourceHash instead of targets or limit. This compares A, B and their combination against one baseline. Use up to four groups. Check changedFrames to distinguish changes confined to an intro from changes during gameplay. passingFrames lists checkpoints that passed the requested probes. The verified flag still requires strict checks. Use `repeatBaseline:true` to run the original twice. A different capture hash puts the checkpoint in unstableFrames and blocks verification.

Use RetroPad mappings from the system guide. For example, N64 A is `b`. A partial left turn while accelerating can use `{frames:48,input:{ports:[{b:true,axes:{lx:-0.38}}]}}`. Each step replaces the prior controller state. Sticks lx, ly, rx, ry range from -1 to 1. Triggers lt and rt range from 0 to 1.

When a marker moves, add `probes:[{frame:90,hud:[...],edges:[...]}]` at the plan level. Each entry overrides the corresponding options arrays for one requested checkpoint. A HUD mismatch with stretched:true indicates a closer match at the original percentage of screen width. sameRaster indicates equal input and output dimensions. Inspect that overlay for stretching on the wide display.

For captures made elsewhere use `action:"compare"`, with path and plan.afterPath pointing at a matched pair of PNGs. This example uses the PS1 reference scene. Choose new probes for any other game.

```json
{
  "op":"widescreen","platform":"ps1","path":"/absolute/before.exe",
  "outputDir":"/absolute/experiment",
  "plan":{
    "action":"trial","limit":1,"checkpoints":[60,90,120],
    "options":{
      "anamorphic":true,"strict":true,
      "hud":[{"x":16,"y":204,"width":90,"height":33},{"x":212,"y":204,"width":90,"height":33}],
      "edges":[{"x":2,"y":44,"width":16,"height":20,"rgb":[255,202,86]},
               {"x":286,"y":32,"width":20,"height":18,"rgb":[151,248,255]}]
    }
  }
}
```

HUD rectangles use original raster coordinates. For repositioned elements supply toX and toY in after pixels. Edge rectangles use the new raster. Specify expected object colors and optional tolerance, default 12 per channel. Use anamorphic only when the core renders a wide view into a narrower raster. Present that corrected game with `playtest({op:"open",aspect:"16:9"})`. Display shape alone cannot widen a camera.

A strict pass requires matching top, center and bottom landmarks, HUD evidence and expected content on both sides at every requested frame. Native PSP requires the original raster shape and HUD evidence. Missing detail can make the result inconclusive. A passing sample cannot rule out every crop or culling bug. Recheck different levels, menus, cutscenes, camera rotations and screen transitions. Distinct input timing, random animation and changed HUD placement can also cause mismatches.


## Repair overlays independently

First confirm that the horizon, ground and center landmarks stay aligned. Compare the HUD at its expected 4:3 size on a 16:9 display. A timer can be baked into screen-space commands even after the camera is fixed. Check each panel independently, particularly after a menu change. If a game rebuilds its draw commands every frame, locate the routine that emits them.

### N64 single-view HUD

For a big-endian z64 with a known 320-pixel overlay, add `hudHook` to a file patch or trial with explicit camera targets and the exact sourceHash. This is an advanced, revision-specific edit. Supply integer addresses confirmed by disassembly and the ROM load map.

| Field | Meaning |
|---|---|
| startCall, endCall | ROM byte offsets of the two JALs that bracket HUD emission in execution order. Both original calls run, including their existing delay slots. Use calls without stack arguments or live return values. |
| codeOffset, codeAddress, capacity | Verified unused ROM space, its loaded KSEG0 address and the available byte count. It must remain resident throughout the hook. |
| head, scratch | KSEG0 address of the display-list pointer and a separate unused writable word for the saved start pointer. |
| ortho | Optional fixed KSEG0 address of the isolated HUD matrix. |
| pool, orthoOffset | Optional pointer variable for the active graphics pool and the offset of its HUD matrix. Supply both together. |

Romdev assembles a MIPS wrapper that recenters horizontal bounds and adjusts texture stepping for 24-byte E4 rectangles, including copy mode. The optional matrices must use the standard split N64 orthographic layout for X from 0 to 320. HUD lists must be contiguous, shorter than 32 KiB and independent of scene geometry. Never infer unused space from zero bytes alone. Check other modes, cutscenes and hardware separately.

For a file trial with `repeatBaseline:true` and `options.strict:true`, set `exportIps:true` to write a patch for each verified variant. The exporter reproduces the output in memory and checks it byte for byte. Edits above the 24-bit IPS range retain their JSON manifest.

### Dreamcast and PS2

- [Dreamcast CHD gameplay](DC_WIDESCREEN.md) uses `action:"trial"` with livePatch in an isolated Flycast replay. A guarded HUD edit also requires the full CHD hash. Get the guide through `platform({op:"doc",platform:"romhacking",name:"dcwide"})`.
- [PS2 disc gameplay](LRPS2.md) uses `romdevtools widescreen lrps2 request.json` on a trusted Linux host configured with a native LRPS2 core and BIOS. It runs outside the WASM sandbox. Get the guide through `platform({op:"doc",platform:"romhacking",name:"lrps2"})`.

### How relocated HUD probes affect framing checks

Set toX or toY only for a panel that moves relative to the original centered view. Once the panel independently matches at its expected size, Romdev excludes the grid cells covered by its old and new positions from the scene comparison. A mismatch leaves the scene check unmodified. The report records relocated and maskedCells. A region with fewer than half its cells left cannot count as a landmark. Every band still needs at least two matches and rejects more than one-third HUD coverage. The vertical crop test uses unmasked strips.
