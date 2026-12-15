/* ── gba_hello.c - Game Boy Advance libgba starter ──────────────────
 *
 * Idiomatic GBA C against the devkitPro libgba SDK - same shape every
 * published devkitARM tutorial uses. Mode 3 (240×160 bitmap) framebuffer:
 * move a little survey craft over a sunset skyline with the d-pad.
 *
 * Build via romdev:
 *   build({ output: "rom", platform:"gba", language:"c", runtime:"libgba",
 *                source: <this file>})
 *
 * NOTE: the DEFAULT GBA runtime is libtonc (use `tonc_hello.c` instead
 * for the Tonc-tutorial-aligned starter). This file is the libgba
 * opt-in path - pass `runtime: "libgba"` to use it.
 *
 * The bundled libgba runtime gives you:
 *   - <gba.h>     umbrella header - pulls in every other libgba header
 *   - REG_DISPCNT, MODE_3, BG2_ON, etc.   display registers + flags
 *   - MODE3_FB[]                          framebuffer at 0x06000000
 *   - RGB5(r,g,b)                         pack a 15-bit color
 *   - SPRITE_GFX / OAM / BG_PALETTE       sprite + BG memory regions
 *   - REG_KEYINPUT, KEY_A/B/L/R/SELECT/START etc.   input
 *   - dmaCopy, dmaFill                    BIOS DMA helpers
 *   - irqInit, irqEnable                  interrupt table setup
 *   - VBlankIntrWait()                    frame heartbeat (REQUIRES irq)
 *
 * NOTE: IRQ INIT IS REQUIRED. VBlankIntrWait() is a BIOS function that
 *    halts the CPU until a vblank IRQ fires. Without irqInit() +
 *    irqEnable(IRQ_VBLANK) the BIOS halts forever - ROM appears to
 *    load but freezes on frame 1. Single most common GBA gotcha.
 *
 * NOTE: iprintf-style stdio (console.c) is NOT bundled - see
 *    TROUBLESHOOTING.md for workarounds. The libtonc default runtime
 *    provides TTE which sidesteps the issue entirely.
 */

#include <gba.h>

#define SCR_W 240
#define SCR_H 160
#define BOX   16          /* movable box size in pixels */

/* Fill a solid rectangle in the Mode-3 framebuffer. */
static void fill_rect(int x, int y, int w, int h, u16 color) {
    int yy, xx;
    for (yy = y; yy < y + h; yy++)
        for (xx = x; xx < x + w; xx++)
            MODE3_FB[yy][xx] = color;
}

/* Mode 3 has one framebuffer. Keep a copy of the static skyline in
 * EWRAM so only the 16x16 region under the craft needs restoring. */
static u16 sky[SCR_H][SCR_W] __attribute__((section(".ewram")));
static void draw_city(void) {
    for (int y = 0; y < SCR_H; ++y) {
        for (int x = 0; x < SCR_W; ++x) {
            int dx = x-169, dy = y-76;
            u16 c = RGB5(4+y/6, 5+y/12, 17+y/16);
            if (dx*dx+dy*dy < 31*31) c = RGB5(31,28,16);
            if (y > 94 + (x/18*13)%31) c = RGB5(11,8,17);
            if (y > 114 + (x/11*7)%25)
                c = (x%11 < 7 && x%3 && y%5 == 0) ? RGB5(30,19,7) : RGB5(4,3,9);
            sky[y][x] = MODE3_FB[y][x] = c;
        }
    }
}

int main(void) {
    int x = (SCR_W - BOX) / 2;
    int y = (SCR_H - BOX) / 2;

    /* MODE_3: 240×160 framebuffer, 15-bit color, BG2 = the framebuffer. */
    REG_DISPCNT = MODE_3 | BG2_ON;

    /* IRQ table - REQUIRED for VBlankIntrWait() to function. */
    irqInit();
    irqEnable(IRQ_VBLANK);

    draw_city();
    REG_SOUNDCNT_X = 0x80;
    REG_SOUNDCNT_H = 2;
    REG_SOUNDCNT_L = 0x2277;
    unsigned frame = 0;
    while (1) {
        VBlankIntrWait();
        for (int j = y; j < y+BOX; ++j)
            for (int i = x; i < x+BOX; ++i) MODE3_FB[j][i] = sky[j][i];
        if (!(frame++ & 15)) {
            static const u16 loop[8] = {1452,1651,1714,1750,1860,1750,1651,1548};
            REG_SOUND2CNT_L = 0x724A;
            REG_SOUND2CNT_H = 0xC000 | loop[(frame>>4)&7];
        }

        /* Read d-pad. REG_KEYINPUT is active-LOW (bit clear = pressed).
         * Invert + mask to get "is pressed" semantics. */
        u16 keys = ~REG_KEYINPUT & 0x3FF;
        if ((keys & KEY_LEFT)  && x > 0)            x -= 2;
        if ((keys & KEY_RIGHT) && x < SCR_W - BOX)  x += 2;
        if ((keys & KEY_UP)    && y > 0)            y -= 2;
        if ((keys & KEY_DOWN)  && y < SCR_H - BOX)  y += 2;

        fill_rect(x+4, y+2, 8, 4, RGB5(17,30,31));
        fill_rect(x+2, y+6, 12, 2, RGB5(31,31,31));
        fill_rect(x, y+8, BOX, 3, RGB5(9,14,27));
        fill_rect(x+4, y+11, 8, 2+(frame&1), RGB5(31,19,2));
    }
    return 0;
}
