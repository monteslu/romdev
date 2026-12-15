/* ── platformer.c - Game Gear side-scrolling platformer (complete example) ───
 *
 * SCARP SPRINT - a COMPLETE, working game: title screen, 1P mode and 2P
 * ALTERNATING-TURNS mode (arcade-classic: players swap on death; each player
 * has their own score and own 3 lives; player 2 plays on PORT B - see the
 * note at gg_joypad_read_p2), coins + distance scoring, persistent
 * hi-score (Sega-mapper cart RAM - see the note at hiscore_save),
 * PSG music + SFX, and the GG/SMS signature LINE-INTERRUPT split: a fixed HUD
 * strip over a horizontally scrolling level, timed by the VDP's programmable
 * line counter.
 *
 * THIS FILE IS THE GG TWIN of the SMS platformer (GULLY VAULT). The GG VDP IS
 * the SMS VDP - same Mode-4 hardware, same SN76489 PSG, same I/O. There is
 * exactly ONE thing that changes everything about placement:
 *
 *   THE GG VISIBLE WINDOW - the VDP renders a full 256×192 frame; the LCD
 *   shows only the CENTERED 160×144 of it. Every hardware coordinate (sprite
 *   OAM x/y, tilemap rows/cols, AND the line counter's scanline number) is in
 *   the FULL 256×192 frame; content placed outside the centered window is
 *   rendered "correctly" and simply never shown. So the HUD, the title, and
 *   ALL gameplay must sit INSIDE the window - derive every coordinate from the
 *   VIS_* block below, never hardcode an SMS-frame number. (The emulator
 *   screenshot is the 160×144 visible crop - "my sprite is at y=10 but
 *   invisible" means it's parked in the unseen border, not a render bug.)
 *
 * THIS FILE IS MEANT TO BE FORKED AND MODIFIED into your own game - even a
 * very different one. The markers tell you what's what:
 *   HARDWARE IDIOM (load-bearing) - dodges a documented GG footgun; reshape
 *     your gameplay around it (see TROUBLESHOOTING before changing).
 *   GAME LOGIC (clay) - level layout, physics tuning, scoring, art: reshape
 *     freely.
 *
 * What depends on what:
 *   gg_hw.h / vdp_init.c / load_tiles.c / load_palette.c / sprite_table.c /
 *     joypad_read.c - the bundled VDP + input runtime (this file's externs).
 *   gg_sfx.{h,c} + gg_music.{h,c} - SN76489 PSG sound layers.
 *   gg_crt0.s - boot + vector table. Its $0038 IM-1 handler is the OTHER
 *     HALF of the line-interrupt idiom below: it acks the VDP (one status
 *     read clears BOTH the frame and line IRQ flags) and returns with
 *     ei/reti. Load-bearing; edit with TROUBLESHOOTING open.
 *
 * The level: a 32-column map (ground height + one-way platforms + pits).
 * The GG/SMS name table is EXACTLY 32 cells = 256 px wide and wraps in
 * hardware, so a 256-px-periodic level paints ONCE and the uint8 scroll wraps
 * perfectly seamless - no second nametable, no column streaming. (The VDP
 * fetches all 32 columns even though only the centered 20 show, so the
 * off-window columns scroll INTO the window as the field moves.) An endless
 * looping run of pits, platforms, coins and spikes. Coins/spikes are sprites
 * that drift with the scroll (world-anchored while on screen, respawning at
 * the right).
 *
 * Frame budget (60fps): SAT upload (192 OUTs) + the HUD strip fit easily in
 * vblank (70 lines) + the 47 scanlines above the split (the GG split budget is
 * BIGGER than the SMS's - the 24 never-shown border lines are free cycles);
 * player physics + a two-column tile probe + (3 coins + 2 spikes) of AABB run
 * in the active frame with room to spare. The HUD redraw (10 software 16-bit
 * divisions) is gated by a dirty flag - see the BUDGET FOOTGUN at the main loop.
 *
 * SDCC FOOTGUN (bites every fork): uint8 loop bounds silently wrap -
 * `for (uint8_t i = 0; i < 24 * 32; i++)` is an INFINITE loop (768 > 255;
 * SDCC even warns "comparison is always true"). Treat that warning as an
 * error: widen the counter to uint16_t or keep loops nested per-row like
 * the painters below.
 */
#include "gg_hw.h"
#include "gg_sfx.h"
#include "gg_music.h"
#include <stdint.h>

/* The title screen renders this - examples({op:'fork'}) stamps your game's
 * name here automatically. Keep it ≤16 chars of A-Z 0-9 space dash. */
#define GAME_TITLE "SCARP SPRINT"

extern void    gg_vdp_init(void);
extern void    gg_vdp_write_reg(uint8_t reg, uint8_t value);
extern void    gg_vdp_display_on(void);
extern void    gg_vdp_display_off(void);
extern void    gg_vdp_set_addr(uint16_t addr, uint8_t prefix);
extern void    gg_load_palette(const uint8_t *palette);
extern void    gg_load_tiles(uint16_t vram_dest, const uint8_t *src, uint16_t byte_count);
extern void    gg_set_tilemap_cell(uint8_t row, uint8_t col, uint8_t tile_idx, uint8_t attr);
extern uint8_t gg_joypad_read(void);
extern uint8_t gg_joypad_read_p2(void);
extern void    gg_sprite_init(void);
extern void    gg_sprite_set(uint8_t slot, uint8_t x, uint8_t y, uint8_t tile);
extern void    gg_sat_upload(void);

/* ── HARDWARE IDIOM (load-bearing - reshape gameplay around this; see TROUBLESHOOTING) ──
 * THE GG VISIBLE WINDOW. The VDP frame is 256×192; the LCD shows the
 * centered 160×144. In FULL-FRAME hardware units the window is:
 *
 *   pixels:  x ∈ [48..207]   y ∈ [24..167]    (sprite coords, scanlines)
 *   tilemap: col ∈ [6..25]   row ∈ [3..20]    (20×18 visible cells)
 *
 * EVERYTHING the hardware takes is full-frame: gg_sprite_set x/y, tilemap
 * row/col, and - easy to forget - the LINE COUNTER (VDP R10) counts
 * full-frame scanlines from the top of the 192-line active area, NOT from
 * the top of the LCD. The window's first visible scanline is 24.
 *
 * Requires: nothing - these are constants of the machine. Everything below
 * (HUD placement, split line, level rows, sprite Y, text columns) is derived
 * from them; if you reshape the layout, derive from VIS_*, never hardcode
 * SMS-frame numbers. */
#define VIS_X0    48          /* left edge of the LCD window (hardware X)  */
#define VIS_Y0    24          /* top edge (hardware Y / scanline)          */
#define VIS_X1    207         /* right edge:  48 + 160 - 1                 */
#define VIS_Y1    167         /* bottom edge: 24 + 144 - 1                 */
#define VIS_W     160
#define VIS_H     144
#define VIS_COL0  6           /* first visible tilemap column (48 / 8)     */
#define VIS_ROW0  3           /* first visible tilemap row    (24 / 8)     */
#define VIS_COLS  20          /* 160 / 8 */
#define VIS_ROWS  18          /* 144 / 8 */
/* Think in window space (0..19 cols, 0..17 rows), convert at the call: */
#define VROW(r)   ((uint8_t)((r) + VIS_ROW0))
#define VCOL(c)   ((uint8_t)((c) + VIS_COL0))

