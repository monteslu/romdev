/* Sun vault. Follow the corridor to the right, gather the three
 * suns and backtrack through either door. A chime marks each pickup.
 * Room maps contain only terrain. Sun positions are a separate layer. */
#include "gb_hardware.h"
#include "gb_runtime.h"

/* Each row uses two interleaved bitplanes. Tile 0 is clear. */
static const uint8_t tiles[][16] = {
  { 0 },
  { /* slate */
    0xFF, 0x00, 0x80, 0x00, 0x80, 0x00, 0x80, 0x00,
    0x80, 0x00, 0x80, 0x00, 0x80, 0x00, 0x80, 0x00,
  },
  { /* brick */
    0xFE, 0xFF, 0x01, 0xFE, 0x21, 0xDE, 0xFF, 0x00,
    0xEF, 0xFF, 0x10, 0xEF, 0x91, 0x6E, 0xFF, 0x00,
  },
  { /* portal */
    0x00, 0x00, 0x00, 0x20, 0x00, 0x30, 0x10, 0x38,
    0x10, 0x38, 0x00, 0x30, 0x00, 0x20, 0x00, 0x00,
  },
  { /* hero */
    0x3C, 0x00, 0x66, 0x18, 0x5F, 0x3E, 0xDF, 0x34,
    0x5F, 0x3E, 0x26, 0x18, 0x5A, 0x24, 0x66, 0x00,
  },
  { /* sun */
    0x00, 0x3C, 0x3C, 0x7E, 0x46, 0xFF, 0x5A, 0xE7,
    0x5A, 0xE7, 0x42, 0xFF, 0x5A, 0x3C, 0x3C, 0x00,
  },
};

/* BGR555, low byte first. Bit 7 makes the index advance on each write. */
static void palettes(void) {
  static const uint16_t bg[4] = { 0x2002, 0x2CC6, 0x456B, 0x62D3 };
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

#define COLS 20
#define ROWS 18
#define ROOMS 3

static const uint8_t rooms[ROOMS][ROWS * COLS] = {
  /* Room 0: a corridor - door on right */
  {
    2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,3,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,3,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,
  },
  /* Room 1: open hall - doors left and right */
  {
    2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,2,2,2,2,2,2,2,2,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    3,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,3,
    3,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,3,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,2,2,2,2,2,2,2,2,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,
  },
  /* Room 2: end room - door on left only */
  {
    2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,2,2,2,2,2,1,1,1,1,2,2,2,2,2,1,1,2,
    2,1,1,2,1,1,1,2,1,1,1,1,2,1,1,1,2,1,1,2,
    2,1,1,2,1,1,1,2,1,1,1,1,2,1,1,1,2,1,1,2,
    2,1,1,2,2,1,2,2,1,1,1,1,2,2,1,2,2,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    3,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    3,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,2,2,1,2,2,1,1,1,1,2,2,1,2,2,1,1,2,
    2,1,1,2,1,1,1,2,1,1,1,1,2,1,1,1,2,1,1,2,
    2,1,1,2,1,1,1,2,1,1,1,1,2,1,1,1,2,1,1,2,
    2,1,1,2,2,2,2,2,1,1,1,1,2,2,2,2,2,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,
    2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,
  },
};
static void render_room(uint8_t room) {
  uint8_t y;
  for (y = 0; y < ROWS; y++)
    memcpy_vram(BG_MAP_0 + y*32, rooms[room] + y*COLS, COLS);
}

static uint8_t inside(uint8_t room, uint8_t x, uint8_t y) {
  if (x >= 160 || y >= 144) return 0;
  return rooms[room][(y >> 3)*COLS + (x >> 3)] != 2;
}

void main(void) {
  static const uint8_t sx[3] = { 120, 80, 40 };
  static const uint8_t sy[3] = { 72, 24, 40 };
  uint8_t x = 80, y = 72, nx, ny, room = 0, pad, mask = 0, bit, notes = 0;
  lcd_init_default();  /* installs the OAM DMA routine in HRAM */
  enable_vblank_irq();
  sound_init();
  wait_vblank();
  LCDC = 0;
  memcpy_vram((void *)0x8000, tiles, sizeof(tiles));
  BGP = 0x1B;
  OBP0 = 0x1B;
  palettes();
  render_room(room);
  oam_clear();
  oam_dma_flush();
  LCDC = LCDC_LCD_ON | LCDC_BG_ON | LCDC_TILE_DATA_LO | LCDC_OBJ_ON;

  for (;;) {
    wait_vblank();
    oam_dma_flush();
    pad = joypad_read();
    nx = x;
    ny = y;
    if (pad & PAD_LEFT) --nx;
    if (pad & PAD_RIGHT) ++nx;
    if (pad & PAD_UP) --ny;
    if (pad & PAD_DOWN) ++ny;
    /* Test corners per axis to slide along a wall without clipping. */
    if (inside(room,nx,y) && inside(room,nx+7,y)
        && inside(room,nx,y+7) && inside(room,nx+7,y+7)) x = nx;
    if (inside(room,x,ny) && inside(room,x+7,ny)
        && inside(room,x,ny+7) && inside(room,x+7,ny+7)) y = ny;

    /* Only a door admits the entire sprite into either edge column.
     * Enter one tile in so the return trip requires a deliberate turn. */
    if (x == 0 || x == 152) {
      if (x == 0) { --room; x = 144; }
      else { ++room; x = 8; }
      wait_vblank();
      LCDC = 0;
      render_room(room);
      LCDC = LCDC_LCD_ON | LCDC_BG_ON | LCDC_TILE_DATA_LO | LCDC_OBJ_ON;
      sound_play_tone(1, 1547, 22);
    }
    bit = 1 << room;
    if (!(mask & bit) && x+6 >= sx[room] && x <= sx[room]+6
        && y+6 >= sy[room] && y <= sy[room]+6) {
      mask |= bit;
      notes = 24;
    }
    if (notes) {
      if (notes == 24) sound_play_tone(2, 1798, 24);
      if (notes == 16) sound_play_tone(2, 1849, 24);
      if (notes == 8) sound_play_tone(2, mask == 7 ? 1923 : 1881, 32);
      --notes;
    }
    oam_set(0, y+16, x+8, 4, 0);
    oam_set(1, (mask & bit) ? 0 : sy[room]+16, sx[room]+8, 5, 0);
    oam_set(2, (mask & 1) ? 16 : 0, 76, 5, 0);
    oam_set(3, (mask & 2) ? 16 : 0, 84, 5, 0);
    oam_set(4, (mask & 4) ? 16 : 0, 92, 5, 0);
  }
}
