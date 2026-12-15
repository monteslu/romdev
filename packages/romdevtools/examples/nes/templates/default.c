/* default.c - Orbit. A reverses the bouncing ball.
 * Rendering stays off during direct writes. Stage sprites before waiting
 * for vblank, then read input and update for the next frame. */
#include "nes_runtime.h"

/* Tile rows are low plane first, then high plane. The background
 * uses slots 1-2 at $1010. Sprites use slots 1-2 at $0010. */
static const uint8_t backdrop[] = {
  0x00,0x00,0x00,0x10,0x00,0x00,0x00,0x00,0x00,0x00,0x10,0x38,0x10,0x00,0x00,0x00,
  0xFF,0xFF,0xFF,0x00,0x00,0x00,0x00,0x00,0xFF,0x00,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,
};
static const uint8_t sprites[] = {
  0x3C,0x7E,0xFE,0xFE,0xFC,0xF8,0x40,0x00,0x00,0x3C,0x47,0x4F,0x7F,0x7F,0x7E,0x3C,
  0x18,0x3C,0x7E,0xFF,0xFF,0x7E,0x3C,0x18,0x00,0x08,0x1C,0x3E,0x7E,0x3C,0x18,0x00,
};
static const uint8_t palette[32] = {
  0x0F,0x30,0x01,0x21, 0x0F,0x30,0x01,0x21,
  0x0F,0x30,0x01,0x21, 0x0F,0x30,0x01,0x21,
  0x0F,0x30,0x15,0x25, 0x0F,0x30,0x17,0x28,
  0x0F,0x30,0x19,0x2A, 0x0F,0x30,0x11,0x2C
};

void main(void) {
  uint8_t x, y, pad, pressed, previous = 0;
  int8_t dx = 1, dy = 1;
  uint8_t px = 120, py = 96, ring = 0;
  ppu_off();
  chr_ram_upload(0x1010, backdrop, sizeof(backdrop));
  chr_ram_upload(0x0010, sprites, sizeof(sprites));
  palette_load(palette);
  font_upload();
  for (y = 0; y < 30; ++y) {
    for (x = 0; x < 32; ++x) {
      uint8_t t = 0;
      if (y == 5 || y == 25) t = 2;
      else if (y > 5 && y < 25 && ((x * 13 + y * 5) & 15) == 1) t = 1;
      vram_unsafe_set(0x2000 + y * 32 + x, t);
    }
  }
  text_draw_unsafe(0x2000 + 3 * 32 + 13, "ORBIT");
  text_draw_unsafe(0x2000 + 27 * 32 + 11, "A REVERSE");
  oam_clear();
  sound_init();
  ppu_on_all();
  for (;;) {
    oam_clear();
    oam_spr(px, py, 1, 0);
    ppu_wait_nmi();
    pad = pad_poll(0);
    pressed = pad & ~previous;
    previous = pad;
    /* Pulse length-halt stays set. Mute explicitly at the end. */
    if (ring && !--ring) *(volatile uint8_t*)0x4000 = 0xB0;
    if (pressed & PAD_A) {
      if (px > 8 && px < 240) dx = -dx;
      if (py > 48 && py < 191) dy = -dy;
      sound_play_tone(0, 159, 5, 5);
      ring = 5;
    }
    px += dx;
    py += dy;
    if (px == 8 || px == 240) dx = -dx;
    if (py == 48 || py == 191) {
      dy = -dy;
      sound_play_tone(0, dy > 0 ? 126 : 189, 5, 5);
      ring = 5;
    }
  }
}