/* ── GAME LOGIC (clay - reshape freely) ──────────────────────────────────────
 * Palette. THE GG's HEADLINE UPGRADE over the SMS: CRAM holds 12-bit
 * 4-4-4 BGR colour (4096 colours) instead of the SMS's 6-bit 2-2-2 (64).
 * The WRITE FORMAT differs too - that's the #2 GG footgun:
 *
 *   SMS: 32 entries × 1 byte   --BBGGRR
 *   GG:  32 entries × 2 bytes  little-endian: low byte = GGGGRRRR
 *                                             high byte = ----BBBB
 *
 * So a GG palette array is 64 bytes (entries 0-15 BG, 16-31 sprite). Feeding
 * gg_load_palette a 32-byte SMS-style table reads past the array - the
 * sprite palette loads garbage and every sprite renders invisible (this exact
 * bug shipped in an earlier GG scaffold round). Pack an entry with:
 * low = (g << 4) | r, high = b, each channel 0..15. The mints/ambers below
 * have no 2-2-2 SMS equivalent - the 4096-colour panel earning its keep. */
static const uint8_t palette[64] = {
  /* Background. Entries 13..15 shade the title. */
  0x93, 0x0C, 0x49, 0x03, 0xB4, 0x04, 0xFF, 0x0F,
  0x21, 0x06, 0x58, 0x02, 0x7B, 0x02, 0xB6, 0x0D,
  0x76, 0x0A, 0xCA, 0x0E, 0xEF, 0x08, 0x8F, 0x05,
  0x42, 0x06, 0x14, 0x07, 0xD4, 0x0E, 0xFF, 0x0F,
  /* Objects. Index 0 is transparent. */
  0x00, 0x00, 0xFF, 0x0F, 0xCF, 0x03, 0x3F, 0x04,
  0xF4, 0x0D, 0xF8, 0x05, 0x44, 0x0A, 0x41, 0x04,
  0x10, 0x02, 0x53, 0x0F, 0x8F, 0x02, 0xA7, 0x0D,
  0x28, 0x04, 0xFF, 0x07, 0xF4, 0x0F, 0xFF, 0x0F,
};

/* ── GAME LOGIC (clay) - BG tile inventory (BG bank $0000) ───────────────────
 * tile 0          = blank sky (colour 0)
 * tiles 1..37     = font: digits 0-9, A-Z, '-'  (uploaded 1bpp→4bpp below)
 * tile 38         = grass surface (green lip over dirt)
 * tile 39         = dirt fill (solid colour 1)
 * tile 40         = solid HUD bar (colour 4) - the split seam hides in it
 * tile 41         = cloud puff (colour 3) */
#define FONT_BASE  1
#define BG_GRASS   38
#define BG_DIRT    39
#define BG_HUDBAR  40
#define BG_CLOUD   41

/* 1bpp font (same glyph set as the NES/SMS/GB examples - 0-9, A-Z, '-').
 * Stored 8 bytes/glyph; expanded to the VDP's 32-byte 4bpp tiles at upload
 * (see load_font below), so the ROM carries 296 bytes instead of 1184. */
static const uint8_t font8[37][8] = {
  /* 0-9 */
  {0x3C,0x66,0x6E,0x76,0x66,0x66,0x3C,0x00}, {0x18,0x38,0x18,0x18,0x18,0x18,0x7E,0x00},
  {0x3C,0x66,0x06,0x0C,0x18,0x30,0x7E,0x00}, {0x3C,0x66,0x06,0x1C,0x06,0x66,0x3C,0x00},
  {0x0C,0x1C,0x3C,0x6C,0x7E,0x0C,0x0C,0x00}, {0x7E,0x60,0x7C,0x06,0x06,0x66,0x3C,0x00},
  {0x1C,0x30,0x60,0x7C,0x66,0x66,0x3C,0x00}, {0x7E,0x06,0x0C,0x18,0x30,0x30,0x30,0x00},
  {0x3C,0x66,0x66,0x3C,0x66,0x66,0x3C,0x00}, {0x3C,0x66,0x66,0x3E,0x06,0x0C,0x38,0x00},
  /* A-Z */
  {0x18,0x3C,0x66,0x66,0x7E,0x66,0x66,0x00}, {0x7C,0x66,0x66,0x7C,0x66,0x66,0x7C,0x00},
  {0x3C,0x66,0x60,0x60,0x60,0x66,0x3C,0x00}, {0x78,0x6C,0x66,0x66,0x66,0x6C,0x78,0x00},
  {0x7E,0x60,0x60,0x7C,0x60,0x60,0x7E,0x00}, {0x7E,0x60,0x60,0x7C,0x60,0x60,0x60,0x00},
  {0x3C,0x66,0x60,0x6E,0x66,0x66,0x3E,0x00}, {0x66,0x66,0x66,0x7E,0x66,0x66,0x66,0x00},
  {0x7E,0x18,0x18,0x18,0x18,0x18,0x7E,0x00}, {0x06,0x06,0x06,0x06,0x66,0x66,0x3C,0x00},
  {0x66,0x6C,0x78,0x70,0x78,0x6C,0x66,0x00}, {0x60,0x60,0x60,0x60,0x60,0x60,0x7E,0x00},
  {0x63,0x77,0x7F,0x6B,0x63,0x63,0x63,0x00}, {0x66,0x76,0x7E,0x7E,0x6E,0x66,0x66,0x00},
  {0x3C,0x66,0x66,0x66,0x66,0x66,0x3C,0x00}, {0x7C,0x66,0x66,0x7C,0x60,0x60,0x60,0x00},
  {0x3C,0x66,0x66,0x66,0x6A,0x6C,0x36,0x00}, {0x7C,0x66,0x66,0x7C,0x6C,0x66,0x66,0x00},
  {0x3C,0x66,0x60,0x3C,0x06,0x66,0x3C,0x00}, {0x7E,0x18,0x18,0x18,0x18,0x18,0x18,0x00},
  {0x66,0x66,0x66,0x66,0x66,0x66,0x3C,0x00}, {0x66,0x66,0x66,0x66,0x66,0x3C,0x18,0x00},
  {0x63,0x63,0x63,0x6B,0x7F,0x77,0x63,0x00}, {0x66,0x66,0x3C,0x18,0x3C,0x66,0x66,0x00},
  {0x66,0x66,0x66,0x3C,0x18,0x18,0x18,0x00}, {0x7E,0x06,0x0C,0x18,0x30,0x60,0x7E,0x00},
  /* '-' */
  {0x00,0x00,0x00,0x7E,0x00,0x00,0x00,0x00},
};

/* Expand 1bpp glyphs into 4bpp tiles as colour 3 (planes 0+1 set).
 * GG/SMS tile rows are 4 bytes: plane0, plane1, plane2, plane3. */
