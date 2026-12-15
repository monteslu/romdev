/* Star ferry - move the saucer with the stick and dock at the flashing
 * berth to light it up. A standalone MARIA display list lesson (cc65).
 * 160A mode, 4 pixels per byte. Two zones reuse each row of the sprite.
 * One scanline per zone keeps all offsets zero. */
#include <stdint.h>
typedef uint8_t byte;
#define HW(a) (*(volatile byte*)(a))
#define MSTAT HW(0x28)
#define SWCHA HW(0x280)

static const byte ship[8][4] = {
    {0,0x0a,0xa0,0}, {0,0x2f,0xf8,0},
    {0,0xbe,0x6e,0}, {2,0xaa,0xaa,0x80},
    {0x1f,0xff,0xff,0xf4}, {0x5d,0x75,0x5d,0x75},
    {5,0x55,0x55,0x50}, {0,0xe0,0x0b,0}
};
static const byte stripe[20] = {
    0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,
    0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55,0x55
};
static const byte stars[20] = {
    0,0x40,0,0,0,0,0,0,0,0,0x01,0,0,0,0,0,0,0x10,0,0
};
static byte dll[243][3], rows[8][7], sky[3][7], rail[12], dock[7], empty[2];
static byte x = 70, y = 92, target = 112, tick, chime;

/* A five-byte extended entry. The next entry's mode byte must be zero
 * to end the list. Those final two bytes are zeroed by BSS startup. */
static void entry(byte *dl, const byte *data, byte palette, byte width, byte pos) {
    dl[0] = (uint16_t)data;
    dl[1] = 0x40;
    dl[2] = (uint16_t)data >> 8;
    dl[3] = (palette << 5) | (32 - width);
    dl[4] = pos;
}

static void zone(byte line, byte *dl) {
    dll[line][1] = (uint16_t)dl >> 8;
    dll[line][2] = (uint16_t)dl;
}

static byte *sky_at(byte line) {
    if ((line & 15) == 0) return sky[(line >> 4) % 3];
    return empty;
}

static void place(void) {
    byte i;
    for (i = 0; i < 8; ++i) {
        rows[i][4] = x;
        zone(y + i * 2, rows[i]);
        zone(y + i * 2 + 1, rows[i]);
    }
}

void main(void) {
    static const byte tune[16] = {
        29,19,14,19,23,19,14,11,26,17,13,17,23,19,17,19
    };
    byte i, pad;
    for (i = 0; i < 8; ++i) entry(rows[i], ship[i], 0, 4, x);
    for (i = 0; i < 3; ++i) entry(sky[i], stars, 1, 20, 6 + 33 * i);
    entry(rail, stripe, 2, 20, 0);
    entry(rail + 5, stripe, 2, 20, 80);
    entry(dock, stripe, 3, 6, target);
    for (i = 0; i < 243; ++i) {
        if (i >= 192 && i < 197) zone(i, dock);
        else if (i == 24 || (i >= 198 && (i & 7) < 3)) zone(i, rail);
        else zone(i, sky_at(i));
    }
    place();
    HW(0x20) = 0x80;
    HW(0x21) = 0x54;
    HW(0x22) = 0x9a;
    HW(0x23) = 0x0f;
    HW(0x25) = 0x98;
    HW(0x29) = 0x54;
    HW(0x34) = HW(0x38) = 0;
    HW(0x30) = (uint16_t)dll;
    HW(0x2c) = (uint16_t)dll >> 8;
    HW(0x3c) = 0x40;  /* enable DMA only after the full DLL is ready */
    HW(0x15) = HW(0x16) = 4;
    for (;;) {
        while (MSTAT & 0x80) { }
        while (!(MSTAT & 0x80)) { }
        ++tick;
        HW(0x17) = tune[tick >> 4];
        HW(0x19) = (15 - (tick & 15)) >> 2;
        HW(0x18) = chime > 6 ? 12 : 8;
        HW(0x1a) = chime >> 1;
        if (chime) --chime;
        HW(0x2d) = tick & 8 ? 0x2c : 0x0f;
        pad = ~SWCHA;
        if ((pad & 0x40) && x > 4) --x;
        if ((pad & 0x80) && x < 140) ++x;
        if ((pad & 0x10) && y > 28) {
            zone(y + 15, sky_at(y + 15));
            --y;
        } else if ((pad & 0x20) && y < 176) {
            zone(y, sky_at(y));
            ++y;
        }
        if (y == 176 && x >= target && x <= target + 8) {
            chime = 12;
            target = target < 72 ? 112 : 20;
            dock[4] = target;
        }
        place();
    }
}
