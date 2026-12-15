/* Aurora Express. Use the pad to guide the little mail plane through
 * glowing gates. Missing a gate resets the delivery streak.
 * Standalone cc65 starter using the bundled TGI and joystick drivers. */
#include <tgi.h>
#include <joystick.h>
#include <lynx.h>

typedef unsigned char byte;
#define VOICE ((volatile byte*)0xfd20)
static const byte tune[16] = {
    119,79,60,71, 95,79,60,53, 142,95,71,79, 106,79,63,71
};
static char label[] = "AIR MAIL   00";
static byte x = 28, y = 44, gate = 148, gap = 52;
static byte tick, streak, cue, passed;

static void bar(byte color, byte l, byte t, byte r, byte b) {
    tgi_setcolor(color);
    tgi_bar(l,t,r,b);
}

static void draw(void) {
    byte i, star;
    bar(COLOR_BLACK,0,0,159,101);
    bar(COLOR_PURPLE,0,63,159,101);
    for (i = 0; i < 12; ++i) {
        star = (byte)(i * 37 - tick) % 160;
        tgi_setcolor(COLOR_WHITE);
        tgi_setpixel(star,14 + i * 4);
        bar(COLOR_DARKGREY,i * 13,92 - (i * 7 & 15),i * 13 + 13,101);
        bar(COLOR_YELLOW,i * 13 + 2,95,i * 13 + 3,96);
    }
    bar(COLOR_GREY,gate,12,gate + 3,gap - 16);
    bar(COLOR_GREY,gate,gap + 16,gate + 3,101);
    bar(COLOR_LIGHTGREEN,gate - 2,gap - 18,gate + 5,gap - 15);
    bar(COLOR_LIGHTGREEN,gate - 2,gap + 15,gate + 5,gap + 18);

    /* Tail, cabin, fuselage, wing and spinning propeller. */
    bar(COLOR_RED,x,y,x + 2,y + 5);
    bar(COLOR_LIGHTGREY,x + 7,y + 1,x + 11,y + 3);
    bar(COLOR_WHITE,x + 1,y + 3,x + 14,y + 6);
    bar(COLOR_RED,x + 4,y + 5,x + 10,y + 8);
    bar(COLOR_YELLOW,x + 15,y + (tick & 2),x + 15,y + 8 - (tick & 2));
    label[11] = '0' + streak / 10;
    label[12] = '0' + streak % 10;
    tgi_outtextxy(5,2,label);
}

/* Write MIKEY only at the page flip, away from in-flight Suzy drawing. */
static void audio(void) {
    if (cue || !(tick & 15)) {
        VOICE[1] = 0x80;
        VOICE[4] = cue ? (streak ? 47 : 200) : tune[tick >> 4];
        VOICE[5] = 0x18;
        VOICE[0] = cue ? 90 : 55;
    }
    if (cue) {
        if (!--cue) VOICE[0] = 0;
    } else if ((tick & 15) == 9) VOICE[0] = 0;
}

void main(void) {
    byte pad;
    tgi_install(&lynx_160_102_16_tgi);
    tgi_init();
    joy_install(&lynx_stdjoy_joy);
    *(volatile byte*)0xfd50 = 0;
    for (;;) {
        while (tgi_busy()) { }
        draw();
        tgi_updatedisplay();
        audio();
        pad = joy_read(JOY_1);
        if (JOY_UP(pad) && y > 13) y -= 2;
        if (JOY_DOWN(pad) && y < 89) y += 2;
        if (JOY_LEFT(pad) && x > 8) --x;
        if (JOY_RIGHT(pad) && x < 80) ++x;
        gate -= streak >= 5 ? 3 : 2;
        if (!passed && gate <= x + 12) {
            passed = 1;
            if (y > gap - 15 && y + 8 < gap + 15) streak = (streak + 1) % 100;
            else streak = 0;
            cue = 6;
        }
        if (gate < 5) {
            gate = 151;
            passed = 0;
            gap = 32 + (tick % 48);
        }
        ++tick;
    }
}