static void load_font(void) {
  uint8_t g, r, bits;
  gg_vdp_set_addr((uint16_t)(FONT_BASE * 32), VDP_VRAM_WRITE);
  for (g = 0; g < 37; g++) {
    for (r = 0; r < 8; r++) {
      bits = font8[g][r];
      PORT_VDP_DATA = bits;   /* plane 0 */
      PORT_VDP_DATA = bits;   /* plane 1 → colour index 3 */
      PORT_VDP_DATA = 0;      /* plane 2 */
      PORT_VDP_DATA = 0;      /* plane 3 */
    }
  }
}

/* Grass/dirt/HUD-bar/cloud tiles (4bpp, 32 bytes each - rows of plane0..3). */
static const uint8_t deco_tiles[128] = {
  /* grass */
  0x00,0xFF,0x00,0x00,0x08,0xF7,0x00,0x00,0xBD,0x42,0x00,0x00,0xEF,0x10,0x00,0x10,
  0x42,0xBD,0x00,0xBD,0x00,0xFF,0x00,0xFF,0x00,0xFF,0x00,0xEF,0x00,0xFF,0x00,0xFF,
  /* dirt */
  0xFF,0x00,0xEF,0x00,0xFD,0x02,0xBF,0x00,0xFB,0x04,0xFF,0x00,0xFF,0x00,0xFF,0x00,
  0x7F,0x80,0xFD,0x00,0xBF,0x40,0xFB,0x00,0xFF,0x00,0xFF,0x00,0xFF,0x00,0xFF,0x00,
  /* HUD trim */
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0xFF,0xFF,0x00,0xFF,0xFF,0xFF,
  0x00,0x00,0xFF,0xFF,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
  /* cloud */
  0x00,0x00,0x00,0x00,0x18,0x18,0x00,0x00,0x3C,0x3C,0x00,0x00,0x7E,0x7E,0x00,0x00,
  0xFF,0xFF,0x00,0x00,0xFF,0xFF,0x00,0x00,0x7E,0x7E,0x7E,0x00,0x00,0x00,0x00,0x00,
};

/* Sprite tiles (sprite bank $2000 - vdp_init's R6=0xFF baseline reads
 * sprite patterns from $2000, so upload there, not $0000). The colour
 * indices below (1/2/3) come from ONE shared sprite palette. */
static const uint8_t sprite_tiles[32 * 4] = {
  /* player */
  0x00,0x00,0x00,0x3C,0x18,0x18,0x00,0x66,0x3E,0x3E,0x1E,0x5F,0x34,0x34,0x14,0xDF,
  0x3E,0x3E,0x1E,0x5F,0x18,0x18,0x00,0x26,0x24,0x24,0x00,0x5A,0x00,0x00,0x00,0x66,
  /* player_jump */
  0x00,0x00,0x00,0x3C,0x18,0x18,0x00,0x66,0x3E,0x3E,0x1E,0x5F,0x34,0x34,0x14,0xDF,
  0x3E,0x3E,0x1E,0xDF,0x18,0x18,0x00,0x26,0x00,0x00,0x00,0x7E,0x00,0x00,0x00,0xC3,
  /* coin */
  0x00,0x3C,0x00,0x3C,0x38,0x46,0x38,0x7A,0x28,0x56,0x28,0x6A,0x28,0x56,0x28,0x6A,
  0x28,0x56,0x28,0x6A,0x10,0x6E,0x10,0x52,0x00,0x3C,0x00,0x3C,0x00,0x00,0x00,0x00,
  /* spike */
  0x00,0x00,0x00,0x18,0x08,0x08,0x00,0x10,0x0C,0x1C,0x00,0x30,0x0C,0x1C,0x00,0x30,
  0x0E,0x3E,0x00,0x70,0x1E,0x3E,0x00,0x60,0x1F,0x7F,0x00,0xE0,0x00,0x00,0x00,0xFF,
};
#define T_PLAYER_IDLE 0
#define T_PLAYER_JUMP 1
#define T_COIN        2
#define T_SPIKE       3

/* ── GAME LOGIC (clay - reshape freely) ──────────────────────────────────────
 * The level - a 32-column map; world x = (screen x + scroll) mod 256, and
 * 32 columns × 8 px = EXACTLY the name table width, so the map paints once
 * and wraps seamlessly.
 *   ground_row[c] - name-table row of the ground's grass top, 0xFF = pit.
 *   plat_row[c]   - row of a one-way floating platform, 0 = none.
 * Rows are HARDWARE name-table rows (y = row*8). The PLAYFIELD sits inside
 * the visible window: window rows 3..17 = hardware rows VIS_ROW0+3..VIS_ROW0+17
 * = rows 6..20. Ground top is hardware row 19 (y=152, near the window
 * bottom VIS_Y1=167); one-way slabs float on rows 13 and 16. Everything is
 * inside [VIS_Y0..VIS_Y1] so the LCD shows the whole platforming band. */
#define NO_GROUND 0xFF
static const uint8_t ground_row[32] = {
  19, 19, 19, 19, 19, 19, 19, 19,                  /* start runway        */
  19, NO_GROUND, NO_GROUND, 19, 19, 19, 19, 19,    /* pit 1 (16 px)       */
  19, 19, 19, 19, NO_GROUND, NO_GROUND, NO_GROUND, /* pit 2 (24 px)       */
  19, 19, 19, 19, 19, 19, 19, 19, 19,
};
static const uint8_t plat_row[32] = {
  0, 0, 0, 0, 14, 14, 14, 0,                        /* slab before pit 1   */
  0, 0, 0, 0, 0, 0, 13, 13,                         /* slab mid-level      */
  13, 0, 0, 0, 0, 0, 0, 0,
  0, 14, 14, 14, 0, 0, 0, 0,                        /* slab near the loop  */
};

/* HUD layout (WINDOW rows): row 0 = text (P# / lives / SC / HI), row 1 =
 * blank, row 2 = solid bar. The bar row is both the visual divider AND where
 * the split seam hides. Only 20 columns are visible - the HUD below uses 18
 * of them; an SMS HUD laid out for 32 columns gets its ends cut by the border. */
#define HUD_ROWS    3
#define HUD_PX      (HUD_ROWS * 8)
#define START_LIVES 3

/* ── GAME LOGIC (clay) - physics + tuning ── */
#define GRAVITY_Q44    1    /* +1/16 px per frame per frame                */
#define JUMP_VEL_Q44 (-40)  /* launch vy (Q4.4) → ~50 px / ~6 tile apex    */
#define MAX_VY_Q44    80    /* terminal velocity, 5 px/frame - MUST stay   *
                             * under 6: the landing probe's 6-px window    *
                             * can't catch a faster fall (tunnelling)      */
#define MOVE_SPEED     2    /* px/frame walk + scroll speed                */
/* Scroll wall in FULL-FRAME hardware X. Past this the world scrolls, not the
 * player. Sits ~2/3 across the visible window: VIS_X0 + 64 = 112. */
