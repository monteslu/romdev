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
| PlayStation | PS-X EXE, little endian. Some games implement projection in GTE instructions and have no editable scalar. |
| Nintendo 64 | z64, v64 and n64 byte orders. Split fixed-point matrices are supported. Live system_ram uses word-swapped storage. Check the reported checksum status. Recognized valid cartridges can have CRC1 and CRC2 repaired. Unknown or placeholder boot headers get no hardware guarantee. |
| Dreamcast | SH-4 ELF or plain extracted binary. Use the actual executable for projection search. No GDI reconstruction. |
| PlayStation 2 | R5900 ELF or EE memory slice. Export PNACH using the mapped EE addresses. Romdev's experimental Play! plugin runs supported homebrew ELF files. Check retail patches separately in PCSX2. |
| PSP | Full native display by default. For a game known to draw a narrow 4:3 camera inside that screen only, pass `sourceAspect:1.3333333333333333` consistently. Native mode checks preservation, with no additional horizontal reveal. |

For plain 2048-byte-sector ISO9660 images on PS1, PS2 and PSP set `disc:true` inside the scan and patch plans. Romdev reads the executable named by SYSTEM.CNF or PSP_GAME/SYSDIR/EBOOT.BIN, up to 64 MiB. The result includes disc byte offset, length and name. Hashes and target offsets refer to that executable. Patching writes a separate executable. It does not rebuild discs or decrypt protected files. Raw binaries and RAM slices have a 128 MiB limit.

## Patch or try candidates

Use `plan:{action:"patch",sourceHash,targets:[candidate]}` with a new outputDir. Keep a backup. Romdev checks the file hash and target values, writes a new variant and records edits and guards in JSON. Originals stay untouched. Use `eeElf:true` for a PS2 ELF with mapped load segments or `eeBase` for the known physical address of byte zero of a PS2 EE RAM dump. The resulting PNACH contains unconditional writes for that revision only. Confirm the game serial, CRC, effects and target addresses before enabling it. Never treat a disc offset as a RAM address.

Each target has offset, format, kind and original value. Kinds include aspect, inverseAspect, matrix, xScale, hfovDegrees and hfovRadians. Use f32, q12 or q16 for scalar values and conventional matrices. Use n64 for split matrices. For known integer X scale, HUD and culling fields i16 and i32 are also available. Specify endian only when storage order is known. Use the following extra targets only after identifying the fields.

- **hudX** scales a horizontal position about the required center. A screen spanning 0 to 320 uses center 160, centered coordinates use 0.
- **hudWidth** scales horizontal width by 0.75 on a 4:3 conversion. Keep the original Y coordinates and heights.
- **cullXLimit** expands a symmetric horizontal half-frustum extent by 4/3. Some games use separate culling code, multiple cameras or per-level values. Check for objects appearing late at the edges.

With a loaded game use `plan:{action:"scan",live:true}` without path or outputDir. Pause first. Use `plan:{action:"apply",sourceHash,targets:[candidate]}` for a one-time guarded RAM change. Step and inspect. Use `plan:{action:"undo"}` on the same host to restore if the edited bytes still match. If the game regenerates the matrix, reload and find its source instead. Live changes do not persist in the game file.

## Verify framing, HUD and culling

For a bootable image use `action:"trial"` with the same targets and hash, or omit both to try up to three scan results independently (limit 1–4). Use `action:"run",afterPath` to replay two existing builds. Use trusted programs. Each replay uses a fresh emulator worker with a two-minute deadline. Set frames (default 120) or steps such as `[{frames:60},{frames:30,input:{ports:[{right:true}]}}]`. Use up to 3600 frames total. Supply up to six increasing checkpoints, or the final frame alone is used.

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
