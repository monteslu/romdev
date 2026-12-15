#ifndef ARCADE_H
#define ARCADE_H
#include <tonc.h>
#include "gba_sfx.h"

/* Display letters. Each row uses a five-bit mask. Scale it into a
 * 16x16 OBJ, leaving space for the slant and a low shadow. The title
 * uses tiles 64..127, OAM slots 64..79 and OBJ palette 15. */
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

static inline void logo_load(const char *name, u16 light, u16 mid, u16 dark) {
    pal_obj_bank[15][1] = CLR_WHITE;
    pal_obj_bank[15][2] = light;
    pal_obj_bank[15][3] = mid;
    pal_obj_bank[15][4] = dark;
    pal_obj_bank[15][5] = RGB15(2,2,6);
    for (int i = 0; i < 16 && name[i]; ++i) {
        u32 tiles[32] = {0};
        char c = name[i];
        int g = c >= 'A' && c <= 'Z' ? c-'A' :
                c >= '0' && c <= '9' ? c-'0'+26 : c == '-' ? 36 : 37;
        for (int y = 0; y < 16; ++y) {
            int ink = y < 2 ? 1 : y < 7 ? 2 : y < 9 ? 4 : y < 12 ? 3 : 2;
            for (int x = 0; x < 10; ++x) {
                int px = x + (15-y)/5;
                int row = (y/8)*16 + (px/8)*8 + (y&7);
                int mask = 16 >> (x/2);
                int color = y < 14 && (letters[g][y/2] & mask) ? ink :
                            y >= 2 && (letters[g][y/2-1] & mask) ? 5 : 0;
                tiles[row] |= color << (4*(px&7));
            }
        }
        tonccpy(&tile_mem[4][64+4*i], tiles, sizeof(tiles));
    }
}

static inline void logo_show(OBJ_ATTR *oam, int n, int show) {
    if (n > 16) n = 16;
    for (int i = 0; i < n; ++i) {
        OBJ_ATTR *o = &oam[64+i];
        obj_set_attr(o, ATTR0_SQUARE, ATTR1_SIZE_16, ATTR2_PALBANK(15) | (64+4*i));
        obj_set_pos(o, 120-7*n+14*i, show ? 33 : 180);
    }
}

/* A 2-bar hook. 0 rests, 1..7 select a chord tone. Pulse 2 plays the
 * hook, pulse 1 doubles bass on downbeats and remains available for SFX.
 * Hardware envelopes keep the notes short even when the tempo changes. */
static inline void groove(const char *notes, unsigned speed) {
    static unsigned tick, beat;
    static const u16 chord[4][8] = {
        {1155,1602,1672,1750,1797,1825,1860,1899},
        {1297,1672,1750,1797,1849,1860,1899,1923},
        {1046,1547,1650,1714,1783,1797,1849,1881},
        {1379,1714,1767,1825,1860,1881,1907,1936}
    };
    if (tick == 0) {
        const u16 *scale = chord[(beat>>3)&3];
        int note = notes[beat]-'0';
        if (note) {
            REG_SND2CNT = 0x7240 | (64-speed*3);
            REG_SND2FREQ = 0xC000 | scale[note];
        }
        if ((beat & 7) == 0 || (beat & 7) == 5) {
            REG_SND1SWEEP = 0;
            REG_SND1CNT = 0x6380 | (64-speed*4);
            REG_SND1FREQ = 0xC000 | scale[0];
        }
        if ((beat & 3) == 2) {
            REG_SND4CNT = 0x2136;
            REG_SND4FREQ = 0xC034;
        }
        beat = (beat+1)&31;
    }
    if (++tick >= speed) tick = 0;
}
#endif