#define SCROLL_WALL  (VIS_X0 + 64)
#define GROUND_ROW    19    /* see ground_row[]                            */
#define GROUND_TOP   152    /* GROUND_ROW * 8                              */
#define SPIKE_Y      144    /* spikes stand on the ground                  */
#define PIT_KILL_Y   180    /* fell past the window bottom → dead. Keep    *
                             * BELOW 0xD0=208: a sprite staged with Y=$D0  *
                             * is the SAT TERMINATOR - the VDP stops       *
                             * scanning and every later slot vanishes      */
#define NUM_COINS      3
#define NUM_SPIKES     2

static uint8_t  px;                 /* player screen x (FULL-FRAME hardware)*/
static uint16_t py_q44;             /* player y, Q4.4 fixed point - gravity
                                     * adds <1 px/frame near the jump apex,
                                     * so we need sub-pixel precision      */
static int8_t   vy_q44;
static uint8_t  on_ground, ledge_grace, jump_buffer;
static uint8_t  scroll_x;           /* level scroll - uint8 wraps at 256 = *
                                     * exactly one level loop (seamless)   */
static uint8_t  dist_sub;           /* sub-counter: 64 px scrolled = +1 pt */
static uint8_t  coin_x[NUM_COINS], coin_y[NUM_COINS];
static uint8_t  spike_x[NUM_SPIKES], spike_active[NUM_SPIKES];

/* Players: index 0 = P1 (port A), 1 = P2 (port B - alternating turns,
 * arcade-classic style). Each has own score + own lives; the HUD shows the
 * CURRENT player's numbers. */
static uint8_t  two_player;
static uint8_t  cur_player;
static uint8_t  p_lives[2];
static uint16_t p_score[2];
static uint16_t hiscore;
static uint8_t  turn_pause;         /* freeze frames after a turn change   */
static uint8_t  hud_dirty;          /* score/lives changed → redraw next vblank */
static uint8_t  over_step;          /* game-over text, one piece per vblank */
static uint8_t  prev_pad;
static uint16_t rng = 0xC0DE;

/* Game states - the shell every example shares: title → play → game over. */
#define ST_TITLE 0
#define ST_PLAY  1
#define ST_OVER  2
static uint8_t state;

/* ── HARDWARE IDIOM (load-bearing - reshape gameplay around this; see TROUBLESHOOTING) ──
 * LINE-INTERRUPT SPLIT SCROLL - the GG/SMS VDP's signature trick (fixed
 * status bar over a moving field, palette splits, water effects). The VDP has
 * ONE scroll register pair for the whole frame; to keep the HUD fixed while
 * the level scrolls you change the scroll MID-FRAME. Where the NES needs the
 * sprite-0-hit HACK (park a sprite, busy-poll a status bit, burn scanlines
 * spinning), this VDP has a real, PROGRAMMABLE line interrupt:
 *
 *   R10 = N        line counter: a down-counter reloaded with N every line
 *                  outside the active area; underflow → IRQ at scanline N.
 *   R0 bit 4 (IE1) line-IRQ enable (already set in vdp_init's 0x36 baseline).
 *   R1 bit 5 (IE0) frame(vblank)-IRQ enable (set by gg_vdp_display_on's 0xE0).
 *
 * GG WINDOW CONTRAST (the part SMS habits get wrong): R10 counts FULL-FRAME
 * scanlines - line 0 is the top of the 192-line active area, which is 24
 * lines ABOVE the LCD. The HUD strip starts at the window top (scanline
 * VIS_Y0 = 24) and its last line is VIS_Y0 + HUD_PX - 1 = 47, so SPLIT_LINE
 * is 47 - NOT 23 as it would be on an SMS with the same 3-row HUD. Lines
 * 0..23 are rendered and never shown; they ride along with the HUD's
 * unscrolled region for free.
 *
 * Both IRQs land on the Z80's IM-1 vector at $0038. The crt0's handler does
 * the canonical minimal handshake:  push af / in a,($BF) / pop af / ei / reti
 * - reading the status port ACKS the VDP (clears BOTH pending flags; skip
 * the read and the IRQ line stays asserted = interrupt storm), and EI must
 * precede RETI or interrupts stay off forever after the first one.
 *
 * Because the handler does no work, the MAIN loop synchronizes with HALT:
 * the Z80 sleeps until the next interrupt, then we read the V-counter (port
 * $7E) to learn WHICH one woke us - line IRQs only fire during the active
 * area (V < 0xC0 here), the frame IRQ fires at vblank (V ≥ 0xC0).
 *
 *   wait_vblank():  sleep until the frame IRQ  → do per-frame VRAM work,
 *                   write R8 = 0 so the HUD strip renders unscrolled.
 *   wait_split():   sleep until the line IRQ at scanline 47 (the last line
 *                   of the solid bar row - any single-line tear from the
 *                   mid-row write hides inside solid colour) → write
 *                   R8 = -scroll_x; everything below scrolls.
 *
 * SCROLL DIRECTION - why R8 gets MINUS scroll_x: R8 shifts the whole plane
 * RIGHT as it grows (name-table column 0 appears at screen x = R8). To move
 * the WINDOW right through the world (level flows left as the player runs
 * right) you write the negation: R8 = -scroll_x, so screen pixel x shows
 * name-table pixel (x + scroll_x) & 0xFF. Get the sign wrong and the world
 * runs backwards under the player.
 *
 * FOOTGUN - you cannot poll once IRQs are on: gg_vblank_wait() spins on the
 * same status port the ISR reads. The ISR always wins the race (the IRQ fires
 * the instant the flag sets), eats the flag, and the poll loop hangs forever.
 * HALT + V-counter is the IRQ-era replacement.
 *
 * FOOTGUN - why this is a HORIZONTAL scroller: the Y-scroll register (R9)
 * is LATCHED ONCE PER FRAME by the VDP; mid-frame R9 writes do nothing until
 * the next frame, so a "vertical scroll below the HUD" split is impossible on
 * this chip. X-scroll (R8) is sampled per line - that's the one you can change
 * mid-frame. (A vertical or 4-way platformer needs name-table streaming
 * instead - see the MENTAL_MODEL doc.)
 *
 * Requires: R10 programmed, IE1 + IE0 enabled, EI executed once after
 * display-on, the crt0's ack-only ISR, and wait_vblank/wait_split called
 * EVERY frame in this order. R10 reloads after each underflow, so the line
 * IRQ re-fires every HUD_PX lines (47, 95, 143, 191) all the way down the
 * frame - the later wakes harmlessly interrupt game logic (the ISR acks them)
 * and re-halt inside the NEXT wait_vblank(). */
#define SPLIT_LINE (VIS_Y0 + HUD_PX - 1)

static void wait_vblank(void) {
  /* check-first: if game logic overran into vblank, don't sleep a frame */
  while (PORT_V_COUNTER < 0xC0) { __asm__("halt"); }
  gg_vdp_write_reg(8, 0);           /* HUD strip renders with X scroll 0 */
}

static void wait_split(void) {
  /* halt-first: vblank work always ends inside vblank (V ≥ 0xC0), and the
   * first wake at V < 0xC0 is the line IRQ at SPLIT_LINE */
  do { __asm__("halt"); } while (PORT_V_COUNTER >= 0xC0);
  gg_vdp_write_reg(8, (uint8_t)(0 - scroll_x));  /* level below the bar */
}

