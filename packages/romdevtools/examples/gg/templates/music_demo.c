/* ── music_demo.c - Game Gear music_demo template ──────────────────
 *
 * Plays melody on PSG channel 2 with bass on 1 via gg_music, and
 * fires a "pew" sfx tone on PSG channel 0 via gg_sfx when the player
 * presses button 1. Controls:
 *
 *   D-pad LEFT / RIGHT  → switch song (0 / 1 / 2)
 *   D-pad UP            → stop music
 *   D-pad DOWN          → restart current song
 *   BUTTON 1            → SFX "pew" (does not interrupt music)
 *
 * Visible viewport notes (GG-specific):
 *   The GG screen shows only the centered 160×144 region of the SMS
 *   256×192 framebuffer. That maps to screen X ∈ [48, 207] and screen
 *   Y ∈ [24, 167]. All visible UI in this demo lives in that band.
 *
 * Wire-up: gg_music shares the SN76489 PSG with gg_sfx. We hand them
 * different channels (sfx_tone uses 0, sfx_noise uses 3, gg_music
 * owns 2) so they can coexist without stepping on each other.
 *
 * Multi-file project - main.c + the GG runtime + gg_music + gg_sfx.
 */
#include "gg_hw.h"
#include "gg_sfx.h"
#include "gg_music.h"
#include <stdint.h>

extern void gg_vdp_init(void);
extern void gg_vdp_display_on(void);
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

static const uint8_t sprite_tiles[32 * 3] = {
  /* inactive */
  0x3C,0x00,0x00,0x3C,0x7E,0x3C,0x3C,0x7E,0xFF,0x46,0x46,0xFF,0xE7,0x5A,0x5A,0xE7,
  0xE7,0x5A,0x5A,0xE7,0xFF,0x42,0x42,0xFF,0x3C,0x5A,0x5A,0x3C,0x00,0x3C,0x3C,0x00,
  /* pointer */
  0x00,0x18,0x18,0x18,0x00,0x18,0x18,0x18,0x24,0x18,0x3C,0x18,0x3C,0x5A,0x7E,0x42,
  0x3C,0x5A,0x7E,0x42,0x99,0x66,0xFF,0x66,0x66,0xBD,0xFF,0x99,0xA5,0x81,0xA5,0x00,
  /* selected */
  0x00,0x3C,0x00,0x00,0x3C,0x7E,0x3C,0x3C,0x46,0xFF,0x46,0x46,0x42,0xFF,0x42,0x5A,
  0x42,0xFF,0x42,0x5A,0x42,0xFF,0x42,0x42,0x18,0x7E,0x18,0x5A,0x00,0x3C,0x00,0x3C,
};

/* GG visible region center on the SMS framebuffer:
 *   X: 48..207  (160 px wide)
 *   Y: 24..167  (144 px tall)
 * We put three sprite "song indicator" blocks at Y=80, X=80/120/160.
 */
#define GG_VIS_X0  48
#define GG_VIS_Y0  24

#define IND_Y      80
#define IND_X0     80
#define IND_DX     40

static uint8_t pad_prev = 0xFF;

static uint8_t edge_pressed(uint8_t pad, uint8_t mask) {
  /* Active-high after gg_joypad_read inversion: bit set = pressed. */
  return (pad & mask) && !(pad_prev & mask);
}

void main(void) {
  uint8_t song = 0;
  uint8_t sfx_cooldown = 0;
  uint8_t phase = 0, indicator_tile;
  uint8_t i;

  gg_vdp_init();
  gg_load_palette(palette);
  /* Star tiles → BG bank $0000, paint the whole name table. */
  gg_load_tiles(0x0000, bg_tile, sizeof(bg_tile));
  draw_bg();
  gg_load_tiles(0x2000, sprite_tiles, sizeof(sprite_tiles));
  gg_sprite_init();

  sfx_init();
  music_init();
  music_play(0);   /* start with song 0 */

  /* Stage 3 indicator sprites + a "playhead" sprite. */
  for (i = 0; i < 3; i++) {
    gg_sprite_set(i, IND_X0 + i * IND_DX, IND_Y, 0);  /* inactive */
  }
  /* Playhead - moves above the currently selected song slot. */
  gg_sprite_set(3, IND_X0, IND_Y - 16, 1);            /* pointer */
  gg_sat_upload();
  gg_vdp_display_on();

  for (;;) {
    uint8_t pad;
    gg_vblank_wait();
    sfx_update();
    music_update();

    pad = gg_joypad_read();

    if (edge_pressed(pad, JOY_RIGHT)) {
      if (song + 1 < music_song_count) song++;
      music_play(song);
    }
    if (edge_pressed(pad, JOY_LEFT)) {
      if (song > 0) song--;
      music_play(song);
    }
    if (edge_pressed(pad, JOY_DOWN)) {
      music_play(song);   /* restart current */
    }
    if (edge_pressed(pad, JOY_UP)) {
      music_stop();
    }
    if (edge_pressed(pad, JOY_B1) && sfx_cooldown == 0) {
      sfx_tone(0, 200, 6);  /* high pew on PSG ch 0 */
      sfx_cooldown = 10;
    }
    if (sfx_cooldown) sfx_cooldown--;

    /* Repaint indicators: currently-selected = red, others = white. */
    for (i = 0; i < 3; i++) {
      indicator_tile = (i == song) ? 2 : 0;  /* selected / inactive */
      gg_sprite_set(i, IND_X0 + i * IND_DX, IND_Y, indicator_tile);
    }
    /* Playhead floats above the selected song. */
    ++phase;
    gg_sprite_set(3, IND_X0 + song * IND_DX, IND_Y - 16 - ((phase >> 3) & 3), 1);

    gg_sat_upload();
    pad_prev = pad;
    (void)GG_VIS_X0;
    (void)GG_VIS_Y0;
  }
}
