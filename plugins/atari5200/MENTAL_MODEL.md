# Atari 5200

Start with an `atari5200` example. Edit the game's `.s` file for mechanics. The shared `arcade.inc` kernel handles startup, display, input, audio and restart. The game supplies `update` and `draw`. The generated `scenery.inc` contains run-length encoded pairs of count and packed pixel byte followed by a zero count.

## Boot and memory

The default ca65 build emits a flat 32 KiB cartridge at $4000–$BFFF. CODE and RODATA are ROM. BSS starts at $0400, and ZEROPAGE uses $80–$FF. Initialize RAM yourself. Place the following footer once per cartridge. The starters already supply it.

```asm
.segment "FOOTER"
.res 21,$ff
.byte $ff
.word start
```

This puts the diagnostic marker at $BFFD and the entry address at $BFFE. The emulator uses internal Altirra firmware. For a 512 KiB Super Cart use a custom linkerConfig with sixteen concatenated 32 KiB banks. Put the reset code and footer in the last bank. Switch from RAM by reading $BFC0 + (bank & 12) and then $BFD0 + ((bank & 3) * 4). Each access changes the whole cartridge window. Accessing $BFE0–$BFFF selects the final bank again.

## Drawing and timing

ANTIC reads a display list at the address in $D402/$D403. The starters use mode $0E, 160×192 pixels and four colors. Each byte contains four two-bit pixels, leftmost in the high bits. Each 96-row half occupies 3840 bytes. A second load-memory-scan at $3000 avoids crossing the $2000 page's 4 KiB boundary. Preserve the gap at $2F00–$2FFF. GTIA players use $1400–$17FF. The sprite macro erases the old rows before writing the new silhouette. Synchronize with VCOUNT at $D40B.

## Controls and tests

The D-pad drives POKEY POT0/POT1. Read them at $E800/$E801, then write POTGO at $E80B for the next poll. The kernel converts each axis to −1, 0 or 1. RetroPad A maps to Fire 1 on active-low GTIA trigger $C010. B maps to Fire 2. Writes to $E800/$E801 control POKEY channel 1 frequency and distortion/volume.

Move or press A to start. Release and press A after winning or losing to restart. Inspect system_ram at $80 for x, y, score, lives, mode, tick, fire, press, dx and dy. Mode 1 means play, 2 loss and 3 victory. The game-specific variables start at $A0. Read the CPU registers to check boot and observe where the game is waiting.