/* ── HARDWARE IDIOM (load-bearing) - hi-score in Sega-mapper cart RAM ────────
 * Same cartridge mapper as the SMS. The control register at $FFFC: bit 3
 * maps the cart's 8KB battery RAM into $8000-$BFFF (bank slot 2). Map → copy
 * → unmap; keep the window short so stray pointer bugs can't shred the save.
 * The block is magic + value + checksum so a never-written cart (all $FF)
 * reads back as "no save" instead of a garbage hi-score.
 *
 * NOTE the $FFFC address: it's IN the WRAM mirror ($C000-$DFFF mirrors at
 * $E000-$FFFF), so this write also lands in WRAM at $DFFC - the mapper just
 * snoops the bus. That's why the crt0 parks SP at $DFF0: the bytes above it
 * ($DFFC-$FFFF) belong to the mapper registers' shadow.
 *
 * NOTE (verified 2026-06-10 against the bundled gpgx core, same finding as
 * the SMS example): gpgx only instantiates the Sega mapper for ROMs LARGER
 * than 48KB, and this build pipeline emits 32KB ROMs - so in-emulator the
 * $8000 window stays open-bus (reads $FF), the magic check fails, and the game
 * falls back to the WRAM hi-score (in-session only). The code below is still
 * the correct real-hardware idiom and lights up unchanged on a >48KB build or
 * a cart with battery RAM: the load path is self-falsifying, never wrong. (The
 * verify harness proves it end-to-end by padding this exact ROM to 64KB.) */
#define MAPPER_CTRL (*(volatile uint8_t *)0xFFFC)
#define CART_RAM    ((volatile uint8_t *)0x8000)

static void hiscore_save(uint16_t v) {
  uint8_t lo = (uint8_t)(v & 0xFF), hi = (uint8_t)(v >> 8);
  MAPPER_CTRL = 0x08;               /* map cart RAM at $8000 */
  CART_RAM[0] = 0x48;               /* 'H' */
  CART_RAM[1] = 0x53;               /* 'S' */
  CART_RAM[2] = lo;
  CART_RAM[3] = hi;
  CART_RAM[4] = (uint8_t)(lo ^ hi ^ 0xA5);
  MAPPER_CTRL = 0x00;               /* back to ROM in slot 2 */
}

static uint16_t hiscore_load(void) {
  uint16_t v = 0;
  MAPPER_CTRL = 0x08;
  if (CART_RAM[0] == 0x48 && CART_RAM[1] == 0x53 &&
      CART_RAM[4] == (uint8_t)(CART_RAM[2] ^ CART_RAM[3] ^ 0xA5)) {
    v = (uint16_t)(CART_RAM[2] | ((uint16_t)CART_RAM[3] << 8));
  }
  MAPPER_CTRL = 0x00;
  return v;
}

/* ── GAME LOGIC (clay) - xorshift16 PRNG (~tens of cycles per call) ── */
static uint8_t random8(void) {
  uint16_t r = rng;
  r ^= r << 7;
  r ^= r >> 9;
  r ^= r << 8;
  rng = r;
  return (uint8_t)r;
}

static uint8_t dist8(uint8_t a, uint8_t b) {
  return (a > b) ? (uint8_t)(a - b) : (uint8_t)(b - a);
}

/* ── GAME LOGIC (clay) - text via the font tiles ─────────────────────────────
 * These write the name table directly, so call them only during vblank (or
 * with the display off): VRAM access during active display races the VDP's
 * own fetches and drops/garbles bytes on real hardware. Rows/cols here are
 * WINDOW coordinates (0..17 / 0..19) - VROW/VCOL add the border offset, so
 * text can never accidentally land in the unseen 256×192 margin. */
static uint8_t font_tile(char ch) {
  if (ch >= '0' && ch <= '9') return (uint8_t)(FONT_BASE + (ch - '0'));
  if (ch >= 'A' && ch <= 'Z') return (uint8_t)(FONT_BASE + 10 + (ch - 'A'));
  if (ch == '-') return (uint8_t)(FONT_BASE + 36);
  return 0;                         /* space → blank tile */
}

static void text_draw(uint8_t vrow, uint8_t vcol, const char *s) {
  uint8_t col = VCOL(vcol);
  while (*s) gg_set_tilemap_cell(VROW(vrow), col++, font_tile(*s++), 0);
}

static void draw_u16(uint8_t vrow, uint8_t vcol, uint16_t v) {
  uint8_t d[5], i;
  for (i = 0; i < 5; i++) { d[i] = (uint8_t)(v % 10); v /= 10; }
  for (i = 0; i < 5; i++)
    gg_set_tilemap_cell(VROW(vrow), (uint8_t)(VCOL(vcol) + i),
                        (uint8_t)(FONT_BASE + d[4 - i]), 0);
}

/* P1 L3 00000 HI 00000 fits exactly in the 20-column viewport.
 * Show both scores in full, even when they grow past 999. */
static void draw_hud_labels(void) {
  text_draw(0, 0, "P");
  text_draw(0, 3, "L");
  text_draw(0, 12, "HI");
}

static void draw_hud(void) {
  gg_set_tilemap_cell(VROW(0), VCOL(1), (uint8_t)(FONT_BASE + 1 + cur_player), 0);
  gg_set_tilemap_cell(VROW(0), VCOL(4),
                      (uint8_t)(FONT_BASE + (p_lives[cur_player] > 9 ? 9 : p_lives[cur_player])), 0);
  draw_u16(0, 6, p_score[cur_player]);
  draw_u16(0, 15, hiscore);
}

/* ── GAME LOGIC (clay) - screen painters ─────────────────────────────────────
 * Full-screen repaints happen with the DISPLAY OFF (free VRAM access, and a
 * clean cut instead of a visible wipe). While the display is off the frame
 * IRQ doesn't fire - so no halt-based waits in here, or you hang forever.
 *
 * IRQ-RACE FOOTGUN (cost the GG shmup a letter of its own title): repaints
 * also run with INTERRUPTS OFF - the di/ei bracket below. Display-off stops
 * the FRAME IRQ but NOT the LINE IRQ (R0's IE1 stays set; the line counter
 * runs every scanline regardless of blanking). The crt0's ISR acks by READING
 * the control port ($BF) - and that read also resets the VDP's two-byte
 * address-latch state machine. If the line IRQ fires between the two bytes of
 * a gg_vdp_set_addr() control-port pair, the second byte is taken as a new
 * first byte, the VRAM address de-syncs, and one cell of your repaint lands
 * somewhere else. Per-frame writes inside wait_vblank don't need the bracket:
 * vblank has no line IRQs and the frame IRQ was already consumed by the halt
 * that woke us. */
/* PERF FOOTGUN (inherited from the SMS example, found the slow way): per-cell
 * gg_set_tilemap_cell redoes the 4-OUT address setup for every cell - over a
 * full screen that's seconds of black. Set the VRAM address ONCE per row (the
 * data port autoincrements through the row's 64 bytes) and stream. We paint
 * all 32 columns (not just the visible 20): the off-window cells scroll INTO
 * view as R8 drifts the field. */
