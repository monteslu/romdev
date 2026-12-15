/* ── shmup_2p.c - SMS two-player competitive shooter ───────────────
 *
 * Two-player co-op-competitive shmup on SMS. Player 1 on PORT_JOY_A,
 * player 2 on PORT_JOY_B (via sms_joypad_read_p2(), the helper that
 * reassembles P2's split-across-$DC/$DD bit layout into the same
 * shape as P1).
 *
 * Each player has their own ship + bullet pool + score. Enemies are
 * shared; first hit wins the points.
 *
 * SMS hard limits (8 sprites/scanline, 64 sprites total). Slot layout:
 *   0     → P1 ship
 *   1     → P2 ship
 *   2..5  → P1 bullets
 *   6..9  → P2 bullets
 *   10..15 → enemies
 *   total 16 < 64 - plenty of headroom.
 */
#include "sms_hw.h"
#include "sms_sfx.h"
#include "sms_music.h"
#include <stdint.h>

extern void    sms_vdp_init(void);
extern void    sms_vdp_display_on(void);
extern void    sms_load_palette(const uint8_t *palette);
extern void    sms_load_tiles(uint16_t vram_dest, const uint8_t *src, uint16_t byte_count);
extern void    sms_set_tilemap_cell(uint8_t row, uint8_t col, uint8_t tile_idx, uint8_t attr);
extern void    sms_vblank_wait(void);
extern uint8_t sms_joypad_read(void);
extern uint8_t sms_joypad_read_p2(void);
extern void    sms_sprite_init(void);
extern void    sms_sprite_set(uint8_t slot, uint8_t x, uint8_t y, uint8_t tile);
extern void    sms_sat_upload(void);

#define MAX_BULLETS_PP 4
#define MAX_ENEMIES    6

#define T_SHIP_P1 0
#define T_SHIP_P2 1
#define T_BULLET  2
#define T_ENEMY   3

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

static void draw_bg(void) {
  uint8_t row, col;
  for (row = 0; row < 28; row++)
    for (col = 0; col < 32; col++)
      sms_set_tilemap_cell(row, col, (row == 4 || row == 19) ? 2 : ((row*3 + col) & 7) == 0, 0);
}

static const uint8_t sprite_tiles[32 * 4] = {
  /* P1 */
  0x18,0x18,0x18,0x18,0x18,0x18,0x18,0x18,0x3C,0x18,0x18,0x3C,0x66,0x5A,0x5A,0x66,
  0x66,0x5A,0x5A,0x66,0xFF,0x66,0x66,0xFF,0xDB,0xBD,0xBD,0xDB,0x24,0x81,0x81,0x24,
  /* P2 */
  0x00,0x00,0x18,0x00,0x00,0x00,0x18,0x00,0x24,0x00,0x3C,0x00,0x3C,0x18,0x7E,0x00,
  0x3C,0x18,0x7E,0x00,0x99,0x00,0xFF,0x00,0x66,0x24,0xFF,0x00,0xA5,0x81,0xA5,0x00,
  /* bolt */
  0x18,0x18,0x18,0x18,0x18,0x3C,0x18,0x18,0x18,0x3C,0x18,0x18,0x18,0x3C,0x18,0x18,
  0x00,0x18,0x00,0x00,0x00,0x18,0x00,0x18,0x00,0x18,0x00,0x18,0x00,0x00,0x00,0x00,
  /* drone */
  0x42,0x42,0x00,0x00,0x66,0x66,0x18,0x18,0x99,0x99,0x66,0x66,0xE7,0x81,0x7E,0x7E,
  0x3C,0x3C,0xC3,0xC3,0x42,0x42,0x3C,0x3C,0x42,0x42,0x18,0x18,0x00,0x00,0x81,0x81,
};

typedef struct { uint8_t x, y, alive; } Obj;
static Obj p1, p2;
static Obj p1_bullets[MAX_BULLETS_PP];
static Obj p2_bullets[MAX_BULLETS_PP];
static Obj enemies[MAX_ENEMIES];
static uint16_t score_p1, score_p2;
static uint8_t spawn_timer;

static uint8_t aabb(Obj *a, Obj *b) {
  return a->x < b->x + 8 && a->x + 8 > b->x
      && a->y < b->y + 8 && a->y + 8 > b->y;
}

static void fire(Obj *ship, Obj *pool) {
  uint8_t i;
  for (i = 0; i < MAX_BULLETS_PP; i++) {
    if (!pool[i].alive) {
      pool[i].x = ship->x;
      pool[i].y = (uint8_t)(ship->y - 8);
      pool[i].alive = 1;
      return;
    }
  }
}

/* Galois LFSR (taps $B8), period 255 -- real per-spawn randomness.
 * The old code derived the spawn column from spawn_timer, but the caller
 * resets spawn_timer just before calling here, so it was CONSTANT and
 * every enemy spawned in the same left column/lane. */
static uint8_t rng_state = 0xA5;
static uint8_t rand8(void) {
  uint8_t lsb = (uint8_t)(rng_state & 1);
  rng_state >>= 1;
  if (lsb) rng_state ^= 0xB8;
  return rng_state;
}

static void spawn(void) {
  uint8_t i;
  for (i = 0; i < MAX_ENEMIES; i++) {
    if (!enemies[i].alive) {
      enemies[i].x = (uint8_t)(rand8() % (256 - 16) + 8);
      enemies[i].y = 0;
      enemies[i].alive = 1;
      return;
    }
  }
}

