#define PLANAR
// PALETTE
typedef unsigned char B;
typedef unsigned short U;
typedef unsigned long L;
#define REG(n) (*(volatile U *)(0xdff000 + (n)))
#define PTR(n) (*(volatile L *)(0xdff000 + (n)))
static const signed char wave[] __attribute__((aligned(2))) = {
    0,   26,  48,   64,   79,  89,  98,  103, 104, 98,  90,
    81,  68,  54,   36,   18,  0,   -18, -36, -54, -68, -81,
    -90, -98, -104, -103, -98, -89, -79, -64, -48, -26};
static const U melody[] = {532, 447, 355, 398, 474, 355, 316, 355,
                           532, 447, 355, 266, 299, 355, 398, 447};
static U copper[2][22];
static B *page;
static void sync(void) {
  while (((PTR(4) >> 8) & 511) >= 250) {
  }
  while (((PTR(4) >> 8) & 511) < 250) {
  }
}
static void init(void) {
  REG(0x8e) = 0x2c81;
  REG(0x90) = 0xf4c1;
  REG(0x92) = 0x38;
  REG(0x94) = 0xd0;
  REG(0x104) = 0;
  REG(0x108) = REG(0x10a) = 120;
  for (int i = 0; i < 16; i++)
    REG(0x180 + 2 * i) = palette[i];
  for (int p = 0; p < 2; p++) {
    U *list = copper[p];
    for (int i = 0; i < 4; i++) {
      list[i * 4] = 0xe0 + 4 * i;
      list[i * 4 + 1] = p + 1;
      list[i * 4 + 2] = 0xe2 + 4 * i;
      list[i * 4 + 3] = 40 * i;
    }
    list[16] = 0x102;
    list[18] = 0x100;
    list[19] = 0x4200;
    list[20] = 0xffff;
    list[21] = 0xfffe;
    PTR(0xa0 + p * 16) = (L)wave;
    REG(0xa4 + p * 16) = 16;
    REG(0xa6 + p * 16) = 500;
    REG(0xa8 + p * 16) = 0;
  }
  REG(0x96) = 0x8243;
}
extern void drawHero(const B *, B *);
extern const B banks[], hero[], maps[], stamp[];
extern void expand(const B *, B *, int);
static inline void dot(int x, int y, int c) {
  if ((unsigned)x >= 320)
    return;
  B *dst = page + y * 160 + (x >> 3);
  B mask = 128 >> (x & 7);
  const B *inks = stamp + ((x & 7) << 6) + (c << 2);
  B keep = ~mask;
  dst[0] = (dst[0] & keep) | inks[0];
  dst[40] = (dst[40] & keep) | inks[1];
  dst[80] = (dst[80] & keep) | inks[2];
  dst[120] = (dst[120] & keep) | inks[3];
}
#define OX 40
#define OY 11
// HUD and shadow spans touch at most three adjacent plane bytes.
// One mask per byte replaces a four-plane read/modify/write per pixel.
static inline void span(int x, int y, int width, int c) {
  int pos = x & 7;
  B *dst = page + (y + OY) * 160 + ((x + OX) >> 3);
  while (width > 0) {
    int end = pos + width;
    B mask = (255 >> pos) & (end < 8 ? (255 << (8 - end)) : 255);
    for (int plane = 0; plane < 4; plane++) {
      B *d = dst + plane * 40;
      *d = (c & (1 << plane)) ? *d | mask : *d & ~mask;
    }
    dst++;
    width = end - 8;
    pos = 0;
  }
}
static void outline(void) {
  // OUTLINE
}
// GAME
int main(void) {
  init();
  Race swimmer;
  reset(&swimmer);
  int frame = 0, beat = 0;
  for (;;) {
    U joy = REG(12);
    int fire = !(*(volatile B *)0xbfe001 & 128);
    int left = !!(joy & 512), right = !!(joy & 2), up = left ^ !!(joy & 256),
        down = right ^ !!(joy & 1);
    int t = beat++;
    page = (B *)((frame & 1) ? 0x20000L : 0x10000L);
    int sector = (((swimmer.heading - 13) & 255) * 24) >> 8;
    expand(maps + (L)sector * 2000, page, 0);
    expand(maps + (L)frame * 2000, page, 1);
    if (!(t & 3))
      REG(0xa6) = melody[(t >> 2) & 15];
    REG(0xa8) = 14 - (t & 3) * 3;
    static const U roots[] = {1064, 796, 894, 948};
    REG(0xb8) = (fire ? 12 : 9) - (t & 3) * 2;
    REG(0xb6) = roots[(t >> 4) & 3];
    for (int j = 0; j < 4; j++)
      run(&swimmer, right - left, fire || up, down, fire);
    inlet(&swimmer, banks);
    paintRace(&swimmer, frame);
    sync();
    PTR(0x80) = (L)copper[frame & 1];
    REG(0x88) = 0;
    REG(0x96) = 0x8380;
    if (++frame == 24)
      frame = 0;
  }
}
