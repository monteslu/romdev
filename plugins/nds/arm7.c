// ARM7 owns the touch SPI bus. Sample once per frame in VBlank.
#define H(a) (*(volatile unsigned short *)(a))
#define SPI H(0x040001c0)
#define DATA H(0x040001c2)
static unsigned send(unsigned b) {
    DATA = b;
    while (SPI & 128) {}
    return DATA;
}
static unsigned adc(unsigned cmd) {
    SPI = 0x8a01;
    send(cmd);
    unsigned hi = send(0);
    SPI = 0x8201;
    return (hi << 5) | (send(0) >> 3);
}
int main(void) {
    H(0x04000304) = 1;
    H(0x04000500) = 0x807f;
    H(0x04000504) = 0x200;
    volatile unsigned *tone = (unsigned *)0x04000480; // PSG channel 8
    volatile unsigned *event = (unsigned *)0x023b0004;
    unsigned remaining = 0;
    for (;;) {
        while (H(0x04000006) >= 192) {}
        while (H(0x04000006) < 192) {}
        if (*event) {
            *tone = 0;
            H(0x04000488) = 65536 - (*event == 1 ? 2383 : 10690);
            *tone = 0xe3400028;
            *event = 0;
            remaining = 10;
        } else if (remaining) {
            remaining--;
            *tone = remaining ? (0xe3400000 | (remaining << 2)) : 0;
        }
        unsigned xy = 0;
        if (!(H(0x04000136) & 64)) {
            unsigned x = adc(0xd0) >> 4;
            unsigned y = adc(0x90) >> 4;
            xy = 0x80000000 | (y << 8) | x;
        }
        *(volatile unsigned *)0x023b0000 = xy;
    }
}
