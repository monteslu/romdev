/*
 * sgdk_hello.c - minimum SGDK starter for Sega Genesis C.
 *
 * Demonstrates the canonical SGDK game-loop shape:
 *   - main(bool hard) is the entry point (called from SGDK's sega.s crt0)
 *   - VDP_drawText writes ASCII into the default font region
 *   - SYS_doVBlankProcess is SGDK's frame heartbeat - drives DMA queue
 *     flushing, sprite engine updates, joypad reads, sound driver tick
 *
 * Extend from here:
 *   - SPR_init() then SPR_addSprite() for sprite work
 *   - PAL_setColors() for palette uploads
 *   - JOY_readJoypad(JOY_1) for input
 *   - XGM2_startPlay() for music
 *
 * SGDK's full API surface lives in include/genesis.h and the per-module
 * headers (vdp.h, joy.h, sprite_eng.h, sound.h, etc.). The headers are
 * shipped alongside this file - your project is self-contained and can
 * rebuild on any machine with m68k-elf-gcc installed.
 */

#include <genesis.h>

#include "arcade.h"

int main(bool hard) {
    /* Boot info: hard == TRUE on power-on, FALSE on soft reset (we
     * could re-init differently in each case; this minimum starter
     * treats them identically). */
    (void)hard;

    /* A scrolling starfield beneath a fixed title. The helper in
     * arcade.h uploads the art once and leaves plane A for text. */
    space_init();
    marquee(BG_A, "HELLO GENESIS", 8, 0xEE8, 0xE82, 0xA24);
    VDP_drawText("HELLO SEGA GENESIS", 11, 14);
    VDP_drawText("D-PAD STEERS THE STARS", 9, 18);
    VDP_drawText("A B C PLAY NOTES", 12, 20);

    music_start(9, "30506050502010503050605070302010");
    u16 previous = 0, scroll = 0;
    s16 speed = 1;

    /* Game loop. SYS_doVBlankProcess blocks until vblank, then runs
     * SGDK's per-frame housekeeping. */
    while (TRUE) {
        u16 pad = JOY_readJoypad(JOY_1);
        u16 pressed = pad & ~previous;
        previous = pad;
        if (pad & BUTTON_UP) speed = -2;
        if (pad & BUTTON_DOWN) speed = 2;
        if (pressed & BUTTON_A) chime(587, 12);
        if (pressed & BUTTON_B) chime(698, 12);
        if (pressed & BUTTON_C) chime(880, 12);
        scroll += speed;
        VDP_setVerticalScroll(BG_B, -(s16)(scroll & 255));
        music_frame();
        SYS_doVBlankProcess();
    }
    return 0;
}