static const uint8_t hills[96] = {
  /* slope */
  0x01,0x00,0x00,0x01,0x03,0x01,0x01,0x02,0x07,0x03,0x03,0x04,0x0F,0x07,0x07,0x08,
  0x1F,0x0F,0x0F,0x10,0x3F,0x1F,0x1F,0x20,0x7F,0x3F,0x3F,0x40,0xFF,0x7F,0x7F,0x80,
  /* slope */
  0x80,0x00,0x00,0x80,0xC0,0x80,0x80,0x40,0xE0,0xC0,0xC0,0x20,0xF0,0xE0,0xE0,0x10,
  0xF8,0xF0,0xF0,0x08,0xFC,0xF8,0xF8,0x04,0xFE,0xFC,0xFC,0x02,0xFF,0xFE,0xFE,0x01,
  /* hills */
  0xFF,0xFF,0xFF,0x00,0xFF,0xFF,0xFF,0x00,0xFF,0xFF,0xFF,0x00,0xFF,0xFF,0xFF,0x00,
  0xFF,0xFF,0xFF,0x00,0xFF,0xFF,0xFF,0x00,0xFF,0xFF,0xFF,0x00,0xFF,0xFF,0xFF,0x00,
};
static uint8_t field_tile(uint8_t r, uint8_t c) {
  static const uint8_t ridge[16] = { 17,16,15,14,13,13,14,15,16,17,17,16,15,15,16,17 };
  uint8_t g = ground_row[c];
  if (r && r == plat_row[c]) return BG_GRASS;        /* one-way floating slab  */
  if (g != NO_GROUND) {
    if (r == g) return BG_GRASS;                /* ground surface         */
    if (r > g) return BG_DIRT;                  /* ground body            */
  }
  if (r >= ridge[c & 15] && r < 19) {
    if (r > ridge[c & 15]) return 52;
    return ridge[(c + 1) & 15] <= r ? 50 : 51;
  }
  /* sparse clouds in the visible sky band - add/compare counters, no division */
  if (r >= 7 && r <= 11 && ((uint8_t)(r * 7 + c * 5) & 15) == 0) return BG_CLOUD;
  return 0;                                     /* sky                    */
}

static void paint_rows(uint8_t from_row) {
  uint8_t r, c;
  for (r = from_row; r < 24; r++) {
    gg_vdp_set_addr((uint16_t)(0x3800 + (uint16_t)r * 64), VDP_VRAM_WRITE);
    for (c = 0; c < 32; c++) {
      PORT_VDP_DATA = field_tile(r, c);   /* name-table entry low byte */
      PORT_VDP_DATA = 0;                  /* high byte: flips/palette/priority */
    }
  }
}

/* Display off. The title uses spare tiles 64..95. Stretch each glyph
 * to two rows and shade the lower edge. Spaces get a blank tile. */
static void draw_logo(uint8_t row) {
  uint8_t x = (32 - (sizeof(GAME_TITLE)-1)) / 2;
  uint8_t i, y, glyph, bits, shadow, last, tile = 64;
  for (i = 0; GAME_TITLE[i]; ++i) {
    glyph = font_tile(GAME_TITLE[i]);
    gg_vdp_set_addr((uint16_t)tile * 32, VDP_VRAM_WRITE);
    last = 0;
    for (y = 0; y < 16; y++) {
      bits = glyph ? font8[glyph - FONT_BASE][y >> 1] : 0;
      shadow = (last >> 1) & ~bits;
      PORT_VDP_DATA = (y < 8 ? bits : 0) | shadow;
      PORT_VDP_DATA = bits;
      PORT_VDP_DATA = bits | shadow;
      PORT_VDP_DATA = bits | shadow; /* entries 13, 14 and 15 */
      last = bits;
    }
    gg_set_tilemap_cell(row, x, tile++, 0);
    gg_set_tilemap_cell(row+1, x++, tile++, 0);
  }
}

static void paint_title(void) {
  __asm__("di");                    /* see IRQ-RACE FOOTGUN above */
  gg_vdp_display_off();
  paint_rows(0);                    /* the level itself is the backdrop */
  draw_logo(6);
  text_draw(8, 4, "1P START - 1");
  text_draw(10, 4, "2P TURNS - 2");
  text_draw(14, 7, "HI");
  draw_u16(14, 10, hiscore);
  gg_sprite_init();                 /* park every sprite off-screen */
  gg_sat_upload();
  gg_vdp_write_reg(8, 0);
  gg_vdp_display_on();              /* re-enables the frame IRQ too */
  __asm__("ei");                    /* interrupts back on LAST - regs are set */
}

static void paint_field(void) {
  uint8_t c;
  __asm__("di");                    /* see IRQ-RACE FOOTGUN above */
  gg_vdp_display_off();
  for (c = 0; c < 32; c++) {
    gg_set_tilemap_cell(VROW(0), c, 0, 0);          /* row 0: HUD text row */
    gg_set_tilemap_cell(VROW(1), c, 0, 0);          /* row 1: breathing room */
    gg_set_tilemap_cell(VROW(2), c, BG_HUDBAR, 0);  /* row 2: bar = divider + seam */
  }
  paint_rows(VIS_ROW0 + HUD_ROWS);
  draw_hud_labels();
  draw_hud();
  gg_sprite_init();
  gg_sat_upload();
  gg_vdp_write_reg(8, 0);
  gg_vdp_display_on();
  __asm__("ei");
}

/* ── GAME LOGIC (clay) - coins + spikes (sprite objects in the world) ──
 * Coin heights are FULL-FRAME hardware Y, all inside the playfield band
 * [VIS_Y0+HUD_PX .. VIS_Y1] = [48..167]. */
static const uint8_t coin_heights[4] = { 136, 112, 88, 104 };
static void respawn_coin(uint8_t i) {
  coin_x[i] = (uint8_t)(VIS_X1 - 16 + (random8() & 15));  /* enter at window right */
  coin_y[i] = coin_heights[random8() & 3];
}

static void try_spawn_spike(uint8_t i) {
  /* Anchor only over ground: an inactive spike rolls a low per-frame chance,
   * and only spawns if the level column entering at the window's right edge
   * has ground under it (never floats over a pit). */
  uint8_t c = (uint8_t)(VIS_X1 + scroll_x) >> 3;
  if (ground_row[c] == NO_GROUND) return;
  if (random8() > 4) return;
  spike_x[i] = VIS_X1 - 8;
  spike_active[i] = 1;
}

