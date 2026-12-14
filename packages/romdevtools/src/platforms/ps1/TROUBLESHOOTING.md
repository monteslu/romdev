# PlayStation (PS1) - troubleshooting

Read `platform({op:'doc', platform:'ps1', name:'mental_model'})` first - PS1 renders
by issuing **GPU primitives (GP0)** on the hardware renderer, not by writing a CPU
framebuffer.

## "Whatever I build, I see a spinning teal cube"

That is the **OpenBIOS shell**, not your program: the core never started your PS-EXE.
Tell-tales: the frame is 640x478 (your program would be 320x240), `cpu({op:'read'})`
shows a PC in `0x8003xxxx`, and `memory({op:'read', region:'system_ram',
offset:65536})` is all zero (nothing was loaded at `0x80010000`).

Cause: the core package was built without romdev's OpenBIOS shell hook (see "Booting" in
the mental model). Fix: rebuild the core with `scripts/build-beetle-psx-hw.sh` (it applies
`patches/beetle-psx-exe-openbios-shell-hook.patch`) and restart the server. Nothing in
your source can fix it.

## "The program hangs at boot (black 320x240 frame, PC stuck in a small loop)"

A busy-wait on a hardware flag that never sets on this core. The two we hit: waiting on
`SIO_STAT` bit 2 for "transmit ready" (use bit 0), and waiting for a received pad byte
before ever reading `SIO_DATA` (read it once first to arm the receiver). Put a timeout
on every hardware wait, as `psx.c` does.

## "The game runs in slow motion / the frame rate dropped"

Too many polygons: the frame no longer fits two vertical blanks. Budget about 350 to
400 quads a frame (a lit box is about 2.5). Read `psx_frame` over a known number of
host frames to measure: 30 per 60 host frames is full speed. Draw fewer far rows, use
longer tiles in the distance, or lean on fog and a nearer far distance.

## "A floor covers the thing standing on it / a decal vanishes"

The painter sort, not a bug: polygons are ordered by average depth. Mark floors
`psx_layer(LAYER_GROUND)`, things painted on them `LAYER_DECAL`, blob shadows
`LAYER_SHADOW`, and keep single floor polygons small. Two polygons at the same depth
draw in reverse call order.

## "ROM builds + boots but the screen is BLACK"

1. **You're trying to write a raw framebuffer.** PS1's renderer is the hardware GPU
   (`beetle_psx_hw`, `hwRender:true`) - it rasterizes the **GP0 command stream**, not
   a CPU-written framebuffer. Draw with GPU primitives (the bundled `psx.c` emits
   them); a CPU memset of "VRAM" won't show.
2. **You never set the display area / drawing environment.** GP1 sets the display
   mode + display start; GP0 `0xE1..0xE6` set the drawing area/offset. Without a valid
   draw env + display env the GPU has nowhere to put pixels. The helper lib's
   `gpu_init` does this - call it before drawing.
3. **Nothing was actually submitted to GP0.** Confirm with `frame({op:'verify'})`
   (nearlyBlank) + check you're writing the GP0 port (`0x1F80_1810`) / running a DMA
   to it, not just touching VRAM.

## "Rectangles stretch to the edge of the screen / primitives are garbage"

`GP0 0x60` (and the rect family) is a **variable-size rectangle**: 3 words = color,
top-left corner, size. If you feed it 4 polygon vertices it reads corner+size+garbage
and stretches. Use the **triangle** family (`0x20`/`0x24`/`0x28`/`0x2C`) for polys and
the **rect** family (`0x60`/`0x64`/`0x68`/`0x6C`) for rects. Match the command to the
primitive and word count.

## "Geometry is wrong / inside-out / clipped"

Check the winding first: a polygon is visible when its vertices run **clockwise on
screen** (a floor seen from above: far-left, far-right, near-right, near-left).
`psx_cull(0)` draws both sides while you find out. The GPU also silently drops any
polygon wider than 1023 or taller than 511 pixels; the lib clips those on its software
path, but if you emit GP0 packets yourself you must keep them inside that. World
coordinates must stay within about 127 units of the camera (the GTE vertex is 16 bits
in 1/256 units).

## "disasm/decompile of a multi-function program returns junk (fcn.00000000)"

Known rizin trap: for **absolute-addressed `jal`** (PS1 `jal 0x80010518`), rizin
ignores `-B` on a raw `malloc://` buffer and addresses flat from 0, so cross-function
discovery dangles outside the image. romdev fixes this by left-padding `.text` so the
flat offset == the VA's low 20 bits, seeding analysis there, and rebasing the high bits
back - so reported addresses are real VAs. If you see a lone `fcn.00000000`, you're on
a path that bypassed the rebase; build a **multi-function** program to exercise it (a
single-instruction smoke test hides this).

## "breakpoint / watch return N/A"

`cpu({op:'read'})` and `audioDebug({op:'inspect', chip:'spu'})` ARE wired on PS1 (the
core exports `romdev_mips_regs_get` + `romdev_spu_get`). `breakpoint`/`watch` are not
yet - those need interpreter-step + memory-path hooks patched into beetle (cpu({op:'read'})/
audioDebug are plain reads). Use `cpu`/`audioDebug` + `memory` + `disasm`/`decompile`
meanwhile.

## "background({view:'renderState'}) returns N/A"

Correct - PS1 is a 3D GPU machine with no 2D tile/sprite VDP for that op. Not a bug.
