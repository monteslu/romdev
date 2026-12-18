// Mode 4, page flipped at vblank. Four neighbouring angles share
// a dictionary of 4x4 gradients. Each row of a pattern is one ARM word.
#include <tonc.h>
typedef struct {
  short x, y;
  u8 size, pad[3];
  u32 mask[12];
} Spot;
typedef struct {
  const u16 *map;
  const u32 *tiles;
} View;
#define VIEWS ((const View *)0x08010200)
#define POSES ((const u8 *)0x08011000)
#define STATE ((volatile u8 *)0x0203f000)
static volatile unsigned ticks;
static void blank(void) { ticks++; }
extern void strip(u32 *out, const u16 *map, const u32 *tiles, int shift)
    __attribute__((long_call));
static void terrain(u32 *out, const u16 *map, const u32 *tiles, int sx,
                    int sy) {
  u32 edge[240];
  for (int row = 0; row < 160;) {
    int y = sy + row, line = y & 3, cnt = 4 - line;
    if (cnt > 160 - row)
      cnt = 160 - row;
    const u16 *m = map + (y >> 2) * 128 + (sx >> 2);
    strip(cnt == 4 ? out : edge, m, tiles, (sx & 3) * 8);
    if (cnt != 4)
      for (int i = 0; i < 60 * cnt; i++)
        out[i] = edge[line * 60 + i];
    out += 60 * cnt;
    row += cnt;
  }
}
static u16 *screen;
static inline void dot(int x, int y, u16 c) {
  if ((unsigned)x >= 240 || (unsigned)y >= 160)
    return;
  u16 *p = screen + y * 120 + (x >> 1);
  *p = (x & 1) ? ((*p & 255) | (c << 8)) : ((*p & 0xff00) | c);
}
static void crystal(int x, int y, int lit, int small) {
  int r = small ? 3 : 5;
  for (int j = -r; j <= r; j++) {
    int w = r - (j < 0 ? -j : j);
    for (int i = -w; i <= w; i++) {
      int color = i == -w || i == w ? 192
                  : !lit            ? 18
                  : i + j < -2      ? 205
                  : j > 1           ? 202
                  : i < 0           ? 204
                                    : 203;
      dot(x + i, y + j, color);
    }
  }
}
static const int bounce[] = {0, 1, 2, 2, 2, 1, 0, -1, -2, -2, -2, -1};
static void paint(int yaw, int pos, int from, int walk, int face, int lift,
                  int score, int time) {
  const View *v = VIEWS + yaw;
  const Spot *spots = (const Spot *)(v->map + 11008), *a = spots + from,
             *b = spots + pos, *p = walk > 4 ? a : b;
  int x = b->x + (((a->x - b->x) * walk) >> 3),
      y = b->y + (((a->y - b->y) * walk) >> 3);
  int sx = x < 120   ? 0
           : x > 392 ? 272
                     : x - 120,
      sy = y < 94    ? 0
           : y > 278 ? 184
                     : y - 94;
  terrain((u32 *)screen, v->map, v->tiles, sx, sy);
  for (int i = 1; i <= 7; i++) {
#ifdef FOX_HOLLOW
    const Spot *g = spots + perch[i-1];
    if(hidden(i-1) || (g->mask[6]&7))continue;
    if(i>=4){
      int bx=g->x-sx, by=g->y-sy-14+bounce[(time+i)%12];
      if(i==7)for(int j=-7;j<=7;j++){
        int w=j*j/9;
        dot(bx-6+w,by+j,205);dot(bx+6-w,by+j,205);
      }
      if(i!=7 || area==2){
        int size=i==7?2:1;
        for(int j=-4*size;j<=4*size;j++){
          int w=j<0?-j:j;
          for(int k=-2*size;k<=2*size;k++)dot(bx+j,by+k-w/2,192);
        }
        dot(bx-1,by-1,205);dot(bx+1,by-1,205);
      }
      continue;
    }
#else
    const Spot *g = spots + gems[i];
#endif
    if (!(score & (1 << (i - 1))) && !(g->mask[6] & 7))
      crystal(g->x - sx, g->y - sy - 7 + bounce[(time + i * 3) % 12], 1, 0);
  }
  int wet = height[walk > 4 ? from : pos] == 0;
  int action = lift ? 2 : walk > 0 && walk < 7;
  const u8 *sprite =
      POSES +
      ((p->size * 3 + action) * 8 + ((face - ((yaw + 8) >> 4)) & 7)) * 960;
  x -= sx;
  y -= sy;
  if (!(p->mask[6] & 1)) {
    if (wet) {
      int w = 8 + time % 6;
      for (int i = -w; i <= w; i++) {
        int h = (w * w - i * i) >> 6;
        if ((i + time) % 7)
          dot(x + i, y + h, 207);
        if ((i - time) % 5)
          dot(x + i, y - h, 96);
      }
    } else {
      for (int j = -2; j <= 1; j++)
        for (int i = -8; i <= 8; i++)
          if (i * i + 12 * j * j < 62)
            dot(x + i, y + j, 7);
    }
  }
  int foot = y - lift + (wet && !lift ? 6 : 0) - (walk >= 3 && walk <= 5);
  for (int j = 0; j < 40; j++) {
    int dy = foot - 40 + j, rise = y - dy;
    if (wet && dy >= y)
      break;
    for (int i = 0; i < 24; i++) {
      u8 c = sprite[j * 24 + i];
      if (c && !(p->mask[i >> 1] & (1u << (rise >> 1))))
        dot(x - 12 + i, dy, c);
    }
  }
  for (int i = 0; i < 7; i++)
    crystal(7 + i * 10, 7, score & (1 << i), 1);
#ifdef FOX_HOLLOW
  for(int i=0;i<hearts;i++)crystal(200+i*10,7,!(shield&&(time&2)),1);
  if(!hearts)for(int i=0;i<7;i++)crystal(80+i*12,40,0,0);
#endif
  if (score == 127)
    for (int i = 0; i < 7; i++)
      crystal(x + 15 * (i - 3),
              y - 49 + (i - 3) * (i - 3) + bounce[(i + time) % 12], 1, 1);
}
// Channel 3 carries a rounded bass under the pulse lead. The two
// pulse channels trade the answering melody and pickup arpeggio.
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
      REG_SND3CNT = 0x4070;
      REG_SND3FREQ = 0xc000 | bass[k >> 2];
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
int main(void) {
  irq_init(NULL);
  irq_add(II_VBLANK, blank);
  sound_init();
  for (int i = 0; i < 256; i++)
    pal_bg_mem[i] = ((const u16 *)0x08010000)[i];
#ifdef FOX_HOLLOW
  beginHollow();
#endif
  REG_DISPCNT = 0x404;
  int yaw = 0, pos = 498, from = 498, walk = 0, face = 0, score = 0, hop = 0,
      t = 0, page = 1, fx = 0;
  const int delta[] = {32, 33, 1, -31, -32, -33, -1, 31};
  for (;;) {
    unsigned start = ticks;
    int k = ~REG_KEYS;
    if (k & KEY_START) {
#ifdef FOX_HOLLOW
      beginHollow();
#endif
      pos = from = 498;
      walk = yaw = face = score = hop = fx = 0;
    }
#ifdef FOX_HOLLOW
    if(ended())k=0;
#endif
    if (hop)
      hop--;
    if (fx)
      fx--;
    int jumping = (k & KEY_A) && !hop;
    if (jumping)
      hop = 16;
    if (k & (KEY_B | KEY_R | KEY_L))
      yaw = (yaw + ((k & (KEY_L | KEY_LEFT)) ? 127 : 1)) & 127;
    else if (!walk && (k & 0xf0)) {
      int d = (k & KEY_RIGHT)  ? ((k & KEY_UP)     ? 3
                                  : (k & KEY_DOWN) ? 1
                                                   : 2)
              : (k & KEY_LEFT) ? ((k & KEY_UP)     ? 5
                                  : (k & KEY_DOWN) ? 7
                                                   : 6)
              : (k & KEY_UP)   ? 4
                               : 0;
      face = (d + ((yaw + 8) >> 4)) & 7;
      int next = pos + delta[face], s = height[next] - height[pos];
      if (height[next] != 255 && s <= (hop ? 39 : 14) && s >= -40) {
        from = pos;
        pos = next;
        walk = 8;
      }
    }
    if (walk)
      walk -= 2;
#ifdef FOX_HOLLOW
    int event=hollow(pos,hop);
    if(event)fx=12;
    score=loot;
#else
    for (int i = 0; i < 7; i++)
      if (!walk && pos == gems[i + 1] && !(score & (1 << i))) {
        score |= 1 << i;
        fx = 12;
      }
#endif
    music(t, fx, jumping);
    screen = (u16 *)(0x06000000 + page * 0xa000);
    paint(yaw, pos, from, walk, face, (hop * (16 - hop)) >> 2, score, t);
    do {
      VBlankIntrWait();
    } while (ticks - start < 2);
#ifdef FOX_HOLLOW
    if(event==3 || (k&KEY_START))for(int i=0;i<192;i++){
      u16 c=((const u16 *)0x08010000)[i];
      pal_bg_mem[i]=area==1?(c&31744)|((c&31)<<5)|((c>>5)&31):area==2?(c&31)|((c&992)<<5)|((c>>5)&992):c;
    }
#endif
    REG_DISPCNT = 0x404 | (page << 4);
    page ^= 1;
    STATE[0] = yaw;
    STATE[1] = score;
    STATE[2] = pos;
    STATE[3] = pos >> 8;
    STATE[4] = hop;
    STATE[5] = height[pos];
    STATE[6] = ticks - start;
    STATE[7] = ++t;
  }
}
