/* PC Engine music_sfx - HuC6280 PSG music + sound-effect demo.
 *
 * A looping melody plays on two of the six PSG wavetable channels:
 *   - channel 0 = lead voice (the tune)
 *   - channel 1 = bass voice (lower, changes every two steps)
 * Pressing button I fires a short descending "blip" SFX on channel 2, which
 * frees itself after a few frames so the music keeps going.
 *
 * The on-screen indicator is drawn with cc65's conio text layer (same reliable
 * path hello_pce.c uses - conio sets up the VDC/VCE and uploads a font, so we
 * never hand-roll BAT/tile rendering):
 *   - an 8-step pitch display with a moving cursor that steps in time with the
 *     melody, so you can SEE the music advancing.
 *   - an "SFX!" label that lights up (reverse video) while button I's effect
 *     is sounding, so button I has an obvious VISUAL response too.
 *
 * Sound is the PCE helper lib: psg_tone(chan, freq, vol) loads a triangle wave
 * and enables the channel; psg_off(chan) silences it. The PCE frequency reg is
 * a DIVIDER, so a SMALLER value = HIGHER pitch (~3.58MHz / (32 * freq)).
 *
 * cc65 is C89 - declare locals at the top of a block.
 *
 * Build: link main.c + pce_sound.c + pce_input.c, with pce_hw.h in includes.
 * (conio gives us the display + font; no pce_video.c / bg_enable needed.)
 */
#include <conio.h>
#include <pce.h>
#include "pce_hw.h"

/* ---- musical note -> PCE 12-bit frequency divider ------------------------
 * A short, recognisable 8-step loop. Lower divider = higher pitch. REST(0)
 * means "no lead note this step". Tuned by ear for the geargrafx core. */
#define REST   0

static const u16 lead_freq[8] = { 339,285,214,REST, 254,285,339,381 };
static const u16 answer[8] = { 214,190,170,214, 254,REST,285,339 };
static const u16 bass_freq[4] = { 854,641,508,571 };

/* ---- timing --------------------------------------------------------------
 * One melody step every STEP_FRAMES vsyncs (~60Hz). 12 frames ~= 200ms/step. */
#define STEP_FRAMES   12

/* SFX: a short descending blip on channel 2; lasts SFX_FRAMES, then freed. */
#define SFX_FRAMES    10

/* conio screen positions for the indicator (PCE conio is 64x28 chars). */
#define BAR_X     23   /* left column of the 8-step bar */
#define BAR_Y     13
#define SFX_X     29
#define SFX_Y     16

/* keep .bss non-empty (crt0 BSS-clear underflows on empty .bss); we already
 * have globals below, but an explicit guard documents the trap. */
static unsigned char _keep[4];

/* Notes are arranged as eight two-cell pads. The upper traces show
 * the phrase's pitch contour, so the two arrangements look different. */
static void draw_bar(u8 active, u8 alternate) {
    u8 i, y, x;
    const u16 *notes = alternate ? answer : lead_freq;
    for (i = 0; i < 8; ++i) {
        x = BAR_X + i * 2;
        y = notes[i] == REST ? 0 : 5 - (notes[i] >> 7);
        revers(i == active);
        cputcxy(x, BAR_Y, (char)('1' + i));
        revers(0);
        cputcxy(x, BAR_Y + 1, i == active ? '#' : ' ');
        cputcxy(x, BAR_Y - 1, y >= 1 ? '=' : ' ');
        cputcxy(x, BAR_Y - 2, y >= 2 ? '=' : ' ');
        cputcxy(x, BAR_Y - 3, y >= 3 ? '=' : ' ');
        cputcxy(x, BAR_Y - 4, y >= 4 ? '=' : ' ');
    }
}

/* Keep text inside the safe area. conio reserves 64 columns, but the
 * outermost cells are cropped on some displays. */
