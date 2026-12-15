#ifndef ARCADE_H
#define ARCADE_H

#include <genesis.h>
#include "genesis_sfx.h"

/* PSG tracker. A pattern is 16 sixteenth notes, each digit a degree of
 * the current chord. Zero rests. Edit either half of the 2-bar hook.
 * Bass = channel 1, lead = 2, hats = noise. Channel 0 is always free for
 * effects. sfx_noise can interrupt the hats without cutting a note. */
static u8 beat, pulse, tempo;
static const char *hook;
static const u16 chords[4][8] = {
    {147,294,349,440,523,587,698,880}, /* Dm7 */
    {174,349,440,523,659,698,880,1047}, /* Fmaj7 */
    {131,262,330,392,494,523,659,784}, /* Cmaj7 */
    {196,392,466,587,698,784,932,1175} /* Gm7 */
};

static inline void music_start(u8 frames, const char *notes) {
    sfx_init();
    sfx_music(0);
    hook = notes;
    tempo = frames;
    beat = pulse = 0;
}

static inline void music_frame(void) {
    static const u8 changes[8] = {0,1,2,3,0,1,3,2};
    const u16 *chord = chords[changes[beat >> 4]];
    u8 step = beat & 15;
    sfx_update();
    if (!pulse) {
        u8 note = hook[beat & 31] - '0';
        if (note) {
            PSG_setFrequency(2, chord[note]);
            PSG_setEnvelope(2, 7);
        }
        if ((0x4949 >> step) & 1) {
            PSG_setFrequency(1, chord[step == 3 || step == 11 ? 1 : 0]);
            PSG_setEnvelope(1, 6);
        }
        if ((step & 3) == 2 || step == 15) {
            sfx_noise(2);
            PSG_setEnvelope(3, step == 15 ? 13 : 11);
        }
    } else if (pulse == 2) {
        if (hook[beat & 31] != '0') PSG_setEnvelope(2, 10);
        if ((0x4949 >> step) & 1) PSG_setEnvelope(1, 9);
    }
    if (++pulse == tempo) {
        PSG_setEnvelope(2, 15);
        PSG_setEnvelope(1, 15);
        pulse = 0;
        beat = (beat + 1) & 127;
    }
}

static inline void chime(u16 hz, u8 frames) {
    sfx_tone(0, hz, frames);
    PSG_setEnvelope(0, 6);
}

static inline void impact(u8 frames) {
    sfx_noise(frames);
    PSG_setEnvelope(3, 5);
}

/* Display lettering. Each row is a 5-bit mask. Scale to 2x3 pixels,
 * shear at the baseline and add a two-pixel shadow. Reserve PAL0 slots
 * 9..14 and 96 patterns starting at TILE_USER_INDEX+64 (16 letters). */
static const u8 letters[][7] = {
    {14,17,17,31,17,17,17},{30,17,17,30,17,17,30},
    {15,16,16,16,16,16,15},{30,17,17,17,17,17,30},
    {31,16,16,30,16,16,31},{31,16,16,30,16,16,16},
    {15,16,16,23,17,17,15},{17,17,17,31,17,17,17},
    {31,4,4,4,4,4,31},{7,2,2,2,2,18,12},
    {17,18,20,24,20,18,17},{16,16,16,16,16,16,31},
    {17,27,21,21,17,17,17},{17,25,25,21,19,19,17},
    {14,17,17,17,17,17,14},{30,17,17,30,16,16,16},
    {14,17,17,17,21,18,13},{30,17,17,30,20,18,17},
    {15,16,16,14,1,1,30},{31,4,4,4,4,4,4},
    {17,17,17,17,17,17,14},{17,17,17,17,17,10,4},
    {17,17,17,21,21,21,10},{17,17,10,4,10,17,17},
    {17,17,10,4,4,4,4},{31,1,2,4,8,16,31},
    {14,17,19,21,25,17,14},{4,12,4,4,4,4,14},
    {30,1,1,14,16,16,31},{30,1,1,14,1,1,30},
    {2,6,10,18,31,2,2},{31,16,16,30,1,1,30},
    {14,16,16,30,17,17,14},{31,1,2,4,8,8,8},
    {14,17,17,14,17,17,14},{14,17,17,15,1,1,14},
    {0,0,0,31,0,0,0},{0}
};