void main(void) {
  uint8_t prev1 = 0, prev2 = 0;
  sms_vdp_init();
  sms_load_palette(palette);
  /* Star tiles → BG bank $0000, paint the whole name table. */
  sms_load_tiles(0x0000, bg_tiles, sizeof(bg_tiles));
  draw_bg();
  sms_load_tiles(0x2000, sprite_tiles, 32 * 4);

  p1.x = 80;  p1.y = 160; p1.alive = 1;
  p2.x = 168; p2.y = 160; p2.alive = 1;
  {
    uint8_t i;
    for (i = 0; i < MAX_BULLETS_PP; i++) p1_bullets[i].alive = 0;
    for (i = 0; i < MAX_BULLETS_PP; i++) p2_bullets[i].alive = 0;
    for (i = 0; i < MAX_ENEMIES; i++) enemies[i].alive = 0;
  }
  score_p1 = 0; score_p2 = 0; spawn_timer = 0;

  sms_sprite_init();
  sfx_init();
  music_init();
  music_play(1);
  sms_vdp_display_on();

  do {
    uint8_t pad1, pad2;
    uint8_t i, j;
    sms_vblank_wait();
    sfx_update();
    music_update();

    /* Stage SAT first. */
    sms_sprite_set(0, p1.x, p1.y, T_SHIP_P1);
    sms_sprite_set(1, p2.x, p2.y, T_SHIP_P2);
    for (i = 0; i < MAX_BULLETS_PP; i++) {
      uint8_t by = p1_bullets[i].alive ? p1_bullets[i].y : 0xE0;
      sms_sprite_set((uint8_t)(2 + i), p1_bullets[i].x, by, T_BULLET);
    }
    for (i = 0; i < MAX_BULLETS_PP; i++) {
      uint8_t by = p2_bullets[i].alive ? p2_bullets[i].y : 0xE0;
      sms_sprite_set((uint8_t)(6 + i), p2_bullets[i].x, by, T_BULLET);
    }
    for (i = 0; i < MAX_ENEMIES; i++) {
      uint8_t ey = enemies[i].alive ? enemies[i].y : 0xE0;
      sms_sprite_set((uint8_t)(10 + i), enemies[i].x, ey, T_ENEMY);
    }
    sms_sat_upload();

    pad1 = sms_joypad_read();
    pad2 = sms_joypad_read_p2();

    /* P1. */
    if (pad1 & JOY_LEFT  && p1.x > 4)        p1.x = (uint8_t)(p1.x - 2);
    if (pad1 & JOY_RIGHT && p1.x < 256 - 16) p1.x = (uint8_t)(p1.x + 2);
    if (pad1 & JOY_UP    && p1.y > 8)        p1.y = (uint8_t)(p1.y - 2);
    if (pad1 & JOY_DOWN  && p1.y < 192 - 16) p1.y = (uint8_t)(p1.y + 2);
    if ((pad1 & JOY_B1) && (!(prev1 & JOY_B1) || !(spawn_timer & 7))) { fire(&p1, p1_bullets); sfx_tone(0, 200, 4); }
    prev1 = pad1;

    /* P2. */
    if (pad2 & JOY_LEFT  && p2.x > 4)        p2.x = (uint8_t)(p2.x - 2);
    if (pad2 & JOY_RIGHT && p2.x < 256 - 16) p2.x = (uint8_t)(p2.x + 2);
    if (pad2 & JOY_UP    && p2.y > 8)        p2.y = (uint8_t)(p2.y - 2);
    if (pad2 & JOY_DOWN  && p2.y < 192 - 16) p2.y = (uint8_t)(p2.y + 2);
    if ((pad2 & JOY_B1) && (!(prev2 & JOY_B1) || !(spawn_timer & 7))) { fire(&p2, p2_bullets); sfx_tone(0, 250, 4); }
    prev2 = pad2;

    /* Update bullets. */
    for (i = 0; i < MAX_BULLETS_PP; i++) {
      if (p1_bullets[i].alive) {
        if (p1_bullets[i].y < 4) p1_bullets[i].alive = 0;
        else p1_bullets[i].y = (uint8_t)(p1_bullets[i].y - 4);
      }
      if (p2_bullets[i].alive) {
        if (p2_bullets[i].y < 4) p2_bullets[i].alive = 0;
        else p2_bullets[i].y = (uint8_t)(p2_bullets[i].y - 4);
      }
    }

    /* Update enemies. */
    for (i = 0; i < MAX_ENEMIES; i++) {
      if (!enemies[i].alive) continue;
      enemies[i].y = (uint8_t)(enemies[i].y + 1);
      if (enemies[i].y >= 192) enemies[i].alive = 0;
    }
    spawn_timer = (uint8_t)(spawn_timer + 1);
    if (spawn_timer >= 28) { spawn_timer = 0; spawn(); }

    /* Collisions - P1 bullets first, then P2 (gameplay-symmetric tie-break
     * by player order; for true symmetry, alternate the order each frame). */
    for (j = 0; j < MAX_ENEMIES; j++) {
      if (!enemies[j].alive) continue;
      for (i = 0; i < MAX_BULLETS_PP; i++) {
        if (p1_bullets[i].alive && aabb(&p1_bullets[i], &enemies[j])) {
          p1_bullets[i].alive = 0;
          enemies[j].alive = 0;
          if (score_p1 < 65500u) score_p1 = (uint16_t)(score_p1 + 10);
          sfx_noise(8);
          break;
        }
      }
      if (!enemies[j].alive) continue;
      for (i = 0; i < MAX_BULLETS_PP; i++) {
        if (p2_bullets[i].alive && aabb(&p2_bullets[i], &enemies[j])) {
          p2_bullets[i].alive = 0;
          enemies[j].alive = 0;
          if (score_p2 < 65500u) score_p2 = (uint16_t)(score_p2 + 10);
          sfx_noise(8);
          break;
        }
      }
    }
  } while (1);
}
