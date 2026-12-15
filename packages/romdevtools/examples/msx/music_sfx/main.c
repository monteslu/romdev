/* MSX music_sfx - AY-3-8910 PSG melody + trigger-fired sound effect.
 *
 * WHAT IT DOES
 *   - Channel A plays a looping 32-step melody (~0.2 s per note).
 *   - Channel B plays a soft bass note under the melody (harmony).
 *   - Pressing the joystick TRIGGER (button A / port-1 fire) fires a quick
 *     descending "blip" SFX on channel C.
 *   - On-screen state is shown with sprites: a row of eight "beat" sprites
 *     lights the one matching the current melody step (a tiny step sequencer,
 *     split across two rows so the VDP's 4-sprites-per-scanline limit doesn't
 *     drop any), and a big 16x16 indicator sprite turns RED while the trigger
 *     is held (white when idle).
 *
 * WHY SPRITES (not text): screen 2's font isn't loaded by INIGRP, so the most
 * reliable "visible state" on a fresh graphic screen is sprites, which the VDP
 * draws from the sprite tables with no font upload. The big indicator uses the
 * VDP's 16x16 magnified sprite mode (R1 bits 0-1) so it's impossible to miss.
 *
 * KEY APIS (from msx_hw.h / msx_vdp.c, all direct-port, no fragile asm):
 *   msx_psg_tone(chan, period, vol)  - play a square tone on PSG chan 0/1/2
 *   msx_psg_off(chan)                - silence a channel
 *   gttrig(1)                        - BIOS GTTRIG: bit7 set = trigger pressed
 *   msx_set_sprite / msx_clear_sprites / msx_vblank_wait
 *
 * AY period for a note = clock(1789772.5) / (16 * freq). period 0 = silent.
 *
 * BUILD: link msx_vdp.c + msx_crt0.s (sources) + msx_hw.h (includes),
 *        crt0 ".module empty\n", sourceName "main.c".
 */
#include "msx_hw.h"

/* --- melody (channel A) ------------------------------------------------- */
#define NOTE_C4 426
#define NOTE_D4 379
#define NOTE_E4 338
#define NOTE_G4 284
#define NOTE_A4 253
#define NOTE_C5 213
#define REST    0

#define MELODY_LEN 8
/* Four phrases. Each phrase lights the same eight lamps. */
static const uint16_t melody[32] = {
    339,285,254,0,214,254,285,381,
    427,339,285,0,254,214,191,0,
    320,254,214,254,320,285,339,381,
    285,226,191,214,254,285,381,0
};
static const uint16_t bass[8] = {855,570,509,679,640,855,570,762};
#define NOTE_FRAMES 12

/* In 16x16 mode each marker needs four aligned patterns. */
static const uint8_t lamp[32] = {
    0,0,31,63,112,103,111,111, 111,111,103,112,63,31,0,0,
    0,0,248,252,14,230,246,246, 246,246,230,14,252,248,0,0
};
/* Patterns 4..7: a 16x16 ring used as the big trigger indicator. A 16x16 MSX
 * sprite is four 8x8 patterns laid out TL,BL,TR,BR (column-major). */
static const unsigned char RING16[32] = {
    /* pattern 1 = top-left quadrant */
    0x03, 0x0C, 0x10, 0x20, 0x40, 0x40, 0x80, 0x80,
    /* pattern 2 = bottom-left quadrant */
    0x80, 0x80, 0x40, 0x40, 0x20, 0x10, 0x0C, 0x03,
    /* pattern 3 = top-right quadrant */
    0xC0, 0x30, 0x08, 0x04, 0x02, 0x02, 0x01, 0x01,
    /* pattern 4 = bottom-right quadrant */
    0x01, 0x01, 0x02, 0x02, 0x04, 0x08, 0x30, 0xC0
};

/* Sprite planes:
 *   0      = big 16x16 trigger indicator
 *   1..8   = the eight small beat markers (step sequencer)            */
#define PLANE_INDICATOR 0
#define PLANE_BEAT0     1

/* MSX sprite colours (fixed TMS9918 palette): 15=white, 8=red, 4=blue,
 * 11=light yellow, 14=gray. */
#define COL_WHITE  15
#define COL_RED     8
#define COL_GREEN   3
#define COL_GRAY   14
#define COL_YELLOW 11

/* Beat-marker placement. The TMS9918/V9938 only draws 4 sprites per scanline;
 * with all eight on one row the 5th-8th would vanish. So we stagger them into
 * two rows of four (even index -> top row, odd -> bottom row), and within each
 * row spread them out horizontally. */
#define BEAT_X(i) ((unsigned char)(72 + ((i) >> 1) * 28))
#define BEAT_Y(i) ((unsigned char)(((i) & 1) ? 122 : 103))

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
    unsigned char step = 0;      /* phrase position 0..31 */
    unsigned char ticks = 0;     /* frames elapsed on the current note */
    unsigned int  sfx = 0;       /* sfx period; 0 = not playing       */
    unsigned char trig, prev_trig = 0;
    unsigned char i;

    msx_set_screen2();           /* 256x192 graphic mode, display on  */
    msx_clear_sprites();

    /* Enable 16x16 sprites (R1 bit1 = size 16x16). Keep display on (bit6) and
     * the standard mode bits INIGRP set; just OR in the size bit. R1 after
     * INIGRP is 0x60 -> 0x62 selects 16x16 unmagnified sprites. */
    msx_wrtvdp(1, 0x62);

    draw_sky();
    msx_vram_write(VRAM_SPRPAT, lamp, 32);
    msx_vram_write(VRAM_SPRPAT + 4 * 8, RING16, 32);

    for (i = 0; i < MELODY_LEN; i++) {
        msx_set_sprite((unsigned char)(PLANE_BEAT0 + i),
                       BEAT_X(i), BEAT_Y(i),
                       0, COL_GRAY);
    }

    for (;;) {
        /* --- melody (chan A) + bass (chan B): advance every NOTE_FRAMES --- */
        if (ticks == 0) {
            if (melody[step] == REST) msx_psg_off(0);
            else                      msx_psg_tone(0, melody[step], 13);
            msx_psg_tone(1, bass[step >> 2], 7);   /* quiet bass */

            /* light the current beat (yellow), dim the rest (gray) */
            for (i = 0; i < MELODY_LEN; i++) {
                msx_set_sprite((unsigned char)(PLANE_BEAT0 + i),
                               BEAT_X(i), BEAT_Y(i),
                               0,
                               (i == (step & 7)) ? COL_YELLOW : COL_GRAY);
            }
            step = (unsigned char)((step + 1) & 31);
        }
        if (++ticks == 9) msx_psg_off(0);
        if (ticks >= NOTE_FRAMES) ticks = 0;

        /* --- SFX (chan C): fire a descending blip on the trigger PRESS edge --- */
        trig = gttrig(1);                       /* bit7 set = pressed */
        if ((trig & 0x80) && !(prev_trig & 0x80)) {
            sfx = 120;                          /* start high, slide down */
        }
        prev_trig = trig;
        if (sfx) {
            msx_psg_tone(2, sfx, 14);
            sfx += 40;                          /* period grows -> pitch falls */
            if (sfx > 800) { sfx = 0; msx_psg_off(2); }
        }

        /* --- big indicator sprite: RED while trigger held, else WHITE --- */
        msx_set_sprite(PLANE_INDICATOR, 120, (unsigned char)(64 + ticks), 4 /*RING16*/,
                       (unsigned char)((trig & 0x80) ? COL_RED : COL_WHITE));

        msx_vblank_wait();
    }
}
