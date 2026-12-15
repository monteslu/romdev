/* ── hello_sprite.c - SMS starter (one sprite + d-pad) ──────────────
 *
 * Drives one sprite around the SMS screen with the directional pad.
 * Uses the bundled SMS runtime helpers (sms_vdp_init, sms_load_tiles,
 * sms_load_palette, sms_sprite_*, sms_vblank_wait, sms_joypad_read).
 *
 * SMS hardware notes the templates assume:
 *   - 256×192 visible area in mode 4
 *   - Sprite attribute table at VRAM $3F00 (configured by sms_vdp_init)
 *   - Sprite tile data at VRAM $2000 (R6 = 0xFB)
 *   - 64 sprite slots × 4 bytes (Y / X / tile / unused)
 *
 * Multi-file project - main.c plus the runtime .c files. Build with:
 *   build({ output: "rom", platform:"sms", language:"c",
 *                sources: { "main.c": ..., "vdp_init.c": ..., ... },
 *                includes: { "sms_hw.h": ... }})
 *
 * createProject({platform:"sms", template:"hello_sprite"}) copies all
 * the bits into your project tree.
 */
#include "sms_hw.h"
#include "sms_sfx.h"
#include <stdint.h>

extern void sms_vdp_init(void);
extern void sms_vdp_display_on(void);
extern void sms_vdp_write_reg(uint8_t reg, uint8_t value);
extern void sms_vdp_set_addr(uint16_t addr, uint8_t prefix);
extern void sms_load_palette(const uint8_t *palette);
extern void sms_load_tiles(uint16_t vram_dest, const uint8_t *src, uint16_t byte_count);
extern void sms_set_tilemap_cell(uint8_t row, uint8_t col, uint8_t tile_idx, uint8_t attr);
extern void sms_vblank_wait(void);
extern uint8_t sms_joypad_read(void);
extern void sms_sprite_init(void);
extern void sms_sprite_set(uint8_t slot, uint8_t x, uint8_t y, uint8_t tile);
extern void sms_sat_upload(void);

static const uint8_t palette[32] = {
  0x00, 0x3F, 0x14, 0x10, 0x21, 0x25, 0x24, 0x39,
  0x25, 0x3E, 0x1F, 0x1B, 0x14, 0x24, 0x3D, 0x3F,
  /* Sprite palette */
  0x00, 0x3F, 0x0F, 0x13, 0x3D, 0x1E, 0x25, 0x14,
  0x00, 0x34, 0x0B, 0x39, 0x12, 0x1F, 0x3D, 0x3F,
};

static const uint8_t bg_tiles[96] = {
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

static const uint8_t sprite_tile[32] = {
  /* rocket */
  0x18,0x18,0x18,0x18,0x18,0x18,0x18,0x18,0x3C,0x18,0x18,0x3C,0x66,0x5A,0x5A,0x66,
  0x66,0x5A,0x5A,0x66,0xFF,0x66,0x66,0xFF,0xDB,0xBD,0xBD,0xDB,0x24,0x81,0x81,0x24,
};

/* Fill the whole 32×28 name table with the sky and horizon. */
static void draw_bg(void) {
  uint8_t row, col;
  for (row = 0; row < 28; row++)
    for (col = 0; col < 32; col++)
      sms_set_tilemap_cell(row, col, (row == 4 || row == 19) ? 2 : ((row*3 + col) & 7) == 0, 0);
}

void main(void) {
  uint8_t x = 124;   /* mid-screen X */
  uint8_t y = 88;    /* mid-screen Y */
  uint8_t prev = 0;

  sms_vdp_init();
  sms_load_palette(palette);
  /* Star tiles → BG bank $0000, then paint the whole name table. */
  sms_load_tiles(0x0000, bg_tiles, sizeof(bg_tiles));
  draw_bg();
  /* Upload one sprite tile to VRAM $2000 (sprite tile area). */
  sms_load_tiles(0x2000, sprite_tile, 32);

  sms_sprite_init();
  sfx_init();
  sfx_tone(0, 220, 12);  /* boot chime - confirms sound works */
  sms_sprite_set(0, x, y, /*tile*/ 0);
  sms_sat_upload();

  sms_vdp_display_on();

  do {
    uint8_t pad;
    sms_vblank_wait();
    sfx_update();
    /* Stage sprite for the next frame BEFORE we read input - the SAT
     * upload below pushes the staging buffer to VRAM at vblank. */
    sms_sprite_set(0, x, y, 0);
    sms_sat_upload();

    pad = sms_joypad_read();
    if (pad & JOY_LEFT  && x > 8)       x = (uint8_t)(x - 2);
    if (pad & JOY_RIGHT && x < 248)     x = (uint8_t)(x + 2);
    if (pad & JOY_UP    && y > 0)       y = (uint8_t)(y - 2);
    if (pad & JOY_DOWN  && y < 184)     y = (uint8_t)(y + 2);
    if ((pad & JOY_B1) && !(prev & JOY_B1)) sfx_tone(0, 170, 7);
    if ((pad & JOY_B2) && !(prev & JOY_B2)) sfx_tone(0, 285, 8);
    prev = pad;
  } while (1);
}
