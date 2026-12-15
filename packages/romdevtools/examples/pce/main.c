/* Pearl Tide - a one-file conio + pad + PSG starter. Steer with the pad,
 * catch pearls (*) and steer clear of the falling mines (X).
 * conio initializes the VDC and font. Keep real state in BSS because the
 * cc65 PCE startup uses a block copy of length __BSS_SIZE__ - 1. */
#include <conio.h>
#include <joystick.h>
#include <pce.h>

typedef unsigned char byte;
extern const void joy_static_stddrv[];
#define PSG ((volatile byte*)0x0800)
/* The PCE conio driver uses a wide text plane. Center the 32-cell bay. */
#define text(x,y,s) cputsxy((x)+15,y,s)
#define glyph(x,y,c) cputcxy((x)+15,y,c)
#define VCE ((volatile byte*)0x0400)
static byte hit_mine, x, drop, depth, score, mine, tick, echo;
static const unsigned notes[16] = {
    428,285,214,254, 339,285,214,190, 508,339,254,285, 381,285,226,254
};

static void tone(unsigned period, byte volume) {
    PSG[2] = period;
    PSG[3] = period >> 8;
    PSG[4] = 128 | volume;
}

static void coast(void) {
    byte i;
    clrscr();
    /* Deep blue paper and cyan ink (9-bit GGG RRR BBB). */
    VCE[2] = VCE[3] = 0;
    for (i = 0; i < 16; ++i) {
        VCE[4] = i ? 0xd7 : 0x43;
        VCE[5] = i ? 1 : 0;
    }
    VCE[2] = 0;
    VCE[3] = 1;
    VCE[4] = 0x43;
    VCE[5] = 0;
    text(3,1,"*   P E A R L   T I D E   *");
    text(2,3,"+--------------------------+");
    text(4,4,"CATCH *   DODGE X");
    text(3,6,"       .        __/|");
    text(3,7," .    / \\      \\___/   .");
    text(2,8,"~~-~~-~~-~~-~~-~~-~~-~~-~~-~");
    for (i = 9; i <= 23; ++i) {
        glyph(2,i,i & 1 ? ':' : '|');
        glyph(29,i,i & 1 ? ':' : '|');
    }
    text(2,24,"_/\\_.,-~~~--..____.,-~/\\__.-");
    text(7,26,"<  MOVE WITH PAD  >");
}

void main(void) {
    byte i, pad;
    joy_install(joy_static_stddrv);
    coast();
    PSG[0] = 0;
    PSG[1] = PSG[5] = 255;
    PSG[4] = 0;
    for (i = 0; i < 32; ++i)
        PSG[6] = i < 16 ? i * 2 : 63 - i * 2;
    drop = 21;
    x = 13;
    depth = 9;
    for (;;) {
        waitvsync();
        if (echo) {
            tone(hit_mine ? 720 : 143, 18 + echo);
            if (!--echo) PSG[4] = 0;
        } else {
            if (!(tick & 15)) tone(notes[tick >> 4], 24);
            if ((tick & 15) == 10) PSG[4] = 0;
        }
        if (!(tick & 3)) {
            pad = joy_read(JOY_1);
            text(x,22,"     ");
            text(x,23,"     ");
            if (JOY_LEFT(pad) && x > 3) --x;
            if (JOY_RIGHT(pad) && x < 24) ++x;
            text(x,22,"(o.o)");
            text(x,23,tick & 8 ? "/v-v\\" : "\\-v-/");
        }
        if (!(tick & 7)) {
            glyph(drop,depth,' ');
            if (++depth == 22) {
                if (drop >= x && drop < x + 5) {
                    score = mine ? 0 : (score + 1) % 100;
                    hit_mine = mine;
                    echo = 10;
                }
                drop = 5 + (drop * 7 + tick + 1) % 22;
                depth = 9;
                mine = (tick & 32) && (tick & 64);
            }
            glyph(drop,depth,mine ? 'X' : '*');
            glyph(25,4,'0' + score / 10);
            glyph(26,4,'0' + score % 10);
        }
        ++tick;
    }
}
