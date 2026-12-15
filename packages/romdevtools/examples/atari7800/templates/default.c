/* default.c - Atari 7800 MARIA single-sprite minimal demo.
 *
 * Renders ONE sprite (16 pixels wide × 8 scanlines tall) at (X=80,
 * Y=110) on a solid blue background. Plays a boot chime on the TIA.
 * Smallest known-working 7800 boot.
 *
 * ── MARIA hierarchy ──────────────────────────────────────────────
 *
 * The 7800 has no tilemap. Each frame, MARIA:
 *
 *   DPP register → DLL (one entry per zone)
 *                     → DL (one entry per object in that zone)
 *                          → raw pixel bytes
 *
 * You build the DL and DLL; MARIA walks them and writes a line buffer
 * that becomes the framebuffer. See MENTAL_MODEL.md for the full
 * register / mode-byte reference.
 *
 * ── Why this scaffold is structured the way it is ────────────────
 *
 * MARIA's per-scanline addressing has a quirk: within a multi-line
 * zone, sprite row N is read from `ADDR + (zone_height - 1 - N) * 256`.
 * That forces page-aligned per-row layouts (8 separate 256-byte
 * pages for an 8-row sprite) UNLESS you side-step the quirk.
 *
 * This scaffold side-steps it: every zone is ONE scanline tall
 * (offset=0), and we have 8 separate DL entries (one per row of the
 * sprite). Each DL points at one row of contiguous pixel data. No
 * page-alignment dance.
 *
 * Tradeoff: the DLL needs ONE entry per visible scanline, plus the
 * 10 lines of top overscan that MARIA walks before the visible area
 * starts. That's 243 entries × 3 bytes = 729 bytes - fits easily in
 * the 4KB of internal RAM.
 *
 * ── Build ───────────────────────────────────────────────────────
 *   build({ output: "rom",  platform: "atari7800", sources: { "main.c": ... } })
 */
#include <stdint.h>
#include "atari7800_sfx.h"

#define BACKGRND  (*(volatile uint8_t*)0x20)
#define P0C1      (*(volatile uint8_t*)0x21)
#define P0C2      (*(volatile uint8_t*)0x22)
#define P0C3      (*(volatile uint8_t*)0x23)
#define P1C1      (*(volatile uint8_t*)0x25)
#define P2C1      (*(volatile uint8_t*)0x29)
#define MSTAT     (*(volatile uint8_t*)0x28)
#define DPPH      (*(volatile uint8_t*)0x2C)
#define DPPL      (*(volatile uint8_t*)0x30)
#define CHARBASE  (*(volatile uint8_t*)0x34)
#define OFFSET    (*(volatile uint8_t*)0x38)
#define CTRL      (*(volatile uint8_t*)0x3C)

/* Sprite rows. In 160A mode (the default), 1 byte = 4 pixels of
 * 2-bit colour. So 4 bytes per row = 16 pixels wide. Each 2-bit
 * value selects: 00=backdrop, 01=P0C1, 10=P0C2, 11=P0C3.
 *
 * Pattern below = an 8x16 ball (orange-and-white). */
static const uint8_t sprite_row0[4] = { 0x00,0x02,0x80,0x00 };
static const uint8_t sprite_row1[4] = { 0x00,0x0B,0xE0,0x00 };
static const uint8_t sprite_row2[4] = { 0x00,0x27,0xD8,0x00 };
static const uint8_t sprite_row3[4] = { 0x00,0x97,0xD6,0x00 };
static const uint8_t sprite_row4[4] = { 0x0E,0x9F,0xF6,0xB0 };
static const uint8_t sprite_row5[4] = { 0x3A,0xAF,0xFA,0xAC };
static const uint8_t sprite_row6[4] = { 0xE5,0x59,0x65,0x5B };
static const uint8_t sprite_row7[4] = { 0x50,0x28,0x28,0x05 };

