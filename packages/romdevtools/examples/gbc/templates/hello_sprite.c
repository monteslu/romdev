/* Star Hopper. Move with the D-pad. Hold B to boost, tap A to chirp.
 * Staging the rocket and flame in shadow OAM keeps all movement outside vblank. */
#include "gb_hardware.h"
#include "gb_runtime.h"

/* Each row uses two interleaved bitplanes. Tile 0 is clear. */
static const uint8_t tiles[][16] = {
  { 0 },
  { /* rocket */
    0x18, 0x18, 0x18, 0x18, 0x18, 0x3C, 0x5A, 0x66,
    0x5A, 0x66, 0x66, 0xFF, 0xBD, 0xDB, 0x81, 0x24,
  },
  { /* star */
    0x00, 0x00, 0x08, 0x00, 0x08, 0x00, 0x36, 0x08,
    0x08, 0x00, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00,
  },
  { /* horizon */
    0xFF, 0x00, 0x00, 0xFF, 0x7E, 0xFF, 0x7E, 0xFF,
    0x7E, 0x81, 0x00, 0xFF, 0xFF, 0x00, 0x00, 0x00,
  },
  { /* jet */
    0x00, 0x18, 0x18, 0x18, 0x24, 0x18, 0x3C, 0x00,
    0x18, 0x00, 0x18, 0x00, 0x00, 0x00, 0x00, 0x00,
  },
  { /* antenna tower */
    0x10, 0x00, 0x00, 0x10, 0x00, 0x38, 0x28, 0x38,
    0x00, 0x7C, 0x44, 0x7C, 0x00, 0x7C, 0x00, 0xFF,
  },
  { /* hangar */
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x7E, 0x00, 0xFF, 0xAA, 0xFF, 0x00, 0xFF,
  },
};

/* BGR555, low byte first. Bit 7 makes the index advance on each write. */
static void palettes(void) {
  static const uint16_t bg[4] = { 0x1801, 0x3D07, 0x6F06, 0x7FF9 };
  static const uint16_t obj[4] = { 0, 0x1118, 0x02FF, 0x7FFF };
  uint8_t i;
  BCPS = OCPS = 0x80;
  for (i = 0; i < 4; i++) {
    BCPD = (uint8_t)bg[i];
    BCPD = (uint8_t)(bg[i] >> 8);
    OCPD = (uint8_t)obj[i];
    OCPD = (uint8_t)(obj[i] >> 8);
  }
}

void main(void) {
  uint8_t x = 76, y = 68, pad, prev = 0, steps, attr = 0, r, c;
  volatile uint8_t *map = BG_MAP_0;
  lcd_init_default();  /* installs the OAM DMA routine in HRAM */
  enable_vblank_irq();
  sound_init();
  wait_vblank();
  LCDC = 0;
  memcpy_vram((void *)0x8000, tiles, sizeof(tiles));
  BGP = 0x1B;
  OBP0 = 0x1B;
  palettes();
  for (r = 0; r < 18; r++) {
    for (c = 0; c < 20; c++)
      *map++ = (r == 17) ? 3 : (r == 16) ? (c % 3 ? 6 : 5) :
               ((r * 11 + c * 7) & 15) == 0 ? 2 : 0;
    map += 12;
  }
  oam_clear();
  oam_dma_flush();
  LCDC = LCDC_LCD_ON | LCDC_BG_ON | LCDC_TILE_DATA_LO | LCDC_OBJ_ON;

  for (;;) {
    wait_vblank();
    oam_dma_flush();
    pad = joypad_read();
    steps = (pad & PAD_B) ? 2 : 1;
    while (steps--) {
      if ((pad & PAD_LEFT) && x) --x;
      if ((pad & PAD_RIGHT) && x < 152) ++x;
      if ((pad & PAD_UP) && y) --y;
      if ((pad & PAD_DOWN) && y < 120) ++y;
    }
    if ((pad & PAD_A) && !(prev & PAD_A)) {
      NR10 = 0x26; NR11 = 0x80; NR12 = 0x94;
      NR13 = 0x0B; NR14 = 0x86; /* rising pulse sweep */
    }
    prev = pad;
    attr ^= 0x40; /* flip the flame vertically on alternate frames */
    oam_set(0, y + 16, x + 8, 1, 0);
    oam_set(1, (pad & PAD_B) ? y + 24 : 0, x + 8, 4, attr);
  }
}
