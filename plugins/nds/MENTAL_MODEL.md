# Nintendo DS direct boot
Build freestanding ARM9 C in main.c with int main(void). The plugin links a second ARM7 program for the touch controller. Use the existing romdev build and play tools. No SDK, vendor logo or BIOS dump needed. No libc, libnds, division helpers, filesystem or commercial boot support.

## Pick a starting point

Fork `nds/platformer` for Cloudbound (jump between islands), `nds/shmup` for Nova Wasp (dual-screen shooter), `nds/racing` for Jet Mile (lane changes), `nds/sports` for Reef Rally (paddle physics) or `nds/puzzle` for Halo Grid (logic puzzle). The original catch game is `nds/default`.

Edit the constants and gameplay in main.c. Keep arcade.h alongside main.c and build the whole directory. The shared header maps both screens to a continuous 256 by 384 canvas. The lower screen starts at y=192. The pen coordinates tx and ty are already in canvas space. Call freeze() once after painting the scenery. Box fills with color zero restore that scenery. Call frame() to wait for VBlank and refresh held keys, edge presses and pen state. The theme number selects a skyline and ARM7 melody via 0x023b0008. Cue 3 is a jump or shot and 4 is success.

## Project files

Keep `main.c` at the project root. Place additional ARM9 functions in sibling C files, for example `score.c`, and include their declarations with `#include "score.h"`. Build the directory with `build({output:"project", platform:"nds", path:"/absolute/game", outputPath:"/absolute/star.nds"})`. Each top-level C file is compiled separately. Use `exclude:["test.c"]` to leave a test program out. For an in-memory build, use `sources` for C files and `includes` for headers.

The exact filename `arm7.c` is reserved for a replacement ARM7 program with its own `int main(void)`. Omit it to use the bundled stylus and sound service. An override replaces both services and can use shared header declarations. The plugin links ARM9 at 0x02000000 below 0x023b0000 and ARM7 at 0x03800000 below 0x0380e000. Keep shared data outside both images. The stock ARM7 service reads a sound request from 0x023b0004 (1 for a catch, 2 for a miss), clears it and plays the cue.

## Displays and input

Starfall uses two 256×192 direct-color BG3 bitmaps at 0x06000000 and 0x06200000. Bit 15 makes a pixel opaque. Wait for VCOUNT 192 before updating. KEYINPUT at 0x04000130 is active low. For stylus use input({op:"pointer",x:80,y:100,left:true}) in bottom-screen pixels, then release with active:false at the same position. ARM7 writes bit 31 for contact and x | (y << 8) at 0x023b0000.

Steer with Left and Right or touch the lower screen. The upper-left display counts catches, with three small lamps showing the streak. A fourth consecutive catch restores a missing shield and speeds up the next star. Missing resets the streak and costs a shield. Press Start or A to retry from the same opening after losing all three shields.

For a repeatable input test, leave the ship centered for the first catch. The next four targets are x = 76, 136, 24 and 108. The initial 320-pixel descent takes 107 updates. Use the score digits to confirm the catch before moving to the next position.
