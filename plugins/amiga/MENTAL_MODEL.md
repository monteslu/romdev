# Amiga 500 PAL

Start with amiga/default. The disk boots directly into a freestanding supervisor program. Define int main(void) in C or export main in GNU 68000 assembly. C int is 16 bits, long and pointers are 32 bits. Avoid long division and libc. The linker places code, data and zeroed BSS in chip RAM at $40000 through $6bfff. The stack grows down from $70000. Reserve $30000 for the sample telemetry.

The 320×200 display uses four separate planes of 40 bytes per line with bit 7 on the left. The Copper reloads all plane pointers each display frame. Keep DMA data word aligned and in chip RAM. Use JOY1DAT for directions and active-low CIA A bit 7 for fire. Paula length counts words of signed 8-bit samples.

Use `cpu({op:"read"})` for PC, SP, D0–D7, A0–A7 and the status register. Read chip RAM via `memory({op:"read",region:"system_ram",offset:196608,length:16,inline:true})`. The five genre starters use arcade.h and expose eight big-endian words here. They are marker $A500, gameplay tick, X, Y, score, lives, mode (1 playing, 2 loss, 3 win) and fire. The puzzle uses X for cursor index and Y for the board bitset. Star Ferry has its own layout in TROUBLESHOOTING.md.

A cold preview runs 850 PAL frames by default. Use `build(game.testGameplay)` to boot and verify the starter's first action in one call. The five genre games wait for joystick input. To edit their look, change the 12-bit RGB palette and scene() in main.c. Keep the copy of arcade.h beside it. Its erase helper restores whole bytes, so erase all moving objects before redrawing any.
