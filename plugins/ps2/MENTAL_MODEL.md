# Experimental PlayStation 2 homebrew

Forking a starter installs the pinned plugin automatically. The romdev host supplies its MIPS compiler and linker. Build with the returned `build` arguments and export with `exportRom`.

Fork `ps2/prism` to start with Prism Relay. Use Left and Right to fly through twelve gold hoops. The cyan bar counts successful passes. Three misses end the flight. Press Cross (libretro B) to restart from either outcome.

Fork `ps2/default` for Orbit Run. Steer with Left and Right. Consecutive gold pickups award 10, 20, 30 and then 40 points each. The four lamps record the chain. A missed pickup or hull damage resets it. Rocks cost one shield. Press Cross (libretro B) after losing three shields to replay the same opening wave.

Use romdev's build, input and frame tools. This plugin builds freestanding C translation units for Play!'s R5900 CPU with little-endian EABI, 64-bit registers, 32-bit long and single precision. Startup sets the stack and calls main. There is no libc or PS2SDK startup. Only load trusted test ELFs built for this setup. Use a fresh load to clear memory.

## Five arcade templates

Use `ps2/platformer` to jump between islands and gather five sparks, `ps2/shmup` to defend a colony from falling comets, `ps2/racing` to race a ghost car, `ps2/sports` for table hockey, and `ps2/puzzle` for a three-board light puzzle. Move with the D-pad. Cross (romdev `b`) jumps, shoots, accelerates, serves or flips tiles respectively. Release and tap Cross after an ending to restart.

In these games, start with the small `main.c`. Change one rule or table at a time, rebuild and play. The shared `arcade.h` calls `reset`, `update` and `paint`. It owns PADMAN, GS sprites and shaded triangles, the 3×5 font, four SPU2 voices and vblank. Use `cue(1,x)` for a reward or `cue(0,x)` for damage.

Read little-endian 32-bit words from system RAM at 0x200000. Word 0 counts frames, word 4 reports play (0), victory (1) or defeat (0xffffffff), and word 5 counts active frames since first input. Words 1, 2, 3 and 6 are game-specific.

| Game | Word 1 | Word 2 | Word 3 | Word 6 |
| --- | --- | --- | --- | --- |
| Ember Peak | X | sparks | lives | foot Y |
| Comet Patrol | X | comets stopped | shields | cooldown |
| Amber Sprint | X | distance | speed | bend + 256 |
| Frost Rally | X | points | rival points | puck Y |
| Ion Garden | cell index | boards cleared | moves left | lit cell bits |

## Project files

Keep `main.c` at the root. Put helper functions in sibling C files, with declarations in headers such as `#include "flight.h"`. Use `build({output:"project", platform:"ps2", path:"/absolute/game", outputPath:"/absolute/game.elf"})`. The plugin compiles each top-level C file separately and links one ELF with one startup routine. Define `main` once. A test file with another entry point can be omitted with `exclude:["test.c"]`. For in-memory builds use `sources` for C files and `includes` for headers. The linked code, data and BSS must fit between 0x100000 and the reserved region at 0x200000.

## Video

Orbit Run uploads a 128×96 image through the GIF FIFO. Prism Relay uploads a 64×64 texture once, projects 3D vertices on the EE and issues GS register writes through GIF packed A+D packets. Its setup, upload, shaded and roadway functions demonstrate the supported commands.

Play! decodes GIF packets. The plugin's software GS backend draws into the same GS RAM used for transfers. It reads PSMCT32 at base zero on vertical blank. The initial width is 128. Drawing with FRAME_1.FBW of 2 or 5 selects 128×96 or 320×240 respectively. Keep FBMSK zero. Set PRMODECONT to 1, SCISSOR_1 and XYOFFSET_1 before drawing. Supply RGBAQ and XYZ2 using 12.4 fixed-point screen coordinates.

Use context 1, solid sprites or independent triangles. Triangles support flat or Gouraud color and optional PSMCT32 textures with fixed 10.4 UV, nearest repeat sampling and RGB modulation. Use 128 in each RGB channel for neutral texture color. Draw far objects first and keep Z positive. Subdivide large surfaces to reduce affine texture distortion. Depth tests, perspective-correct mapping, fog, blending, textured sprites and general GS support are unavailable.

## Input and state

The bridge opens PADMAN port 0 at EE address 0x200100. Read the active-low digital bytes at 0x20014a and 0x20014b. Orbit and Prism expose their frame tick and player X at 0x200000 and 0x200004. Orbit reports score, hull and chain at 0x200008, 0x20000c and 0x200010. Prism adds 32 to X and exposes its score and shields at 0x200008 and 0x20000c.

## Sound

Orbit Run uses two voices for bass and melody and a third for panned pickups and damage. Prism Relay controls four voices through a plugin-specific high-level IOP service. Play!'s SPU2 decodes ADPCM, changes pitch, applies ADSR and mixes stereo. The bridge checks a volatile array of 32-bit EE words at 0x200200 once per vertical blank.

- Initialize words 20–35 with one 16-byte ADPCM block per voice. Each block loops its 28 samples. The service copies these blocks once per load and forces the loop flags.
- For voice i from 0 to 3, start at word 4 + 4i. Write 14-bit pitch, packed volume (14-bit left in the low half and right in the high half), packed ADSR1 and ADSR2, then a reserved word.
- Write 0x32555053 to word 0 when ready. Words 1 and 2 request key-on and key-off via one bit per voice. The service clears both after consuming them. Word 3 is reserved.

This mailbox is specific to the plugin. Real consoles need an IOP driver. Save states, discs and general PS2 compatibility are unavailable.
