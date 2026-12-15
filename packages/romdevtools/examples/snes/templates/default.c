/* default.c - SNES PVSnesLib starter (C).
 *
 * Move the scout ship with the d-pad and hold A to accelerate the
 * starfield. The background scrolls with a single register write.
 *
 * Picked as the default SNES template because:
 *   - PVSnesLib gives a clean C API (bgInitTileSet, oamSet, padsCurrent...)
 *     instead of raw 65816 / direct register pokes.
 *   - tcc-65816 builds it in <2s.
 *   - You read this file once and know how every SNES C scaffold is
 *     structured (hello_sprite, shmup, platformer all extend it).
 *
 * The one footgun this guards against: on the SNES, NOTHING renders until
 * setScreenOn() lifts forced blank (INIDISP $80) AND at least one layer
 * (a BG or the sprite layer) actually has tiles + a non-black palette.
 * Disabling every BG and showing one sprite (the obvious "minimal" move)
 * leaves a near-blank screen - so here we light up BG0 too.
 *
 * For text-mode console output see template:"c_hello".
 * For raw 65816 see template:"asm" (kept for cycle-accurate work).
 * For genre-shaped scaffolds see scaffold({op:'game', genre:"shmup", ...}).
 *
 * Sibling `data.asm` provides tilsprite (one 8×8 ship and four sky tiles) +
 * palsprite (its 16-colour palette). The sprite and background share a tileset.
 */
#include <snes.h>
#include "snes_sfx.c"

/* SPC voice 1. Triplets are duration in ticks and little-endian pitch.
 * The final zero rewinds the sequence. */
static const u8 song[] = {
    16, 76, 4, 8, 106, 5, 8, 112, 6, 16, 188, 5,
    16, 112, 6, 8, 58, 7, 8, 152, 8, 16, 210, 6,
    16, 188, 5, 8, 211, 4, 8, 212, 3, 16, 28, 5,
    16, 58, 7, 8, 112, 6, 8, 28, 5, 16, 211, 4,
    0
};

extern char tilsprite, palsprite;

/* A 32×32 BG tilemap (one screen), using tiles 1 to 4.
 * SNES map entries are 16-bit (tile# + palette/priority/flip bits); 0x0000
 * = tile 0, palette 0, no flip. 32*32 = 1024 entries = 2048 bytes. We fill
 * it at runtime so the source stays small. */
static u16 bg_map[32 * 32];

int main(void) {
    u16 x = 120, y = 100;
    u16 i;

    /* BG_MODE1: BG0/BG1 are 16-colour, BG2 is 4-colour - standard mix.
     * We use BG0 for the wallpaper and the sprite layer on top. */
    setMode(BG_MODE1, 0);
    bgSetDisable(1);
    bgSetDisable(2);

    /* Load the ship and stars + its palette as BG0's tileset. Tile gfx go to
     * VRAM $2000, palette into BG palette 0. 160 bytes of 4bpp tiles, 32 bytes of palette (16 colours × 2). */
    bgInitTileSet(0, (u8 *)&tilsprite, (u8 *)&palsprite,
                  1,            /* background palette */
                  160,          /* ship + star tiles */
                  32,           /* palette size    */
                  BG_16COLORS,  /* colour mode     */
                  0x2000);      /* VRAM addr for BG0 tiles */

    /* Scatter stars and upload it to VRAM $6000. */
    for (i = 0; i < 32 * 32; i++) bg_map[i] = 0x0401 + ((i*13 + (i>>5)) % 19 < 3 ? 1 + i%3 : 0);
    setPaletteColor(17, RGB5(1,2,6));
    setPaletteColor(19, RGB5(7,9,18));
    setPaletteColor(21, RGB5(20,25,31));
    setPaletteColor(22, RGB5(31,23,12));
    bgInitMapSet(0, (u8 *)bg_map, sizeof(bg_map), SC_32x32, 0x6000);

    bgSetEnable(0);

    /* Upload the same tile as a sprite (VRAM $0000, OBJ palette slot 0) so
     * the movable sprite reads distinctly on top of the wallpaper. */
    oamInitGfxSet(&tilsprite, 32, &palsprite, 32,
                  0,              /* OBJ palette slot */
                  0x0000,         /* VRAM address for sprite tiles */
                  OBJ_SIZE8_L16);

    /* Place sprite #0 at the centre, highest priority so it sits over BG0. */
    oamSet(0, x, y,
           3 /* priority */, 0 /* no flip */, 0 /* palette */,
           0 /* tile index */, 0 /* objsize */);
    oamSetEx(0, OBJ_SMALL, OBJ_SHOW);

    /* Until setScreenOn() fires, the SNES holds forced blank (INIDISP $80)
     * and nothing renders. */
    setScreenOn();
    if (sfx_init_song(song, sizeof(song)) == 0) {
        WaitForVBlank();
        sfx_music_play();
    }

    i = 0;
    while (1) {
        u16 pad = padsCurrent(0);

        if (pad & KEY_LEFT  && x > 0)         x -= 1;
        if (pad & KEY_RIGHT && x < 256 - 8)   x += 1;
        if (pad & KEY_UP    && y > 0)         y -= 1;
        if (pad & KEY_DOWN  && y < 224 - 8)   y += 1;

        oamSetXY(0, x, y);
        oamUpdate();
        WaitForVBlank();
        i += (pad & KEY_A) ? 5 : 1;
        bgSetScroll(0, 0, 256-(i & 255));
    }
    return 0;
}
