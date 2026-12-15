/* Pulse Wall, a minimal Game Boy (DMG) starter. A palette cycle and a single bouncing sprite.
 * Tap A or B to reverse the horizontal or vertical direction.
 * Every bounce advances a note in the chord. */
#include "gb_hardware.h"
#include "gb_runtime.h"

/* Each row uses two interleaved bitplanes. Tile 0 is clear. */
static const uint8_t tiles[][16] = {
  { 0 },
  { /* rail */
    0xFF, 0x00, 0x00, 0xFF, 0x7E, 0xFF, 0x7E, 0xFF,
    0x7E, 0x81, 0x00, 0xFF, 0xFF, 0x00, 0x00, 0x00,
  },
  { /* glint */
    0x00, 0x00, 0x08, 0x00, 0x08, 0x00, 0x36, 0x08,
    0x08, 0x00, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00,
  },
  { /* orb */
    0x00, 0x3C, 0x3C, 0x7E, 0x46, 0xFF, 0x5A, 0xE7,
    0x5A, 0xE7, 0x42, 0xFF, 0x5A, 0x3C, 0x3C, 0x00,
  },
};


void main(void) {
  static const uint16_t chord[6] = { 1547, 1650, 1714, 1798, 1750, 1714 };
  static const uint8_t pulse[4] = { 0x1B, 0x17, 0x07, 0x17 };
  volatile uint8_t *map = BG_MAP_0;
  uint8_t x = 76, y = 64, r, c, frame = 0, note = 0, pad, prev = 0;
  int8_t dx = 1, dy = 1;
  lcd_init_default();  /* installs the OAM DMA routine in HRAM */
  enable_vblank_irq();
  sound_init();
  wait_vblank();
  LCDC = 0;
  memcpy_vram((void *)0x8000, tiles, sizeof(tiles));
  BGP = 0x1B;
  OBP0 = 0x1B;
  for (r = 0; r < 18; r++) {
    for (c = 0; c < 20; c++) {
      *map++ = (r < 2 || r > 15) ? 1 : ((c + 5*r) & 7) == 0 ? 2 : 0;
    }
    map += 12; /* 20 visible columns, 32 in VRAM */
  }
  oam_clear();
  oam_dma_flush();
  LCDC = LCDC_LCD_ON | LCDC_BG_ON | LCDC_TILE_DATA_LO | LCDC_OBJ_ON;

  for (;;) {
    wait_vblank();
    oam_dma_flush();
    ++frame;
    BGP = pulse[(frame >> 4) & 3];

    pad = joypad_read();
    if ((pad & PAD_A) && !(prev & PAD_A)) dx = -dx;
    if ((pad & PAD_B) && !(prev & PAD_B)) dy = -dy;
    prev = pad;
    if (x == 0 || x == 152 || y == 16 || y == 120) {
      sound_play_tone(2, chord[note], 32);
      if (++note == 6) note = 0;
    }
    if (x == 0) dx = 1;
    if (x == 152) dx = -1;
    if (y == 16) dy = 1;
    if (y == 120) dy = -1;
    x += dx;
    y += dy;
    oam_set(0, y + 16, x + 8, 3, 0);
  }
}