static inline void marquee(VDPPlane plane, const char *name, u8 row, u16 light, u16 mid, u16 dark) {
    u16 n = 0;
    while (n < 16 && name[n]) n++;
    PAL_setColor(9, 0x200);
    PAL_setColor(10, dark);
    PAL_setColor(11, mid);
    PAL_setColor(12, light);
    PAL_setColor(13, 0xEEE);
    PAL_setColor(14, 0x422);
    for (u16 i = 0; i < n; i++) {
        u32 tiles[48] = {0};
        u16 base = TILE_USER_INDEX + 64 + i*6;
        char c = name[i];
        u8 g = (c >= 'A' && c <= 'Z') ? c-'A' :
               (c >= '0' && c <= '9') ? c-'0'+26 : c == '-' ? 36 : 37;
        for (s16 y = 20; y >= 0; --y) {
            u8 color = y < 3 ? 13 : y < 10 ? 12 : y < 12 ? 10 : y < 19 ? 11 : 12;
            for (u8 x = 0; x < 10; ++x) {
                if (!(letters[g][y/3] & (16 >> (x/2)))) continue;
                u16 px = x + (20-y)/5;
                u16 at = (px/8)*24 + y;
                u16 shift = 28 - 4*(px & 7);
                if (!(tiles[at+2] & (15UL << shift))) tiles[at+2] |= 9UL << shift;
                tiles[at] = (tiles[at] & ~(15UL << shift)) | ((u32)color << shift);
            }
        }
        VDP_loadTileData(tiles, base, 6, CPU);
        for (u8 t = 0; t < 6; ++t)
            VDP_setTileMapXY(plane, TILE_ATTR_FULL(PAL0, 1, 0, 0, base+t),
                             20-n + i*2 + t/3, row + t%3);
    }
}

/* Both shooter lessons use the same art. A 2x2 SAT entry reads patterns
 * down each column first. Ships keep an 8x8 collision core at (x,y). */
#define T_SHIP   (TILE_USER_INDEX + 0)
#define T_ENEMY  (TILE_USER_INDEX + 4)
#define T_BULLET (TILE_USER_INDEX + 8)
#define T_SPACE  (TILE_USER_INDEX + 9)

static const u32 tile_ship[32] = {
    0x00000001, 0x00000014, 0x00000014, 0x00000142,
    0x00100142, 0x00101425, 0x00214225, 0x01414145,
    0x01411444, 0x14221441, 0x12214414, 0x24155255,
    0x55031551, 0x00032002, 0x00030000, 0x00000000,
    0x10000000, 0x41000000, 0x41000000, 0x24100000,
    0x24100100, 0x52410100, 0x52241200, 0x54141410,
    0x44411410, 0x14412241, 0x41441221, 0x55255142,
    0x15513055, 0x20023000, 0x00003000, 0x00000000,
};
static const u32 tile_enemy[32] = {
    0x00000000, 0x03000000, 0x01300333, 0x01433221,
    0x04112111, 0x00444552, 0x00315522, 0x03121455,
    0x03122144, 0x34132111, 0x44003321, 0x40000344,
    0x00000003, 0x00000000, 0x00000000, 0x00000000,
    0x00000000, 0x00000030, 0x33300310, 0x12233410,
    0x11121140, 0x25544400, 0x22551300, 0x55412130,
    0x44122130, 0x11123143, 0x12330044, 0x44300004,
    0x30000000, 0x00000000, 0x00000000, 0x00000000,
};

static const u32 tile_bullet[8] = {
    0x00033000,0x00311300,0x00311300,0x00311300,
    0x00011000,0x00033000,0x00033000,0x00022000
};
static const u32 space[4][8] = {
    {0},
    {0,0,0,0x00002000,0,0,0,0},
    {0,0x00020000,0x00242000,0x00020000,0,0,0,0},
    {0x01000000,0x10000000,0,0,0,0,0,0}
};

static inline void space_init(void) {
    static const u16 colors[4][6] = {
        {0x200,0xEEE,0xEA2,0x06E,0xEC8,0x822},
        {0,0x402,0x866,0x2EE,0xEEA,0},
        {0,0x08E,0x4EE,0x44E,0x628,0x402},
        {0,0xEEE,0x2E2,0x06E,0x8EC,0x442}
    };
    for (u16 p = 0; p < 4; ++p)
        for (u16 c = 0; c < 6; ++c) PAL_setColor(p*16+c, colors[p][c]);
    PAL_setColor(15, 0xEEE);
    VDP_loadTileData(tile_ship,   T_SHIP,   4, DMA);
    VDP_loadTileData(tile_enemy,  T_ENEMY,  4, DMA);
    VDP_loadTileData(tile_bullet, T_BULLET, 1, DMA);
    VDP_loadTileData(space[0], T_SPACE, 4, DMA);
    u16 seed = 17;
    for (u16 y = 0; y < 32; ++y)
        for (u16 x = 0; x < 40; ++x) {
            seed = seed*25173 + 13849;
            u8 k = seed >> 10;
            u8 t = k < 2 ? 2 : k < 9 ? 1 : k < 15 ? 3 : 0;
            VDP_setTileMapXY(BG_B, TILE_ATTR_FULL(PAL1,0,k&1,(k>>1)&1,T_SPACE+t),x,y);
        }
}
#endif