/* ── GAME LOGIC (clay) - start a turn / a run / end a run ── */
static void begin_turn(void) {
  /* NO direct VRAM writes here - this runs mid-frame from kill_player()
   * (active display). The HUD change goes through hud_dirty and lands in the
   * next vblank; the level needs no repaint (it's 256-px periodic and
   * scroll_x=0 just snaps the window back to the start). */
  px = VIS_X0 + 16;
  py_q44 = (uint16_t)(GROUND_TOP - 8) << 4;
  vy_q44 = 0;
  ledge_grace = jump_buffer = 0;
  on_ground = 1;
  scroll_x = 0;
  dist_sub = 0;
  coin_x[0] = VIS_X0 +  40; coin_y[0] = 136;   /* col 11 (ground) area     */
  coin_x[1] = VIS_X0 +  88; coin_y[1] = 112;   /* over the mid slab        */
  coin_x[2] = VIS_X0 + 136; coin_y[2] =  88;   /* high, near the loop      */
  spike_x[0] = VIS_X0 +  56; spike_active[0] = 1;   /* col 13 (ground)     */
  spike_x[1] = VIS_X0 +  88; spike_active[1] = 1;   /* col 17 (ground)     */
  turn_pause = 48;                         /* "P1/P2 ready" breather      */
  prev_pad = 0xFF;                         /* swallow held buttons across *
                                            * the turn change             */
  hud_dirty = 1;                           /* shows the new P#/lives      */
}

static void start_game(uint8_t players) {
  two_player = players;
  cur_player = 0;
  p_score[0] = p_score[1] = 0;
  p_lives[0] = START_LIVES;
  p_lives[1] = players ? START_LIVES : 0;
  paint_field();                           /* display-off repaint - safe  */
  begin_turn();
  sfx_tone(0, 254, 8);                     /* start jingle (A4)           */
  state = ST_PLAY;
}

static void game_over(void) {
  uint16_t best = p_score[0];
  if (two_player && p_score[1] > best) best = p_score[1];
  if (best > hiscore) {
    hiscore = best;
    hiscore_save(hiscore);  /* cart RAM (real hardware); WRAM copy is live */
  }
  sfx_noise(20);
  state = ST_OVER;
  over_step = 4;             /* results text, one piece per vblank - each
                             * draw_u16 is 5 software divisions, and the
                             * vblank→split budget only fits one (see the
                             * BUDGET FOOTGUN at the main loop) */
}

/* ── GAME LOGIC (clay) - death + alternating-turn handoff ── */
static void kill_player(void) {
  uint8_t other;
  sfx_noise(14);
  if (p_lives[cur_player] > 0) --p_lives[cur_player];
  if (two_player) {
    other = cur_player ^ 1;
    if (p_lives[other] > 0) cur_player = other;          /* swap turns   */
    else if (p_lives[cur_player] == 0) { game_over(); return; }
  } else if (p_lives[0] == 0) {
    game_over();
    return;
  }
  begin_turn();
}

/* ── GAME LOGIC (clay) - landing probe against the column map ──────────────
 * One-way platforms, classic style: only catch the player while FALLING
 * through a narrow window at the surface. The window is 6 px tall - top-1
 * (the standing snap parks feet at top, and gravity's sub-pixel trickle
 * doesn't move the integer Y every frame; without the -1 slack the player
 * "stands" with on_ground=0 most frames, so jumps only register on lucky
 * frames and the idle/jump sprite flickers) through top+4 (so a 5 px/frame
 * terminal-velocity fall can't step over it). */
static uint8_t land_top(uint8_t c, uint8_t feet) {
  uint8_t r, top;
  r = plat_row[c];
  if (r) {
    top = (uint8_t)(r << 3);
    if ((uint8_t)(feet + 1) >= top && feet <= (uint8_t)(top + 4)) return top;
  }
  r = ground_row[c];
  if (r != NO_GROUND) {
    top = (uint8_t)(r << 3);
    if ((uint8_t)(feet + 1) >= top && feet <= (uint8_t)(top + 4)) return top;
  }
  return 0;
}

/* Stage the SAT shadow for this frame. Inactive slots park at Y=$E0 (below
 * the 192-line area AND below the LCD window). NEVER park at Y=$D0 - that's
 * the SAT terminator: the VDP stops scanning at the first $D0 and every later
 * slot vanishes. Slot map: 0 = player, 1-3 coins, 4-5 spikes - 6 of 64 slots;
 * mind the 8-sprites-PER-SCANLINE limit when adding rows of objects (the 9th
 * sprite on a line silently vanishes). */
static void stage_sprites(void) {
  uint8_t i, y8 = (uint8_t)(py_q44 >> 4);
  /* Blink the player during the turn-change breather. */
  uint8_t show = (turn_pause == 0 || (turn_pause & 4));
  gg_sprite_set(0, px, show ? y8 : 0xE0,
                on_ground ? T_PLAYER_IDLE : T_PLAYER_JUMP);
  for (i = 0; i < NUM_COINS; i++)
    gg_sprite_set((uint8_t)(1 + i), coin_x[i], coin_y[i], T_COIN);
  for (i = 0; i < NUM_SPIKES; i++)
    gg_sprite_set((uint8_t)(4 + i), spike_x[i], spike_active[i] ? SPIKE_Y : 0xE0, T_SPIKE);
}

