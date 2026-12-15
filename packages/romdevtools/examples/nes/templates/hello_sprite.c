/* hello_sprite.c - Firefly. Collect the stars with the D-pad and dash with A.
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
  0x3C,0x7E,0xFF,0x24,0x24,0xFF,0x7E,0x66,0x3C,0x7E,0xFF,0xDB,0xDB,0xFF,0x7E,0x66,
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
  uint8_t px = 124, py = 110, tx = 176, ty = 110;
  uint8_t speed, dash = 0, ring = 0;
  uint16_t score = 0;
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
  text_draw_unsafe(0x2000 + 3 * 32 + 8, "FIREFLY   00000");
  text_draw_unsafe(0x2000 + 27 * 32 + 7, "MOVE      A DASH");
  oam_clear();
  sound_init();
  ppu_on_all();
  for (;;) {
    oam_clear();
    oam_spr(px, py, 1, 0);
    oam_spr(tx, ty, 2, 1);
    ppu_wait_nmi();
    pad = pad_poll(0);
    pressed = pad & ~previous;
    previous = pad;
    /* Pulse length-halt stays set. Mute explicitly at the end. */
    if (ring && !--ring) *(volatile uint8_t*)0x4000 = 0xB0;
    if ((pressed & PAD_A) && !dash) {
      dash = 18;
      sound_play_tone(0, 253, 4, 4);
      ring = 4;
    }
    speed = dash > 12 ? 3 : 1;
    if (dash) --dash;
    if ((pad & PAD_LEFT) && px > 8) px -= speed;
    if ((pad & PAD_RIGHT) && px < 240) px += speed;
    if ((pad & PAD_UP) && py > 50) py -= speed;
    if ((pad & PAD_DOWN) && py < 189) py += speed;
    if (px + 7 >= tx && tx + 7 >= px && py + 7 >= ty && ty + 7 >= py) {
      text_draw_u16(0, 18, 3, ++score);
      tx = 24 + ((tx + 77) % 208);
      ty = 56 + ((ty + 43) % 128);
      sound_play_tone(0, 106, 7, 7);
      ring = 7;
    }
  }
}