static void draw_frame(void) {
    u8 x, y;
    VCE_ADDR_LO = 0;
    VCE_ADDR_HI = 0;
    VCE_DATA_LO = PCE_RGB(0, 1, 2);
    VCE_DATA_HI = 0;
    for (y = 3; y <= 23; ++y) {
        if (y == 3 || y == 23 || y == 7 || y == 18) {
            for (x = 10; x <= 50; ++x) cputcxy(x, y, (x & 3) ? '-' : '+');
        } else {
            cputcxy(10, y, '|');
            cputcxy(50, y, '|');
        }
    }
}

void main(void) {
    u8  pad, prev_pad, alternate = 0;
    u8  step;        /* current melody step 0..7              */
    u8  frame;       /* frames since last step                */
    u8  sfx_timer;   /* >0 while the SFX channel is sounding   */
    u16 sfx_freq;    /* current SFX divider (rises = pitch falls) */
    u8  last_sfx_vis;/* shadow so we only repaint the label on change */

    _keep[0] = 0;

    /* conio: clear + enable display, paint the frame, then the static labels. */
    clrscr();
    draw_frame();            /* visible bordered panel (not a blank backdrop)  */
    cputsxy(20, 5,  "PC ENGINE MUSIC + SFX");
    cputsxy(14, 12, "LEAD");
    cputsxy(42, 12, "A");
    cputsxy(14, BAR_Y, "STEP");
    cputsxy(21, 20, "I BLIP    II SWITCH");

    pce_joy_init();

    /* kick off the music */
    step = 0; frame = 0;
    prev_pad = 0;
    sfx_timer = 0; sfx_freq = 0x080; last_sfx_vis = 0;

    if (lead_freq[0] != REST) psg_tone(0, lead_freq[0], 28);
    psg_tone(1, bass_freq[0], 20);
    draw_bar(0, alternate);
    cputsxy(SFX_X, SFX_Y, "    ");   /* SFX label off */

    for (;;) {
        waitvsync();
        pad = pce_joy_read();

        /* ---- button I: trigger SFX (edge-triggered: a hold = one blip) --- */
        if ((pad & PCE_JOY_I) && !(prev_pad & PCE_JOY_I)) {
            sfx_timer = SFX_FRAMES;
            sfx_freq  = 0x080;            /* start high, sweep down */
            psg_tone(2, sfx_freq, 31);    /* loud blip on channel 2 */
        }
        if ((pad & PCE_JOY_II) && !(prev_pad & PCE_JOY_II)) {
            alternate ^= 1;
            cputsxy(42, 12, alternate ? "B" : "A");
            draw_bar(step, alternate);
        }
        prev_pad = pad;

        /* ---- advance the SFX sweep / free the channel when done ---------- */
        if (sfx_timer) {
            sfx_freq = (u16)(sfx_freq + 0x040);  /* bigger divider = lower pitch */
            psg_tone(2, sfx_freq, 31);
            --sfx_timer;
            if (sfx_timer == 0) psg_off(2);
        }

        /* light the SFX label only on state change (cheap; avoids flicker) */
        if ((sfx_timer != 0) != (last_sfx_vis != 0)) {
            last_sfx_vis = (sfx_timer != 0);
            if (last_sfx_vis) {
                revers(1);
                cputsxy(SFX_X, SFX_Y, "SFX!");
                revers(0);
            } else {
                cputsxy(SFX_X, SFX_Y, "    ");
            }
        }

        /* ---- melody step clock ------------------------------------------ */
        ++frame;
        if (frame >= STEP_FRAMES) {
            frame = 0;
            step = (u8)((step + 1) & 7);

            if ((alternate ? answer : lead_freq)[step] != REST) psg_tone(0, (alternate ? answer : lead_freq)[step], 26);
            else                          psg_off(0);

            psg_tone(1, bass_freq[(step >> 1) & 3], 20);

            draw_bar(step, alternate);
        }
    }
}
