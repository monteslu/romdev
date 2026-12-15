/* Rooftop Courier - one-file NES starter. Fly to the gold stars with
 * the D-pad. Hold A to boost. Each pickup adds a light to the top rail.
 *
 * Build with platform "nes", language "c", linkerConfig "chr-ram".
 * The preset supplies the iNES header, an OAM page at $0200 and a stub
 * NMI. Poll vblank directly so no other source files are needed. */
#include <stdint.h>

/* PPU registers. */
#define PPUCTRL    (*(volatile uint8_t*)0x2000)
#define PPUMASK    (*(volatile uint8_t*)0x2001)
#define PPUSTATUS  (*(volatile uint8_t*)0x2002)
#define PPUADDR    (*(volatile uint8_t*)0x2006)
#define PPUDATA    (*(volatile uint8_t*)0x2007)
#define OAMADDR    (*(volatile uint8_t*)0x2003)
#define OAMDMA     (*(volatile uint8_t*)0x4014)

/* Shadow OAM - DMA'd to PPU sprite RAM every vblank by the main loop. */
#pragma bss-name(push, "OAM")
uint8_t oam[256];
#pragma bss-name(pop)


#define REG(a) (*(volatile uint8_t*)(a))

/* Each 2bpp tile has eight bytes for each of two bitplanes.
 * Empty sky, glint, tower windows, roof, courier, star and lamp. */
static const uint8_t tiles[] = {
    0,0,0,0,0,0,0,0, 0,0,0,0,0,0,0,0,
    0,0,0,8,0,0,0,0, 0,0,0,0,0,0,0,0,
    255,153,153,255,255,159,159,255, 0,102,102,0,0,96,96,0,
    255,0,0,255,255,255,255,255, 255,255,0,0,0,0,0,0,
    0,14,25,129,254,255,126,16, 0,14,23,15,0,60,0,16,
    24,24,255,126,60,126,102,66, 0,24,60,24,24,0,0,0,
    0,0,60,60,60,60,0,0, 0,0,0,24,24,0,0,0
};
static const uint8_t palette[] = {
    0x0f,0x02,0x12,0x21, 0x0f,0x0f,0x0f,0x0f,
    0x0f,0x0f,0x0f,0x0f, 0x0f,0x0f,0x0f,0x0f,
    0x0f,0x2c,0x12,0x30, 0x0f,0x28,0x16,0x30
};
static const uint8_t roofs[16] = {
    24,24,22,22,23,25,25,26,24,24,25,23,23,21,21,24
};

static void wait_vblank(void) {
    /* Spin until bit 7 of PPUSTATUS is set, then reset latch. */
    while ((PPUSTATUS & 0x80) == 0) { /* wait */ }
}

static void ppu_addr(uint16_t a) {
    PPUSTATUS;             /* clear address latch */
    PPUADDR = (uint8_t)(a >> 8);
    PPUADDR = (uint8_t)(a & 0xFF);
}

static uint8_t read_pad(void) {
    uint8_t i, pad = 0;
    REG(0x4016) = 1;
    REG(0x4016) = 0;
    for (i = 0; i < 8; ++i)
        pad = (pad << 1) | (REG(0x4016) & 1);
    return pad;
}

void main(void) {
    static const uint16_t melody[16] = {
        427,285,213,253,339,285,213,190,507,339,253,285,380,285,226,253
    };
    uint16_t i, period;
    uint8_t x = 96, y = 99, tx = 172, ty = 99;
    uint8_t tick = 0, chime = 0, lamps = 0;
    uint8_t pad, speed, col, row, star = 17;

    PPUCTRL = PPUMASK = 0;
    wait_vblank();
    wait_vblank();
    ppu_addr(0);
    for (i = 0; i < sizeof(tiles); ++i) PPUDATA = tiles[i];
    ppu_addr(0x3f00);
    for (i = 0; i < sizeof(palette); ++i) PPUDATA = palette[i];

    /* A nametable is 960 tile numbers followed by 64 attribute bytes. */
    ppu_addr(0x2000);
    for (row = 0; row < 30; ++row) {
        for (col = 0; col < 32; ++col) {
            star = star * 33 + 17;
            if (row == roofs[col & 15]) PPUDATA = 3;
            else if (row > roofs[col & 15]) PPUDATA = 2;
            else PPUDATA = star < 30;
        }
    }
    for (i = 0; i < 64; ++i) PPUDATA = 0;
    for (i = 0; i < 256; i += 4) oam[i] = 255;
    oam[1] = 4;
    oam[2] = 0;
    oam[5] = 5;
    oam[6] = 1;
    REG(0x4015) = 1;  /* pulse 1 */
    REG(0x4001) = 8;

    for (;;) {
        pad = read_pad();
        speed = pad & 128 ? 3 : 1;
        if ((pad & 1) && x < 235) { x += speed; oam[2] = 0; }
        if ((pad & 2) && x > 12) { x -= speed; oam[2] = 64; }
        if ((pad & 4) && y < 156) y += speed;
        if ((pad & 8) && y > 32) y -= speed;
        if (x + 7 >= tx && x <= tx + 7 && y + 7 >= ty && y <= ty + 7) {
            tx = 20 + (tx + 87) % 200;
            ty = 40 + (ty + 31) % 110;
            chime = 12;
            lamps = (lamps + 1) & 7;
        }
        oam[0] = y;
        oam[3] = x;
        oam[4] = ty + ((tick >> 3) & 1);
        oam[7] = tx;
        for (i = 0; i < 7; ++i) {
            oam[8 + i*4] = i < lamps ? 17 : 255;
            oam[9 + i*4] = 6;
            oam[10 + i*4] = 1;
            oam[11 + i*4] = 80 + i * 14;
        }

        /* Pulse arpeggio and a higher two-note pickup cue. */
        if (chime == 12 || chime == 6 || (!chime && !(tick & 15))) {
            period = chime ? (chime > 6 ? 142 : 106) : melody[tick >> 4];
            REG(0x4000) = chime ? 0xb6 : 0x73;
            REG(0x4002) = period;
            REG(0x4003) = 8 | (period >> 8);
        }
        if (chime) {
            if (!--chime) REG(0x4000) = 0x30;
        } else if ((tick & 15) == 10) REG(0x4000) = 0x30;
        ++tick;

        /* Rendering is enabled only after a complete first DMA. */
        wait_vblank();
        OAMADDR = 0;
        OAMDMA = 2;
        REG(0x2005) = 0;
        REG(0x2005) = 0;
        PPUMASK = 0x1e;
    }
}
