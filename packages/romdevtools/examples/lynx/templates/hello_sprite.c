// ── hello_sprite.c - Atari Lynx hello + joystick movement ────────────
//
// Uses cc65's TGI (Tiny Graphics Interface) which handles Suzy's
// blitter for us. A single colored square moves under joystick control.
//
// Lynx joystick reading via cc65's joy_* API. We use the bundled
// lynx_stdjoy driver.

#include <tgi.h>
#include <joystick.h>
#include <lynx.h>
#include "lynx_sfx.h"

void main(void) {
  unsigned char x = 80, y = 50;
  unsigned char joy, tx = 128, ty = 50, i;

  tgi_install(&lynx_160_102_16_tgi);
  tgi_init();
  joy_install(&lynx_stdjoy_joy);
  sfx_init();
  sfx_tone(0, 80, 12);  /* boot chime */

  for (;;) {
    /* CANONICAL LYNX FRAME LOOP - full redraw every frame:
     *   1. WAIT for Suzy's blitter to finish the previous frame. Drawing
     *      while it's mid-flight loses the frame → black screen. This is
     *      the #1 "Lynx stays blank" trap (tgi_clear alone leaves the back
     *      page stale on this core, so we clear with a full-screen bar). */
    while (tgi_busy()) { }

    tgi_setcolor(COLOR_BLACK);
    tgi_bar(0, 0, 159, 101);
    tgi_setcolor(COLOR_PURPLE);
    for (i = 0; i < 8; ++i) tgi_line(i * 20, 16, 80, 101);
    tgi_setcolor(COLOR_YELLOW);
    tgi_bar(tx, ty + 2, tx + 6, ty + 4);
    tgi_bar(tx + 2, ty, tx + 4, ty + 6);
    tgi_setcolor(COLOR_LIGHTGREEN);
    tgi_bar(x, y + 2, x + 8, y + 6);
    tgi_bar(x + 2, y, x + 6, y + 8);
    tgi_setcolor(COLOR_WHITE);
    tgi_setpixel(x + 3, y + 3);
    tgi_setpixel(x + 6, y + 3);
    tgi_outtextxy(16, 2, "CATCH THE STARS");
    if (x + 8 >= tx && x <= tx + 6 && y + 8 >= ty && y <= ty + 6) {
      tx = 8 + ((tx + 67) % 134);
      ty = 21 + ((ty + 29) % 65);
      sfx_tone(0, 60, 7);
    }
    tgi_updatedisplay();
    sfx_update();

    joy = joy_read(JOY_1);
    if (JOY_LEFT(joy)  && x > 0)   x--;
    if (JOY_RIGHT(joy) && x < 151) x++;
    if (JOY_UP(joy)    && y > 12)  y--;
    if (JOY_DOWN(joy)  && y < 93)  y++;
  }
}
