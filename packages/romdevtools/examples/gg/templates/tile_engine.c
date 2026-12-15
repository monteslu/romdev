/* ── tile_engine.c - SMS tile-map starter ───────────────────────────
 *
 * 32×24 tile world drawn on the SMS BG plane with a walking player
 * sprite + AABB collision against solid tile indices.
 *
 * SMS BG name table is at VRAM $3800 - 32 cells wide × 28 rows × 2
 * bytes per cell. Only 24 rows are visible in mode 4. Each name-table
 * entry packs: tile_index (10 bits across two bytes) + h/v flip +
 * palette + priority.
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

#define WORLD_W 32
#define WORLD_H 24

#define T_OPEN  0
#define T_WALL  1
#define T_SPR   0   /* sprite tile uses sprite-tile-bank (R6=0xFF → $2000) */

/* ── Game Gear visible viewport ──────────────────────────────────────
 * The 32x24 name table fills the whole 256x192 frame, but only the
 * centered 160x144 SHOWS: fetch pixels [VIS_X0..VIS_X1] x [VIS_Y0..VIS_Y1]
 * (tile columns 6..25, rows 3..20). Place the player sprite inside it. */
#define VIS_X0  48
#define VIS_Y0  24
#define VIS_X1  207   /* 48 + 160 - 1 */
#define VIS_Y1  167   /* 24 + 144 - 1 */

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

static const uint8_t bg_tiles[32 * 2] = {
  /* floor */
  0x00,0x80,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
  /* turquoise brick */
  0x00,0xFF,0xFF,0xFF,0x00,0xFF,0xFE,0x80,0x00,0xFF,0xF6,0x80,0x00,0xFF,0x00,0x00,
  0x00,0xFF,0xFF,0xFF,0x00,0xFF,0xEF,0x00,0x00,0xFF,0xCF,0x00,0x00,0xFF,0x00,0x00,
};

static const uint8_t sprite_tile[32] = {
  /* runner */
  0x00,0x00,0x00,0x3C,0x18,0x18,0x00,0x66,0x3E,0x3E,0x1E,0x5F,0x34,0x34,0x14,0xDF,
  0x3E,0x3E,0x1E,0x5F,0x18,0x18,0x00,0x26,0x24,0x24,0x00,0x5A,0x00,0x00,0x00,0x66,
};

static uint8_t world[WORLD_H][WORLD_W];

static void world_build(void) {
  uint8_t y, x;
  for (y = 0; y < WORLD_H; y++) {
    for (x = 0; x < WORLD_W; x++) {
      world[y][x] = (x == 0 || x == WORLD_W - 1
                     || y == 0 || y == WORLD_H - 1) ? T_WALL : T_OPEN;
    }
  }
  /* The GG shows just columns 6..25 and rows 3..20 of this map. */
  for (x = 6; x <= 25; ++x) world[3][x] = world[20][x] = T_WALL;
  for (y = 3; y <= 20; ++y) world[y][6] = world[y][25] = T_WALL;
  /* The middle corridor has an exit at either end. */
  for (x = 4; x < 12; x++) world[10][x] = T_WALL;
  for (x = 16; x < 24; x++) world[14][x] = T_WALL;
  for (x = 6; x < 10; x++)  world[6][x]  = T_WALL;
}

static void world_draw(void) {
  uint8_t y, x;
  for (y = 0; y < WORLD_H; y++) {
    for (x = 0; x < WORLD_W; x++) {
      gg_set_tilemap_cell(y, x, world[y][x], 0);
    }
  }
}

static uint8_t solid_at(int16_t px, int16_t py) {
  int16_t tx = px >> 3;
  int16_t ty = py >> 3;
  if (tx < 0 || tx >= WORLD_W || ty < 0 || ty >= WORLD_H) return 1;
  return world[ty][tx] != T_OPEN;
}

/* Tag the moving beacon. Each pickup moves it to another open tile. */
static const uint8_t beacons[] = {
  /* sun */
  0x00,0x3C,0x00,0x00,0x3C,0x7E,0x3C,0x3C,0x46,0xFF,0x46,0x46,0x42,0xFF,0x42,0x5A,
  0x42,0xFF,0x42,0x5A,0x42,0xFF,0x42,0x42,0x18,0x7E,0x18,0x5A,0x00,0x3C,0x00,0x3C,
};
void main(void) {
  static const uint8_t bx[4] = { 128,160,80,112 };
  static const uint8_t by[4] = { 88,128,56,104 };
  uint8_t target = 0;
  /* Start the player inside the visible window (tile ~10,10 = pixel 80,80). */
  int16_t px = 80, py = 88;

  gg_vdp_init();
  gg_load_palette(palette);
  /* BG tiles at VRAM $0000 (R4 = 0xFF). Two tiles = 64 bytes. */
  gg_load_tiles(0x0000, bg_tiles, 64);
  /* Sprite tile at VRAM $2000. */
  gg_load_tiles(0x2000, sprite_tile, 32);

  gg_load_tiles(0x2020, beacons, 32);
  world_build();
  world_draw();

  gg_sprite_init();
  sfx_init();
  sfx_tone(0, 220, 12);
  gg_sprite_set(0, (uint8_t)px, (uint8_t)py, 0);
  gg_sat_upload();

  gg_vdp_display_on();

  do {
    uint8_t pad;
    int16_t nx, ny;
    gg_vblank_wait();
    sfx_update();
    gg_sprite_set(0, (uint8_t)px, (uint8_t)py, 0);
    if (px + 6 >= bx[target] && px <= bx[target] + 6
        && py + 6 >= by[target] && py <= by[target] + 6) {
      target = (target + 1) & 3;
      sfx_tone(0, 220 - 24*target, 8);
    }
    gg_sprite_set(1, bx[target], by[target], 1);
    gg_sat_upload();

    pad = gg_joypad_read();
    nx = px; ny = py;
    if (pad & JOY_LEFT)  nx = (int16_t)(px - 1);
    if (pad & JOY_RIGHT) nx = (int16_t)(px + 1);
    if (pad & JOY_UP)    ny = (int16_t)(py - 1);
    if (pad & JOY_DOWN)  ny = (int16_t)(py + 1);

    if (!solid_at(nx, py) && !solid_at(nx + 7, py)
        && !solid_at(nx, py + 7) && !solid_at(nx + 7, py + 7))
      px = nx;
    if (!solid_at(px, ny) && !solid_at(px + 7, ny)
        && !solid_at(px, ny + 7) && !solid_at(px + 7, ny + 7))
      py = ny;
  } while (1);
}