/* DL for ONE sprite scanline. 5-byte (extended) form:
 *   [0] = ADDR LSB                  (patched at runtime)
 *   [1] = mode = 0x40 - extended form (bits 0-4 = 0) + bit 6 set so
 *         MARIA's parse-loop continues. bit 7 unset = "write mode 0"
 *         (4-pixels-per-byte, 160A graphics). bit 5 unset = direct.
 *   [2] = ADDR MSB                  (patched at runtime)
 *   [3] = palette(3) | width-encoding(5). Palette 0 (bits 5-7 = 0) +
 *         width 4 bytes encoded as (32-4) = 0x1C in bits 0-4.
 *         Final byte = 0x1C.
 *   [4] = X position (in MARIA cell units; visible range ~0..159).
 *
 * After the 5-byte entry, MARIA reads `dp + 6` as the next entry's
 * mode byte. So we need byte 6 to be 0 (terminator). Total: 7 bytes.
 *
 * A previous version of this scaffold used a 6-byte array - MARIA
 * then read random memory at offset 6 as the next "mode" byte and
 * walked off into garbage. If you change this size, update the
 * terminator slot accordingly.
 */
#define MK_DL(name) static uint8_t name[7] = { 0, 0x40, 0, 0x1C, 80, 0, 0 }
MK_DL(dl_row0); MK_DL(dl_row1); MK_DL(dl_row2); MK_DL(dl_row3);
MK_DL(dl_row4); MK_DL(dl_row5); MK_DL(dl_row6); MK_DL(dl_row7);

/* Empty DL - for zones with no objects. MARIA reads the mode byte
 * at dp+1; if it's 0, the parse loop exits immediately. */
static uint8_t dl_empty[2] = { 0, 0 };

/* ── Background playfield ─────────────────────────────────────────
 * Without a full-screen drawable the display list emits only the one
 * sprite above and ~99% of the screen stays the flat BACKGRND colour
 * (reads as "blank"). These full-width bands fill every non-sprite
 * zone with scenery so the frame has real content.
 *
 * One scanline of solid pixels lives in ROM (band_pix). A single DL
 * drawable is at most 32 bytes = 128 px wide, so a full 160-px line
 * needs TWO drawables. Width encoding (byte[3] low 5 bits) = 32-bytes;
 * high 3 bits = palette: field uses palette 1, ground uses palette 2.
 */
static const uint8_t band_pix[32] = {
  0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,
  0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55
};
#define MK_BAND(name, pal) static uint8_t name[11] = { \
  0, 0x40, 0, ((pal) << 5) | 0,  0,    /* 128 px @ x0   */ \
  0, 0x40, 0, ((pal) << 5) | 24, 128,  /* 32 px  @ x128 */ \
  0 }
MK_BAND(dl_field, 1);
MK_BAND(dl_ground, 2);
#define GROUND_ZONE 188

static void set_band_addr(uint8_t* dl) {
  uint16_t a = (uint16_t)(uintptr_t)band_pix;
  dl[0] = dl[5] = (uint8_t)(a & 0xFF);
  dl[2] = dl[7] = (uint8_t)(a >> 8);
}

/* Background DL for a non-sprite zone: sky (empty) up top, field in the
 * middle, ground at the bottom. */
static uint16_t bg_zone_dl(int zone) {
  if (zone >= GROUND_ZONE && (zone & 7) < 2)
    return (uint16_t)(uintptr_t)dl_ground;
  if (zone == 38 || zone == 39 || zone == 180 || zone == 181 ||
      (zone >= 47 && zone < 62 && (zone & 3) == 0))
    return (uint16_t)(uintptr_t)dl_field;
  return (uint16_t)(uintptr_t)dl_empty;
}

/* DLL: one entry per visible scanline + the 10-line top overscan
 * MARIA walks BEFORE the visible area begins. NTSC display area =
 * scanlines 16..258 = 243 lines.
 *
 * Per entry (3 bytes):
 *   byte 0: DLI(bit 7) | H16(bit 6) | H8(bit 5) | offset(bits 0-3)
 *           offset = (lines_in_zone - 1), max 15.
 *   byte 1: DL pointer HIGH
 *   byte 2: DL pointer LOW
 *
 * MARIA has NO DLL terminator - it just walks for every scanline.
 * If your DLL is shorter than 243 entries, MARIA reads past the
 * end into random memory and renders garbage. Always cover the
 * full 243 lines.
 */
#define DLL_ZONES 243
static uint8_t dll[DLL_ZONES * 3];

#define SPRITE_Y 110  /* DLL index - ~middle of the visible area */

static void set_dl_addr(uint8_t* dl, const uint8_t* row) {
  uint16_t a = (uint16_t)(uintptr_t)row;
  dl[0] = (uint8_t)(a & 0xFF);
  dl[2] = (uint8_t)(a >> 8);
}

