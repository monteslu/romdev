/* ── GAME LOGIC (clay - reshape freely) ──────────────────────────────────────
 * Tile inventory. GB/GBC tiles are 16 bytes: 8 rows × [low-plane byte,
 * high-plane byte]. Pixel colour index = (hi_bit << 1) | lo_bit (0..3); on
 * CGB that index selects a colour WITHIN whichever CGB palette the cell's
 * bank-1 attribute (BG) or the sprite's OAM attr (OBJ) chose. So one grass
 * tile reads green or any other palette purely by its attribute byte. */
static const uint8_t tile_blank[16] = { 0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0 };
static const uint8_t tile_player[16] = {
    0x3C, 0x3C, 0x7E, 0x66, 0x61, 0x5F, 0xEB, 0xDF,
    0x61, 0x5F, 0x3E, 0x26, 0x7E, 0x5A, 0x66, 0x66,
};
static const uint8_t tile_player_jump[16] = {
    0x3C, 0x3C, 0x7E, 0x66, 0x61, 0x5F, 0xEB, 0xDF,
    0xE1, 0xDF, 0x3E, 0x26, 0x7E, 0x7E, 0xC3, 0xC3,
};
static const uint8_t tile_coin[16] = {
    0x3C, 0x3C, 0x7A, 0x46, 0x6A, 0x56, 0x6A, 0x56,
    0x6A, 0x56, 0x52, 0x6E, 0x3C, 0x3C, 0x00, 0x00,
};
static const uint8_t tile_spike[16] = {
    0x18, 0x18, 0x18, 0x10, 0x2C, 0x30, 0x2C, 0x30,
    0x4E, 0x70, 0x5E, 0x60, 0x9F, 0xE0, 0xFF, 0xFF,
};
/* Backdrop tiles. tile_sky carries two value-1 dot pixels so even "empty"
 * sky is never one flat colour (the render-health floor every example
 * keeps), and the dots make horizontal scroll motion visible everywhere. */
static const uint8_t tile_sky[16] = {
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
};
static const uint8_t tile_cloud[16] = {
    0x00, 0x00, 0x18, 0x00, 0x3C, 0x00, 0x7E, 0x00,
    0xFF, 0x00, 0xFF, 0x00, 0x00, 0x7E, 0x00, 0x00,
};
static const uint8_t tile_dirt[16] = {
    0x10, 0xFF, 0x42, 0xFD, 0x04, 0xFB, 0x00, 0xFF,
    0x82, 0x7F, 0x44, 0xBF, 0x00, 0xFF, 0x00, 0xFF,
};
static const uint8_t tile_grass[16] = {
    0xFF, 0x00, 0xFF, 0x08, 0xFF, 0xBD, 0xEF, 0xFF,
    0x42, 0xFF, 0x00, 0xFF, 0x10, 0xEF, 0x00, 0xFF,
};
static const uint8_t tile_plat[16] = {
    0xFF, 0xFF, 0xFF, 0x81, 0xFD, 0xAB, 0xF9, 0x87,
    0x81, 0xFF, 0xFF, 0xFF, 0x00, 0x00, 0x00, 0x00,
};
static const uint8_t tile_hudbar[16] = {
    0x00, 0x00, 0x00, 0x00, 0xFF, 0x00, 0x44, 0xFF,
    0xFF, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
};

/* Tile indices ($8000 unsigned addressing - LCDC bit 4 set below). Sprites
 * and BG share the $8000 table in this layout, so one upload serves both.
 * Font glyphs follow at FONT_BASE (digits 0-9, then A-Z). */
#define T_BLANK   0
#define T_PLAYER  1
#define T_JUMP    2
#define T_COIN    3
#define T_SPIKE   4
#define T_SKY     5
#define T_CLOUD   6
#define T_DIRT    7
#define T_GRASS   8
#define T_PLAT    9
#define T_HUDBAR  10
#define FONT_BASE 16     /* digit d = 16+d, letter L = 16+10+idx (see font.h) */

/* ── GAME LOGIC (clay - reshape freely) ── the CGB palette TABLE (the colours
 * themselves are art; the LOADER below is the hardware idiom).
 * 15-bit BGR: 5 bits each, blue in the high bits - RGB() packs it. Colour 0
 * of a BG palette is the cell's "background" shade; for OBJ palettes colour 0
 * is transparent (the scene shows through). */
#define RGB(r,g,b) ((uint16_t)(((uint16_t)(b)<<10)|((uint16_t)(g)<<5)|(r)))

/* BG palette slots (bank-1 attribute byte bits 0-2 select one of these). */
#define PAL_SKY   0      /* daytime sky + clouds   */
#define PAL_GRASS 1      /* grass turf top         */
#define PAL_DIRT  2      /* dirt fill / pit walls  */
#define PAL_PLAT  3      /* floating slabs         */
#define PAL_HUD   4      /* HUD bar + all text     */

static const uint16_t bg_palettes[8][4] = {
    /* 0 sky   */ { RGB(18,26,31), RGB(28,31,31), RGB(10,18,28), RGB(31,31,31) },
    /* 1 grass */ { RGB(6,18,8),   RGB(12,28,10), RGB(3,12,4),   RGB(20,31,16) },
    /* 2 dirt  */ { RGB(10,7,4),   RGB(18,12,6),  RGB(6,4,2),    RGB(24,17,9)  },
    /* 3 plat  */ { RGB(14,8,20),  RGB(24,16,31), RGB(8,3,14),   RGB(30,24,31) },
    /* 4 hud   */ { RGB(2,2,6),    RGB(12,7,21), RGB(9,26,31),    RGB(31,31,31) },
    /* 5 hills */ { RGB(18,26,31), RGB(11,21,28), RGB(7,17,25), RGB(20,29,31) },
    /* 6 spare */ { RGB(0,0,0),    RGB(10,10,10), RGB(20,20,20), RGB(31,31,31) },
    /* 7 spare */ { RGB(0,0,0),    RGB(10,10,10), RGB(20,20,20), RGB(31,31,31) },
};

/* OBJ palette slots (OAM attr bits 0-2 select one of these). Colour 0 is
 * always transparent. */
#define OPAL_PLAYER 0    /* sky-blue hero, white face */
#define OPAL_COIN   1    /* golden gem                */
#define OPAL_SPIKE  2    /* danger red                */

static const uint16_t obj_palettes[8][4] = {
    /* 0 player */ { 0, RGB(10,20,31), RGB(31,31,31), RGB(2,6,16)  },
    /* 1 coin   */ { 0, RGB(31,28,6),  RGB(31,20,2),  RGB(20,12,0) },
    /* 2 spike  */ { 0, RGB(31,8,8),   RGB(20,2,2),   RGB(31,24,16) },
    /* 3 spare  */ { 0, RGB(20,20,20), RGB(31,31,31), RGB(10,10,10) },
    /* 4 spare  */ { 0, RGB(20,20,20), RGB(31,31,31), RGB(10,10,10) },
    /* 5 spare  */ { 0, RGB(20,20,20), RGB(31,31,31), RGB(10,10,10) },
    /* 6 spare  */ { 0, RGB(20,20,20), RGB(31,31,31), RGB(10,10,10) },
    /* 7 spare  */ { 0, RGB(20,20,20), RGB(31,31,31), RGB(10,10,10) },
};
