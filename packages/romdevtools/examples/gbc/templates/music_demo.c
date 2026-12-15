/* Step lights. The bundled song drives a sixteen-step display.
 * A toggles melody, B toggles bass. Left/right cue another pattern.
 * Channel 4 adds hi-hats and backbeats to the two pulse channels. */
#include "gb_hardware.h"
#include "gb_runtime.h"
#include "hUGEDriver.h"
extern const huge_song_t sample_song;

/* Each row uses two interleaved bitplanes. Tile 0 is clear. */
static const uint8_t tiles[][16] = {
  { 0 },
  { /* meter */
    0x00, 0x00, 0x7E, 0x7E, 0x00, 0x7E, 0x7E, 0x00,
    0x00, 0x00, 0x7E, 0x7E, 0x00, 0x7E, 0x7E, 0x00,
  },
  { /* cursor */
    0x00, 0x3C, 0x3C, 0x7E, 0x46, 0xFF, 0x5A, 0xE7,
    0x5A, 0xE7, 0x42, 0xFF, 0x5A, 0x3C, 0x3C, 0x00,
  },
  { /* beat */
    0x00, 0x00, 0x08, 0x00, 0x08, 0x00, 0x36, 0x08,
    0x08, 0x00, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00,
  },
  { /* rail */
    0xFF, 0x00, 0x00, 0xFF, 0x7E, 0xFF, 0x7E, 0xFF,
    0x7E, 0x81, 0x00, 0xFF, 0xFF, 0x00, 0x00, 0x00,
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
  volatile uint8_t *map = BG_MAP_0;
  uint8_t r, c, pad, prev = 0, muted = 0, tick = 0, row = 0, order = 0;
  const huge_row_t *pattern;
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
      *map++ = (r == 1 || r == 16) ? 4 : (r == 14 && (c & 3) == 2) ? 3 : 0;
    map += 12;
  }
  hUGE_init(&sample_song);
  oam_clear();
  oam_dma_flush();
  LCDC = LCDC_LCD_ON | LCDC_BG_ON | LCDC_TILE_DATA_LO | LCDC_OBJ_ON;

  for (;;) {
    wait_vblank();
    oam_dma_flush();
    pad = joypad_read();
    if ((pad & PAD_A) && !(prev & PAD_A)) {
      muted ^= 1;
      hUGE_mute_channel(HT_CH1, muted & 1 ? HT_CH_MUTE : HT_CH_PLAY);
    }
    if ((pad & PAD_B) && !(prev & PAD_B)) {
      muted ^= 2;
      hUGE_mute_channel(HT_CH2, muted & 2 ? HT_CH_MUTE : HT_CH_PLAY);
    }
    if ((pad & ~prev) & (PAD_LEFT | PAD_RIGHT)) {
      order = (order + ((pad & PAD_RIGHT) ? 1 : 3)) & 3;
      row = tick = 0;
      hUGE_set_position(order);
    }
    prev = pad;
    hUGE_dosound();
    if (!tick) {
      /* Draw one column in safe VRAM windows. One write per row, so the
       * cost does not depend on the number of notes already played. */
      uint8_t height;
      pattern = sample_song.ch1.orders[order];
      height = (pattern[row].note == HUGE_NOTE_REST || (muted & 1))
               ? 0 : 1 + (pattern[row].note & 7);
      oam_set(0, 128, 24 + 8*row, 2, 0);
      NR41 = (row & 3) == 2 ? 46 : 60;
      NR42 = (row & 3) == 2 ? 0x61 : 0x31;
      NR43 = (row & 3) == 2 ? 0x43 : 0x14;
      NR44 = 0xC0;
      map = BG_MAP_0 + 12*32 + 2 + row;
      for (r = 0; r < 8; r++) {
        while (STAT & 2) {}  /* wait for an accessible VRAM mode */
        *map = r < height ? 1 : 0;
        map -= 32;
      }
      if (++row == HUGE_ROWS_PER_PATTERN) { row = 0; order = (order + 1) & 3; }
    }
    if (++tick == sample_song.ticks_per_row) tick = 0;
  }
}
