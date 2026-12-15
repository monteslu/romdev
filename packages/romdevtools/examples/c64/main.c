// ── Hello, C64 - VIC-II direct hardware access demo ──────────────────
//
// Bypasses the KERNAL's printf path to show the platform's hardware
// directly: writes screen codes into screen RAM, sets per-cell colors
// in color RAM, and animates two bands of PETSCII with SID accompaniment.
//
// Build: build({ output: "rom",  platform: "c64", source: <this file>, language: "c" })

#include <stdint.h>

#define VIC_BORDER  (*(volatile uint8_t*)0xD020)
#define VIC_BG0     (*(volatile uint8_t*)0xD021)
#define SCREEN_RAM  ((volatile uint8_t*)0x0400)
#define COLOR_RAM   ((volatile uint8_t*)0xD800)

// PETSCII screen codes for "HELLO ROMDEV" (uppercase character set,
// where 'A' = 0x01, 'B' = 0x02, ...). The space character is 0x20.
static const uint8_t MESSAGE[] = {
  0x08, 0x05, 0x0C, 0x0C, 0x0F,        // HELLO
  0x20,
  0x12, 0x0F, 0x0D,                    // ROM
  0x04, 0x05, 0x16,                    // DEV
};
#define MESSAGE_LEN (sizeof(MESSAGE) / sizeof(MESSAGE[0]))

static void clear_screen(void) {
  uint16_t i;
  for (i = 0; i < 1000; i++) {
    SCREEN_RAM[i] = 0x20;             // space
    COLOR_RAM[i] = 14;                 // light blue
  }
}

static void draw_message(uint8_t row) {
  // Center on the row: row starts at offset row*40.
  uint16_t base;
  uint8_t i;
  base = row * 40 + (40 - MESSAGE_LEN) / 2;
  for (i = 0; i < MESSAGE_LEN; i++) {
    SCREEN_RAM[base + i] = MESSAGE[i];
    COLOR_RAM[base + i]  = 1;          // white
  }
}

void main(void) {
  uint16_t frame;
  frame = 0;
  VIC_BORDER = 0;                      // black border
  VIC_BG0    = 0;
  *(volatile uint8_t*)0xD018 = 0x14;   /* uppercase character ROM */
  clear_screen();
  draw_message(12);                    // middle of screen

  /* Eight-note SID motif with a moving PETSCII wave. */
  for (;;) {
    static const uint8_t ramp[8] = { 6,14,3,1,7,8,10,4 };
    static const uint8_t pitch[8] = { 17, 22, 26, 35, 29, 35, 44, 35 };
    volatile uint8_t *sid = (volatile uint8_t*)0xD400;
    uint8_t x;
    while (*(volatile uint8_t*)0xD012 < 250) { }
    while (*(volatile uint8_t*)0xD012 >= 250) { }
    if (!(frame & 15)) {
      sid[24] = 10;
      sid[1] = pitch[(frame >> 4) & 7];
      sid[5] = 0x08;
      sid[6] = 0x36;
      sid[4] = 0x11;  /* triangle + gate */
    }
    if ((frame & 15) == 9) sid[4] = 0x10;
    for (x = 0; x < 40; ++x) {
      uint8_t color = ramp[((frame >> 2) + x) & 7];
      SCREEN_RAM[8 * 40 + x] = SCREEN_RAM[16 * 40 + x] = 0x66;
      COLOR_RAM[8 * 40 + x] = COLOR_RAM[16 * 40 + 39 - x] = color;
    }
    ++frame;
  }
}
