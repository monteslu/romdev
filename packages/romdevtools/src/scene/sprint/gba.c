#pragma GCC optimize("O3")
#include <tonc.h>
static volatile unsigned ticks;
static void blank(void) { ticks++; }
static u16 *screen;
static inline __attribute__((always_inline)) void dot(int x, int y, u16 c) {
  if ((unsigned)x >= 240 || (unsigned)y >= 160)
    return;
  u16 *p = screen + y * 120 + (x >> 1);
  *p = (x & 1) ? ((*p & 255) | (c << 8)) : ((*p & 0xff00) | c);
}
static void sound_init(void) {
  REG_SNDSTAT = 0x80;
  REG_SNDDMGCNT = 0xff77;
  REG_SNDDSCNT = 2;
  REG_SND3SEL = 0x40;
  REG_WAVE_RAM0 = 0xeffedb98;
  REG_WAVE_RAM1 = 0x9abccdef;
  REG_WAVE_RAM2 = 0x12123456;
  REG_WAVE_RAM3 = 0x76543211;
  REG_SND3SEL = 0x80;
}
static void music(int t, int pickup, int hop) {
  static const unsigned short notes[] = {1046, 1155, 1252, 1379, 1449,
                                         1547, 1602, 1650, 1714, 1750,
                                         1797, 1825, 1849, 1881};
  static const u8 tune[] = {8, 0, 10, 11, 0, 10, 8,  6,  5,  0,  6,  8,  7,
                            0, 5, 0,  8,  0, 10, 11, 12, 11, 10, 8,  6,  8,
                            7, 5, 6,  0,  0, 0,  10, 11, 12, 0,  11, 10, 8,
                            6, 8, 0,  11, 8, 10, 7,  5,  0,  6,  0,  8,  10,
                            8, 6, 5,  0,  7, 0,  10, 7,  8,  0,  0,  0};
  static const u16 bass[] = {1547, 1452, 1297, 1379, 1547, 1452, 1297, 1379,
                             1602, 1297, 1547, 1379, 1452, 1297, 1379, 1547};
  if (t % 6 == 0) {
    int k = (t / 6) & 63;
    if (tune[k]) {
      REG_SND2CNT = 0x6240;
      REG_SND2FREQ = 0x8000 | notes[tune[k]];
    }
    if (!(k & 3)) {
      // Sustain the bass across the lead rests, at half volume.
      REG_SND3CNT = 0x4000;
      REG_SND3FREQ = 0x8000 | bass[k >> 2];
    }
    if ((k & 3) == 2) {
      REG_SND1SWEEP = 0;
      REG_SND1CNT = 0x3280;
      REG_SND1FREQ = 0x8000 | notes[5 + ((k >> 2) & 3)];
    }
    if ((k & 7) == 6) {
      REG_SND4CNT = 0x2136;
      REG_SND4FREQ = 0xc036;
    }
  }
  if (pickup == 12 || pickup == 9 || pickup == 6 || hop) {
    REG_SND2CNT = 0x7240;
    REG_SND2FREQ = 0x8000 | notes[hop            ? 9
                                  : pickup == 12 ? 8
                                  : pickup == 9  ? 10
                                                 : 12];
  }
}
#define OX 0
#define OY 0
#define PACKED_VIDEO
#define FAST_DRAW __attribute__((section(".iwram"), long_call))
#define POWER_HEIGHT 5
#define SPRAY_COUNT 44
#define WAKE_STEP 2
#define MAP_STEP 3
static unsigned char shoreline[120];
// GAME
int main(void) {
  irq_init(NULL);
  irq_add(II_VBLANK, blank);
  sound_init();
  for (int i = 0; i < 256; i++)
    pal_bg_mem[i] = ((const u16 *)0x08010000)[i];
  REG_DISPCNT = 0x404;
  static Race race;
  reset(&race);
  int page = 1, t = 0, dt = 2, previous = 0;
  for (;;) {
    unsigned start = ticks;
    int k = ~REG_KEYS;
    for (int step = 1; step < dt; step += 2)
      run(&race, !!(k & KEY_RIGHT) - !!(k & KEY_LEFT), k & (KEY_A | KEY_UP),
          k & KEY_DOWN, step == 1 && (k & ~previous & KEY_B));
    previous = k;
    music(t, race.notice == 25 ? 12 : 0, race.air == 31);
    screen = (u16 *)(0x06000000 + page * 0xa000);
    unsigned sea = 0x08020000 + ((race.time ? race.phase : t * 2) & 255) * 38400 + 45 * 240;
    if (race.launch) {
      // Project the sea with the same camera height as the ramp and shore.
      int step = (7300 << 12) / eye(&race);
      for (int row = 0; row < 115; row++) {
        REG_DMA3SAD = sea + ((row * step + 2048) >> 12) * 240;
        REG_DMA3DAD = (unsigned)(screen + (45 + row) * 120);
        REG_DMA3CNT = 0x84000000 | 60;
      }
    } else {
      REG_DMA3SAD = sea;
      REG_DMA3DAD = (unsigned)(screen + 45 * 120);
      REG_DMA3CNT = 0x84000000 | 6900;
    }
    int offset = ((race.heading - 13) * 4) & 1023;
    for (int row = 0; row < 45; row++) {
      REG_DMA3SAD = 0x08011000 + row * 1280 + offset;
      REG_DMA3DAD = (unsigned)(screen + 120 * row);
      REG_DMA3CNT = 0x84000000 | 60;
    }
    banks(&race);
    paintRace(&race, t++);
    do {
      VBlankIntrWait();
    } while (ticks - start < 2);
    REG_DISPCNT = 0x404 | (page << 4);
    page ^= 1;
    dt = limit(ticks - start + (dt & 1), 2, 10);
  }
}