static void set_dll_entry(int idx, uint16_t dl_ptr) {
  dll[idx * 3 + 0] = 0;                          /* offset=0, no DLI/holey */
  dll[idx * 3 + 1] = (uint8_t)(dl_ptr >> 8);     /* HIGH */
  dll[idx * 3 + 2] = (uint8_t)(dl_ptr & 0xFF);   /* LOW */
}

static void vblank_wait(void) {
  while (MSTAT & 0x80) { }       /* if already in vblank, wait for it to end */
  while (!(MSTAT & 0x80)) { }    /* then wait for next vblank to start */
}

void main(void) {
  uint8_t frame = 0;
  uint8_t x = 80;
  int8_t drift = 1;
  uint16_t dll_addr;
  int i;

  /* Point the background bands at their shared ROM pixel row. */
  set_band_addr(dl_field);
  set_band_addr(dl_ground);

  /* Patch each row's DL to point at its sprite-data row. */
  set_dl_addr(dl_row0, sprite_row0);
  set_dl_addr(dl_row1, sprite_row1);
  set_dl_addr(dl_row2, sprite_row2);
  set_dl_addr(dl_row3, sprite_row3);
  set_dl_addr(dl_row4, sprite_row4);
  set_dl_addr(dl_row5, sprite_row5);
  set_dl_addr(dl_row6, sprite_row6);
  set_dl_addr(dl_row7, sprite_row7);

  /* Build the DLL: background scenery everywhere except the 8 sprite rows. */
  for (i = 0; i < DLL_ZONES; i++) {
    uint16_t dl_ptr = bg_zone_dl(i);
    if      (i == SPRITE_Y + 0) dl_ptr = (uint16_t)(uintptr_t)dl_row0;
    else if (i == SPRITE_Y + 1) dl_ptr = (uint16_t)(uintptr_t)dl_row1;
    else if (i == SPRITE_Y + 2) dl_ptr = (uint16_t)(uintptr_t)dl_row2;
    else if (i == SPRITE_Y + 3) dl_ptr = (uint16_t)(uintptr_t)dl_row3;
    else if (i == SPRITE_Y + 4) dl_ptr = (uint16_t)(uintptr_t)dl_row4;
    else if (i == SPRITE_Y + 5) dl_ptr = (uint16_t)(uintptr_t)dl_row5;
    else if (i == SPRITE_Y + 6) dl_ptr = (uint16_t)(uintptr_t)dl_row6;
    else if (i == SPRITE_Y + 7) dl_ptr = (uint16_t)(uintptr_t)dl_row7;
    set_dll_entry(i, dl_ptr);
  }

  /* Palette + background. Atari NTSC palette: HHHL nibble form. */
  BACKGRND = 0x80;   /* night sky */
  P0C1     = 0x94;   /* orange-red (sprite) */
  P0C2     = 0x0F;   /* white */
  P0C3     = 0x9A;   /* pink */
  P1C1     = 0x86;   /* blue neon (background band) */
  P2C1     = 0x56;   /* pink neon (background band) */
  CHARBASE = 0;
  OFFSET   = 0;

  /* Point MARIA at our DLL. */
  dll_addr = (uint16_t)(uintptr_t)dll;
  DPPL = (uint8_t)(dll_addr & 0xFF);
  DPPH = (uint8_t)(dll_addr >> 8);

  /* Enable DMA. Bit 6 = DMA on, bits 0-1 = 0 (160A mode), colour-burst on. */
  CTRL = 0x40;

  sfx_init();
  sfx_tone(0, 10, 12);   /* boot chime */

  for (;;) {
    vblank_wait();
    sfx_update();
    /* Move only the X bytes. The DLL is static. */
    if (x == 8 || x == 136) drift = -drift;
    x += drift;
    dl_row0[4] = dl_row1[4] = dl_row2[4] = dl_row3[4] = x;
    dl_row4[4] = dl_row5[4] = dl_row6[4] = dl_row7[4] = x;
    ++frame;
    if ((frame & 63) == 1) {
      static const uint8_t notes[4] = { 15, 12, 10, 12 };
      sfx_tone(0, notes[frame >> 6], 7);
    }
    P0C3 = (frame & 4) ? 0x9C : 0x2A;
  }
}
