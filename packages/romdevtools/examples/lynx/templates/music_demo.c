// ── music_demo.c - cc65 lynx_snd_play music engine demo ─────────────
//
// Demonstrates the cc65 4-channel music driver on the Atari Lynx.
// Unlike lynx_sfx (one-shot pokes to the MIKEY voice registers) the
// snd_* API streams a bytestream of (note, length) tuples driven by a
// 240Hz timer IRQ - the same primitive used by Lynx-tracker exports.
//
// This example streams lead and harmony on channels 0 and 1. The
// frame loop plays a third, staccato part directly on MIKEY channel 2.
// Press A to restart all three parts. Edit the arrays here to try a new
// arrangement. lynx_music.h supplies the bundled driver declarations.

#include <tgi.h>
#include <joystick.h>
#include <lynx.h>
#include "lynx_music.h"

/* SndSetInstr ($84) seeds the shift register and the two volume
 * bytes. A stream with notes alone can run with the volume at zero.
 * Use a separate bass line below the sample phrase. */
static unsigned char harmony[] = {
  0x84,1,0,0x80,35,35,
  0x80,255,
  12,60, 19,60, 12,60, 19,60, 17,60, 24,60, 19,60, 26,60,
  0x81,0
};
static unsigned char lead[] = {
  0x84,1,0,0x80,55,55,
  0x80,255,
  24,30, 28,30, 31,30, 36,30, 31,30, 28,30, 24,60,
  29,30, 33,30, 36,60, 35,30, 31,30, 26,60,
  0x81,0
};

void main(void) {
  unsigned char frame = 0, i, joy, prev = 0;
  /* The accompaniment uses direct MIKEY writes independent of the
   * interrupt driver on voices 0 and 1. Flush after Suzy's last blit. */
  static const unsigned char riff[16] = {119,95,80,60,80,95,119,0,89,71,60,0,63,80,106,0};
  volatile unsigned char *voice = (volatile unsigned char*)0xFD30;
  tgi_install(&lynx_160_102_16_tgi);
  tgi_init();

  lynx_snd_init();
  joy_install(&lynx_stdjoy_joy);
  lynx_snd_play(0, lead);
  lynx_snd_play(1, harmony);

  for (;;) {
    /* CANONICAL LYNX FRAME LOOP - full redraw every frame: WAIT for Suzy's
     * blitter (drawing mid-flight loses the frame → black), then clear with
     * a full-screen bar (tgi_clear leaves the back page stale on this core)
     * before drawing. The #1 "Lynx stays blank" trap. */
    while (tgi_busy()) { }

    tgi_setcolor(COLOR_BLACK);
    tgi_bar(0, 0, 159, 101);
    for (i = 0; i < 12; ++i) {
      unsigned char phase = ((frame >> 2) + i * 3) & 15;
      unsigned char h = (phase < 8 ? phase : 15 - phase) * 5;
      tgi_setcolor(i & 1 ? COLOR_BLUE : COLOR_PURPLE);
      tgi_bar(10 + i * 12, 66 - h, 18 + i * 12, 72);
      tgi_setcolor(COLOR_YELLOW);
      tgi_bar(10 + i * 12, 63 - h, 18 + i * 12, 65 - h);
    }
    tgi_setcolor(COLOR_WHITE);
    tgi_outtextxy(32, 9, "MIKEY STEREO");
    tgi_outtextxy(28, 87, "A TO RESTART");
    ++frame;
    joy = joy_read(JOY_1);
    if (JOY_BTN_1(joy) && !JOY_BTN_1(prev)) {
      lynx_snd_play(0, lead);
      lynx_snd_play(1, harmony);
      frame = 0;
    }
    prev = joy;
    tgi_updatedisplay();
    if (!(frame & 7)) {
      unsigned char note = riff[(frame >> 3) & 15];
      voice[1] = 0x80;
      voice[4] = note;
      voice[5] = 0x18;
      voice[0] = note ? 72 : 0;
    } else if ((frame & 7) == 5) voice[0] = 0;
  }
}
