/* MSX sprite_move - a joystick-controlled sprite over a screen-2 TILED background.
 *
 * A night skyline fills the screen-2 name table,
 * and a 16x16 sprite (four 8x8 cells, VDP "size 1 = 16x16") moves over it with the
 * joystick. The sprite clamps to the visible area. This is the minimal
 * "draw a real tiled background + read input + move a sprite" loop every action
 * game starts from.
 *
 * Why a 16x16 sprite: screen-2 sprites default to 8x8; we set VDP R1 bit 1 (SI)
 * to get 16x16, whose pattern is four 8x8 quadrants stored as 32 consecutive
 * bytes (top-left col, bottom-left col, top-right col, bottom-right col).
 *
 * Build: buildForPlatform({ platform:"msx",
 *   sources:{ "main.c":..., "msx_vdp.c":..., "msx_crt0.s":... },
 *   includes:{ "msx_hw.h":... }, crt0:".module empty\n", sourceName:"main.c" })
 */
#include "msx_hw.h"

/* Top-left, bottom-left, top-right, bottom-right quadrants. */
static const uint8_t rocket[32] = {
    0,1,1,3,3,7,7,7, 23,55,127,124,115,67,2,4,
    0,128,128,192,192,224,224,224, 232,236,254,62,206,194,64,32
};

/* Screen 2 stores each pattern in three banks. Slots 16..20 are free
 * even in the score demo. A tile can change ink on each pixel row. */
static void draw_sky(void) {
    static const uint8_t art[5][8] = {
        {0,0,0,0,0,0,0,0},
        {0,0,0x10,0x38,0x10,0,0,0},
        {0,0,0x18,0x3C,0x7E,0xFF,0xFF,0xFF},
        {0xFF,0xCC,0xCC,0xFF,0xFF,0x33,0x33,0xFF},
        {0xFF,0xFF,0x81,0xBD,0x81,0xFF,0xFF,0xFF}
    };
    static const uint8_t colors[5][8] = {
        {0x11,0x11,0x11,0x11,0x11,0x11,0x11,0x11},
        {0x11,0x11,0x51,0x71,0x51,0x11,0x11,0x11},
        {0x11,0x11,0x41,0x41,0x41,0x41,0x41,0x41},
        {0x41,0x45,0x45,0x41,0x41,0x41,0x41,0x41},
        {0x71,0x51,0x41,0x45,0x41,0x51,0x41,0x11}
    };
    uint8_t x, y, line[32];
    for (y = 0; y < 3; y++) {
        uint16_t offset = ((uint16_t)y << 11) + 16*8;
        msx_vram_write(VRAM_PATTERN + offset, art[0], sizeof(art));
        msx_vram_write(VRAM_COLOR + offset, colors[0], sizeof(colors));
    }
    for (y = 0; y < 24; ++y) {
        for (x = 0; x < 32; ++x) {
            uint8_t roof = 18 + ((x*7 + (x >> 2)) & 3);
            line[x] = ((x*5 + y*7) & 15) ? 16 : 17;
            if (y == roof) line[x] = 18;
            if (y > roof) line[x] = 19;
            if (y == 21) line[x] = 20;
        }
        msx_vram_write(VRAM_NAME + y*32, line, 32);
    }
}

void main(void) {
    unsigned char px = 120, py = 88;   /* sprite top-left position */
    unsigned char dir, held = 0, gate = 0;

    msx_set_screen2();                 /* 256x192 graphic mode, display on */
    msx_clear_sprites();

    /* Switch sprites to 16x16 (VDP R1: keep display-on bit 6 + 16K bit 7 that
     * INIGRP set, add bit 1 = size 16x16). INIGRP leaves R1 = 0xE2 on MSX2;
     * 0xE2 | 0x02 = 0xE2 already has size; set explicitly to be safe. */
    msx_wrtvdp(1, 0xE2);               /* 0x40 disp-on | 0x80 16K | 0x02 16x16 */

    msx_vram_write(VRAM_SPRPAT, rocket, 32);  /* 16x16 sprite, pattern #0 */
    draw_sky();

    for (;;) {
        /* Port 1 = the joystick port (port 0 is the keyboard cursor, which an
         * emulator's gamepad does NOT drive). 0=center, 1-8 clockwise from up. */
        dir = msx_read_joystick(1);
        if (dir == 8 || dir == 1 || dir == 2) { if (py > 2)   py -= 2; }
        if (dir == 4 || dir == 5 || dir == 6) { if (py < 174) py += 2; }
        if (dir == 6 || dir == 7 || dir == 8) { if (px > 2)   px -= 2; }
        if (dir == 2 || dir == 3 || dir == 4) { if (px < 238) px += 2; }

        /* Plane 0, pattern 0, colour 15 = white. (16x16 sprite uses pattern *4
         * indices internally; pattern #0 maps to the 32-byte block we uploaded.) */
        if (gate && !--gate) msx_psg_off(0);
        if (gttrig(1)) {
            if (!held) {
                msx_psg_tone(0, 220 + (uint16_t)py, 11);
                gate = 10;
            }
            held = 1;
        } else held = 0;
        msx_set_sprite(0, px, py, 0, held ? 10 : 15);

        msx_vblank_wait();
    }
}
