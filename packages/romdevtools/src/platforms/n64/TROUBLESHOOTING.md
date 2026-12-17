# Nintendo 64 - troubleshooting

Read `platform({op:'doc', platform:'n64', name:'mental_model'})` first - the shipping
N64 renders through the **glide64 GL HLE plugin** (it rasterizes GBI display lists on
the real GPU), not a software framebuffer.

## The preview works but the flashcart shows a black screen

Check the current build response for `n64.path`. The primary `outputPath` is the emulator preview. An explicit preview destination needs a separate `n64Export.path` to request a console image. Default directory builds produce both files for compatible LLE projects. A stale console file can survive a failed build.

The textured HLE examples need an executable hardware renderer before console export. Read the [console export requirements](MENTAL_MODEL.md#console-exports). Use `verifyDelivery` on the primary preview only. Test the console image on the target hardware.

## "ROM builds + boots but the screen is BLACK"

The #1 N64 bug - almost always **software-framebuffer drawing instead of the GPU path**:

1. **You poked pixels into an RDRAM framebuffer yourself.** glide64 only presents GBI
   **display lists** - it never scans out a CPU-written framebuffer. A software
   rasterizer renders black here. **Use the bundled `n64.c` helper** (`n64_clear`,
   `n64_gquad`/`n64_tquad`/`n64_box`, `n64_text`, `n64_flip`): it emits a GBI display
   list glide64 HLEs onto the GPU. `#include "n64.h"` (auto-bundled).
2. **You hand-built a display list with the wrong OSTask.** The RSP-HLE only routes a
   task to glide64 when the OSTask `type` (DMEM 0xFC0) == 1, and glide64 only accepts
   it if the task's ucode region CRC-matches a known ucode. The helper sets both (a
   3072-byte code image summing to the F3DEX2 checksum). GLideN64 also needs
   the graphics identifier in the separate task data. If an old ROM renders in
   romdev but stays black elsewhere, rebuild with the latest helper and check
   whether the game overrides it. Use RSP HLE for the default 3D renderer.
   For games using the original flat-colour API, the build option
   `-DROMDEV_N64_LLE` selects the helper with an executable RSP program.
3. **You forgot `n64_flip()`** - the display list isn't submitted to the RSP until
   flip kicks the task. Confirm with `frame({op:'verify'})` (nearlyBlank).

## "frame({op:'verify'}) says nearlyBlank"

No GBI list reached glide64 - it's a display-list / OSTask problem (causes 1-2), not a
toolchain problem. The build is fine; the render path is the issue. The helper handles
all of this - diff your code against it.

## "Geometry is wrong / triangles inside-out / nothing where expected"

Check the winding first: a polygon is visible when its vertices run **clockwise on
screen** (a floor seen from above: far-left, far-right, near-right, near-left).
`n64_cull(0)` draws both sides while you find out. A polygon with any vertex further
than about 127 units from the camera is skipped (16-bit vertices in 1/256 units).

## "Surfaces shimmer where they touch / a shadow flickers"

Z-fighting: two polygons in the same plane. Draw the upper one with
`n64_layer(LAYER_DECAL)` (or `LAYER_SHADOW`), which selects the RDP decal mode, and go
back to `LAYER_OBJECT` after.

## "A half-transparent polygon hides what is behind it, or vanishes"

Blended polygons test the Z-buffer but do not write it, and they blend with what is
already drawn. Draw them AFTER the solid scene (`n64_blend(1)` ... `n64_blend(0)`),
and the HUD after that. Fog is not applied to blended polygons (the fog amount
travels in the vertex alpha).

## "The game runs at half or double speed"

`n64_flip()` waits `VI_PER_FRAME` vertical blanks (1, in `n64.c`). This core returns a
host frame at each buffer swap and each blank, so 1 gives 30 game frames a second.
If your loop skips `n64_flip()` on some frames, or an emulator counts only blanks,
the pace changes: measure with the `n64_frame` counter.

## "A libdragon / tiny3d ROM boots but shows nothing"

Expected on this core: those ROMs draw through their own RSP microcode, which a
high-level graphics plugin cannot interpret. `frame({op:'step'})` runs,
`frame({op:'screenshot'})` says "no frame produced yet". Not a fault in the ROM.

## "Build fails: 'relocation truncated to fit'"

Statics landed in `.sdata`/`.sbss` and the 16-bit GP-relative relocs overflowed. The
toolchain passes `-G0` to **both** cc1 and the assembler to force everything into
`.data`/`.bss`. If you're building outside `build()` with custom flags, add `-G0`
everywhere.

## "cpu({op:'read'}) / breakpoint / watch returns nothing"

These read core exports (`romdev_mips_regs_get`, `romdev_*break/watch`). On N64 they
ARE present (full parity). If they're missing, you're on a stale core - re-resolve via
`platform({op:'resolve', platform:'n64'})` and confirm the bundled core, don't debug
the tool.

## "disasm/decompile of a multi-function program returns junk addresses"

The MIPS RE works, but for absolute-addressed `jal` targets the analysis buffer's flat
offsets must line up with the VAs' low bits (rizin ignores `-B` on a raw buffer). N64
usually lands fine from codeStart=0x1000 post-IPL3; if a fixed-VA image misbehaves, see
the PS1 troubleshooting note on the rebase trick - same principle.

## "background({view:'renderState'}) returns N/A"

Correct - N64 is a 3D framebuffer machine with no 2D tile/sprite VDP for that op to
decode. Not a bug. Use `frame`/screenshot + `memory` to inspect the framebuffer.