void main(void) {
  uint8_t i, pad, delta, y8, feet, c0, c1, top, killed;

  /* ── HARDWARE IDIOM (load-bearing - see TROUBLESHOOTING) ──
   * Init order: VDP regs (display off) → palette → tiles → name table →
   * SAT → R10 → display on (which also enables the frame IRQ) → EI. The
   * one hard rule: EI comes LAST, after every register is in place - the
   * crt0 boots with DI and the FIRST halt would hang forever if interrupts
   * were never enabled. (paint_title's trailing __asm__("ei") IS that final
   * step here - every repaint ends by re-arming interrupts.) */
  gg_vdp_init();                     /* R0=0x36 already has IE1 (line IRQ) set */
  gg_load_palette(palette);
  load_font();
  gg_load_tiles(50*32, hills, sizeof(hills));
  gg_load_tiles((uint16_t)(BG_GRASS * 32), deco_tiles, 128);
  gg_load_tiles(0x2000, sprite_tiles, 32 * 4);
  gg_sprite_init();
  sfx_init();
  music_init();
  music_play(2);

  /* R10 = SPLIT_LINE arms the line counter: IRQ at the last bar line -
   * scanline 47 in FULL-FRAME terms (window top 24 + HUD 24 - 1). Set
   * once - it reloads itself every underflow. */
  gg_vdp_write_reg(10, SPLIT_LINE);

  hiscore = hiscore_load();          /* cart RAM if present - else 0 */
  state = ST_TITLE;
  paint_title();                     /* ...ends with EI: interrupts live now */

  for (;;) {
    if (state == ST_TITLE) {
      /* ── GAME LOGIC (clay) - title: button 1 = 1P, button 2 = 2P turns ── */
      wait_vblank();
      sfx_update();
      music_update();
      pad = gg_joypad_read();
      if ((pad & JOY_B1) && !(prev_pad & JOY_B1)) start_game(0);
      else if ((pad & JOY_B2) && !(prev_pad & JOY_B2)) start_game(1);
      prev_pad = pad;
      continue;
    }

    if (state == ST_OVER) {
      /* Freeze the final frame; button 1 or 2 returns to the title. */
      wait_vblank();
      if (over_step) {               /* deferred draws - one per vblank   */
        if (over_step == 4) text_draw(8, 6, "GAME OVER");
        else if (over_step == 3) { text_draw(10, 4, "P1"); draw_u16(10, 8, p_score[0]); }
        else if (over_step == 2) { if (two_player) { text_draw(12, 4, "P2"); draw_u16(12, 8, p_score[1]); } }
        else draw_hud();             /* show the (possibly new) hi-score  */
        over_step--;
      }
      wait_split();                  /* keep the HUD/field split alive */
      sfx_update();
      music_update();
      pad = gg_joypad_read();
      if ((pad & (JOY_B1 | JOY_B2)) && !(prev_pad & (JOY_B1 | JOY_B2))) {
        state = ST_TITLE;
        paint_title();
      }
      prev_pad = pad;
      continue;
    }

    /* ── ST_PLAY ─────────────────────────────────────────────────────────
     * Frame shape: [vblank: SAT + HUD writes, R8=0] → [line IRQ at the bar:
     * R8=-scroll] → [rest of frame: game logic]. VRAM traffic stays inside
     * vblank; logic runs while the VDP draws the field.
     *
     * BUDGET FOOTGUN (inherited from the GG shmup, which found it the hard
     * way): everything between wait_vblank() and wait_split() must finish
     * before the line IRQ at scanline 47 - vblank (70 lines) + the 47 lines
     * above the split ≈ 27k cycles (BIGGER than the SMS's: the 24 never-shown
     * border lines are free). The SAT upload eats ~7k of that. An
     * unconditional draw_hud() here (10 software 16-bit divisions for the
     * digits) blows the budget EVERY frame: the seam slips to a later reload
     * of the line counter and the top of the level renders unscrolled in
     * jittery stripes. Hence the dirty flag - the HUD only redraws on the
     * frame after the score/lives/player actually changed. */
    wait_vblank();
    gg_sat_upload();                 /* shadow SAT staged at end of last frame */
    if (hud_dirty) {
      hud_dirty = 0;
      draw_hud();
    }
    sfx_update();
    music_update();
    wait_split();                    /* the line-interrupt split - every frame */

    if (turn_pause) {                /* freeze gameplay, keep the frame consistent */
      --turn_pause;
      stage_sprites();               /* blink runs; SAT stays fresh */
      continue;
    }

    /* ── GAME LOGIC (clay) from here down ──────────────────────────────
     * Input - the CURRENT player's pad (alternating turns: P2 is on port B).
     * Past SCROLL_WALL the world scrolls instead of the player (the camera
     * never scrolls back - the classic one-way camera). */
    pad = cur_player ? gg_joypad_read_p2() : gg_joypad_read();
    delta = 0;
    if (pad & JOY_RIGHT) {
      if (px < SCROLL_WALL) px = (uint8_t)(px + MOVE_SPEED);
      else { scroll_x = (uint8_t)(scroll_x + MOVE_SPEED); delta = MOVE_SPEED; }
    }
    if ((pad & JOY_LEFT) && px > VIS_X0 + 8) px = (uint8_t)(px - MOVE_SPEED);
    /* Count presses just before landing and just after leaving a ledge. */
    if (on_ground) ledge_grace = 5;
    else if (ledge_grace) --ledge_grace;
    if ((pad & JOY_B1) && !(prev_pad & JOY_B1)) jump_buffer = 6;
    else if (jump_buffer) --jump_buffer;
    if (jump_buffer && ledge_grace) {
      jump_buffer = ledge_grace = 0;
      vy_q44 = JUMP_VEL_Q44;
      on_ground = 0;
      /* Voice 2 doubles as the SFX channel: the whoop steals the bass for a
       * few frames, then sfx_update() silences it and the tracker re-tones it
       * on its next step - classic "sfx wins" arbitration. */
      sfx_tone(0, 220, 6);
    }
    prev_pad = pad;

    /* World objects drift left as the level scrolls (world-anchored). */
    if (delta) {
      dist_sub = (uint8_t)(dist_sub + delta);
      if (dist_sub >= 64) {                              /* distance pay  */
        dist_sub -= 64;
        ++p_score[cur_player];
        hud_dirty = 1;
      }
      for (i = 0; i < NUM_COINS; i++) {
        if (coin_x[i] < VIS_X0 + delta) respawn_coin(i);
        else coin_x[i] = (uint8_t)(coin_x[i] - delta);
      }
      for (i = 0; i < NUM_SPIKES; i++) {
        if (!spike_active[i]) continue;
        if (spike_x[i] < VIS_X0 + delta) spike_active[i] = 0;
        else spike_x[i] = (uint8_t)(spike_x[i] - delta);
      }
    }
    for (i = 0; i < NUM_SPIKES; i++)
      if (!spike_active[i]) try_spawn_spike(i);

    /* Physics: gravity + sub-pixel Y. */
    if (!(pad & JOY_B1) && vy_q44 < -29) vy_q44 = -29; /* short hop */
    if (vy_q44 < MAX_VY_Q44) vy_q44 += GRAVITY_Q44;
    py_q44 = (uint16_t)(py_q44 + (int16_t)vy_q44);
    y8 = (uint8_t)(py_q44 >> 4);

    /* Fell into a pit (below the window bottom) → lose the turn. */
    if (y8 >= PIT_KILL_Y) {
      kill_player();
      continue;
    }

    /* Landing - probe the two level columns under the player's feet. The
     * name table is the full 256-px plane shifted by R8 = -scroll_x, so the
     * WORLD column under full-frame screen pixel `px` is (px + scroll_x) >> 3
     * (& 31 via the uint8 wrap) - same formula the SMS uses, with px already
     * in full-frame hardware units (VIS_X0 is baked into px, not subtracted). */
    if (vy_q44 >= 0) {
      feet = (uint8_t)(y8 + 8);
      c0 = (uint8_t)(px + scroll_x) >> 3;
      c1 = (uint8_t)(px + scroll_x + 7) >> 3;
      top = land_top(c0, feet);
      if (top == 0) top = land_top(c1, feet);
      if (top) {
        py_q44 = (uint16_t)(top - 8) << 4;
        vy_q44 = 0;
        if (!on_ground) sfx_tone(0, 400, 2);             /* landing thud  */
        on_ground = 1;
      } else {
        on_ground = 0;                                   /* walked off    */
      }
    }

    /* Coins (collect) + spikes (death). */
    for (i = 0; i < NUM_COINS; i++) {
      if (dist8(coin_x[i], px) < 8 && dist8(coin_y[i], y8) < 8) {
        p_score[cur_player] += 10;
        sfx_tone(0, 140, 4);                             /* coin ping     */
        hud_dirty = 1;
        respawn_coin(i);
      }
    }
    killed = 0;
    for (i = 0; i < NUM_SPIKES; i++) {
      if (!spike_active[i]) continue;
      if (dist8(spike_x[i], px) < 7 && dist8(SPIKE_Y, y8) < 7) {
        killed = 1;
        break;
      }
    }
    if (killed) kill_player();

    /* Stage the SAT shadow NOW (RAM only - cheap, any time); the actual VRAM
     * upload waits for the next vblank at the top of the loop. */
    stage_sprites();
  }
}
