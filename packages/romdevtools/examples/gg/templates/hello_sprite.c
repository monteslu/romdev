/* ── hello_sprite.c - Game Gear starter (one sprite + d-pad) ────────
 *
 * Drives one sprite around the Game Gear screen with the directional
 * pad. Uses the bundled GG runtime helpers (gg_vdp_init, gg_load_tiles,
 * gg_load_palette, gg_sprite_*, gg_vblank_wait, gg_joypad_read).
 *
 * GG hardware notes the templates assume:
 *   - 256×192 internal frame; only the centered 160×144 region SHOWS.
 *     Keep gameplay sprites inside [VIS_X0..VIS_X1] x [VIS_Y0..VIS_Y1].
 *   - Sprite attribute table at VRAM $3F00 (configured by gg_vdp_init)
 *   - Sprite tile data at VRAM $2000 (R6 = 0xFF → SA13 set → $2000)
 *   - 64 sprite slots × 4 bytes (Y / X / tile / unused)
 *
 * Multi-file project - main.c plus the runtime .c files. Build with:
 *   build({ output: "rom", platform:"gg", language:"c",
 *                sources: { "main.c": ..., "vdp_init.c": ..., ... },
 *                includes: { "gg_hw.h": ... }})
 *
 * createProject({platform:"gg", template:"hello_sprite"}) copies all
 * the bits into your project tree.
 */
#include "gg_hw.h"
#include "gg_sfx.h"
#include <stdint.h>

extern void gg_vdp_init(void);
extern void gg_vdp_display_on(void);
extern void gg_vdp_write_reg(uint8_t reg, uint8_t value);
extern void gg_vdp_set_addr(uint16_t addr, uint8_t prefix);
extern void gg_load_palette(const uint8_t *palette);
extern void gg_load_tiles(uint16_t vram_dest, const uint8_t *src, uint16_t byte_count);
extern void gg_set_tilemap_cell(uint8_t row, uint8_t col, uint8_t tile_idx, uint8_t attr);
extern void gg_vblank_wait(void);
extern uint8_t gg_joypad_read(void);
extern void gg_sprite_init(void);
extern void gg_sprite_set(uint8_t slot, uint8_t x, uint8_t y, uint8_t tile);
extern void gg_sat_upload(void);

static const uint8_t palette[64] = {
  0x11, 0x03, 0xFF, 0x0F, 0x42, 0x06, 0x33, 0x05,
  0x24, 0x08, 0x44, 0x0A, 0x51, 0x09, 0xA7, 0x0D,
  0x75, 0x0B, 0xC9, 0x0E, 0xCF, 0x07, 0x9F, 0x05,
  0x41, 0x06, 0x53, 0x08, 0xD4, 0x0E, 0xFF, 0x0F,
  /* Sprite palette */
  0x00, 0x00, 0xFF, 0x0F, 0xCF, 0x03, 0x3F, 0x04,
  0xF4, 0x0D, 0xF8, 0x05, 0x44, 0x0A, 0x41, 0x04,
  0x10, 0x02, 0x53, 0x0F, 0x8F, 0x02, 0xA7, 0x0D,
  0x28, 0x04, 0xFF, 0x07, 0xF4, 0x0F, 0xFF, 0x0F,
};

static const uint8_t bg_tile[96] = {
  /* night sky */
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
  /* star */
  0x00,0x00,0x00,0x00,0x08,0x00,0x08,0x00,0x08,0x00,0x08,0x00,0x36,0x00,0x36,0x08,
  0x08,0x00,0x08,0x00,0x08,0x00,0x08,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
  /* horizon */
  0x00,0xFF,0x00,0x00,0x00,0xFF,0xFF,0x00,0x7E,0x81,0x81,0x7E,0x7E,0x81,0x81,0x7E,
  0x00,0xFF,0x81,0x00,0x00,0xFF,0xFF,0x00,0x00,0xFF,0x00,0x00,0x00,0x00,0x00,0x00,
};

static void draw_bg(void) {
  uint8_t row, col;
  for (row = 0; row < 28; row++)
    for (col = 0; col < 32; col++)
      gg_set_tilemap_cell(row, col, (row == 4 || row == 19) ? 2 : ((row*3 + col) & 7) == 0, 0);
}

/* ── Game Gear visible viewport ──────────────────────────────────────
 * Sprite OAM uses SMS HARDWARE coordinates (256x192 space), but the GG
 * LCD only shows the CENTER 160x144. Keep the sprite inside this box or
 * it's placed "correctly" in hardware yet INVISIBLE on screen. */
#define VIS_X0  48
#define VIS_Y0  24
#define VIS_X1  207   /* 48 + 160 - 1 */
#define VIS_Y1  167   /* 24 + 144 - 1 */

static const uint8_t sprite_tile[32] = {
  /* rocket */
  0x18,0x18,0x18,0x18,0x18,0x18,0x18,0x18,0x3C,0x18,0x18,0x3C,0x66,0x5A,0x5A,0x66,
  0x66,0x5A,0x5A,0x66,0xFF,0x66,0x66,0xFF,0xDB,0xBD,0xBD,0xDB,0x24,0x81,0x81,0x24,
};

void main(void) {
  uint8_t x = (VIS_X0 + VIS_X1 - 7) / 2;   /* center of the visible window */
  uint8_t y = (VIS_Y0 + VIS_Y1 - 7) / 2;
  uint8_t prev = 0;

  gg_vdp_init();
  gg_load_palette(palette);
  /* Star tiles → BG bank $0000, paint the whole name table. */
  gg_load_tiles(0x0000, bg_tile, sizeof(bg_tile));
  draw_bg();
  /* Upload one sprite tile to VRAM $2000 (sprite tile area). */
  gg_load_tiles(0x2000, sprite_tile, 32);

  gg_sprite_init();
  sfx_init();
  sfx_tone(0, 220, 12);  /* boot chime - confirms sound works */
  gg_sprite_set(0, x, y, /*tile*/ 0);
  gg_sat_upload();

  gg_vdp_display_on();

  do {
    uint8_t pad;
    gg_vblank_wait();
    sfx_update();
    /* Stage sprite for the next frame BEFORE we read input - the SAT
     * upload below pushes the staging buffer to VRAM at vblank. */
    gg_sprite_set(0, x, y, 0);
    gg_sat_upload();

    pad = gg_joypad_read();
    /* Clamp to the visible window so the sprite never slides off-screen. */
    if (pad & JOY_LEFT  && x > VIS_X0)      x = (uint8_t)(x - 2);
    if (pad & JOY_RIGHT && x < VIS_X1 - 8)  x = (uint8_t)(x + 2);
    if (pad & JOY_UP    && y > VIS_Y0)      y = (uint8_t)(y - 2);
    if (pad & JOY_DOWN  && y < VIS_Y1 - 8)  y = (uint8_t)(y + 2);
    if ((pad & JOY_B1) && !(prev & JOY_B1)) sfx_tone(0, 170, 7);
    if ((pad & JOY_B2) && !(prev & JOY_B2)) sfx_tone(0, 285, 8);
    prev = pad;
  } while (1);
}
