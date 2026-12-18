// Ridge for the single-screen Macintosh II Color QuickDraw preview.
#include "romdev_mac.h"
typedef unsigned char B;
typedef unsigned short U;
typedef unsigned long L;
#define ram ((volatile U *)0x20000)
#define back ((B *)0x40000)
#define W 260
/*TABLES*/
typedef struct {
  int x, y;
  B size, mask[3];
} Projection;
typedef struct {
  Projection pt[1024];
  U tile[86][128];
} View;
static const int moves[] = {32, 33, 1, -31, -32, -33, -1, 31};
static const int arc[] = {0, 12, 22, 26, 22, 12};
static void box(B *screen, int x, int y, int w, int h, int c) {
  B *row = screen + (L)y * 640 + x;
  for (int j = 0; j < h; j++, row += 640)
    for (int i = 0; i < w; i++)
      row[i] = c;
}
static void text(B *screen, int x, int y, const char *s, int c) {
  for (; *s; s++, x += 12)
    if (*s != ' ')
      for (int j = 0; j < 7; j++)
        for (int i = 0; i < 5; i++)
          if (font[(*s - 'A') * 7 + j] & (16 >> i))
            box(screen, x + i * 2, y + j * 2, 2, 2, c);
}
static void chrome(B *s) {
  RGBColor slate = {0x3050, 0x5151, 0x6a6a};
  RGBForeColor(&slate);
  PaintRect(&(*GetMainDevice())->gdRect);
  Rect r;
  RGBColor ink = {0x1414, 0x2222, 0x3838}, paper = {0xe5e5, 0xe7e7, 0xd8d8};
  RGBForeColor(&ink);
  SetRect(&r, 61, 51, 589, 447);
  PaintRect(&r);
  OffsetRect(&r, -5, -5);
  PaintRect(&r);
  RGBForeColor(&paper);
  InsetRect(&r, 2, 2);
  PaintRect(&r);
  box(s, 58, 48, 524, 2, 1);
  for (int y = 54; y < 72; y += 3)
    box(s, 66, y, 508, 1, 6);
  box(s, 72, 53, 18, 18, 9);
  box(s, 74, 54, 15, 15, 0);
  box(s, 76, 56, 11, 11, 1);
  box(s, 237, 52, 166, 21, 9);
#ifdef FOX_HOLLOW
  text(s, 259, 55, "FOX HOLLOW", 0);
#else
  text(s, 249, 55, "RIDGE  COLOR", 0);
#endif
  box(s, 62, 78, 516, 324, 0);
}
static void hud(B *s, int score) {
  RGBColor bg = {0xe5e5, 0xe7e7, 0xd8d8};
  RGBForeColor(&bg);
  Rect r;
  SetRect(&r, 60, 406, 580, 438);
  PaintRect(&r);
#ifdef FOX_HOLLOW
  text(s,76,415,!hearts?"GAME OVER":score==127?"YOU WIN":area==2?"DUSK":area?"AUTUMN":"SPRING",0);
#else
  text(s, 76, 415, score == 127 ? "ALL FOUND" : "CRYSTALS", 0);
#endif
#ifdef FOX_HOLLOW
  text(s,438,415,ended()?"START AGAIN":hearts==3?"THREE LIVES":hearts==2?"TWO LIVES":"LAST LIFE",0);
#else
  text(s, 438, 415, score == 127 ? "START AGAIN" : "B TO ROTATE", 0);
#endif
  for (int i = 0; i < 7; i++)
    for (int j = -10; j <= 10; j++) {
      int d = (10 - (j < 0 ? -j : j)) * 3 / 4, x = 221 + 32 * i;
      box(s, x - d, 422 + j, d * 2 + 1, 1, 0);
      if (d > 1) {
        box(s, x - d + 1, 422 + j, d, 1, (score >> i) & 1 ? 4 : 1);
        box(s, x + 1, 422 + j, d - 1, 1, (score >> i) & 1 ? 3 : 8);
      }
    }
}
static void ground(const View *v, int x, int y) {
  const L *atlas = (const L *)ROMDEV_DATA;
  for (int j = 0; j < 41; j++) {
    const U *id = &v->tile[y + j][x];
    L *out = (L *)(back + 1040L * j);
    for (int i = 0; i < 65; i++, out++) {
      const L *t = atlas + ((L)*id++ << 2);
      out[0] = t[0];
      out[65] = t[1];
      out[130] = t[2];
      out[195] = t[3];
    }
  }
}
static void dot(int x, int y, int color) {
  if ((U)x < W && (U)y < 164)
    back[(L)y * W + x] = color;
}
static void draw(const View *v, int cell, int ox, int oy, int score, int pose,
                 int lift) {
  for (int i = 0; i < 7; i++)
#ifdef FOX_HOLLOW
    if (!hidden(i)) {
#else
    if (!(score & (1 << i))) {
#endif
#ifdef FOX_HOLLOW
      const Projection *g=&v->pt[perch[i]];
#else
      const Projection *g = &v->pt[gems[i]];
#endif
      int x = g->x - ox, y = g->y - oy;
      if (x < -6 || x > 265 || y < 0 || y > 182)
        continue;
#ifdef FOX_HOLLOW
      if(i>=3){
        if(i==6)for(int j=-7;j<=7;j++){
          int w=j*j/9;
          dot(x-6+w,y-10+j,3);dot(x+6-w,y-10+j,3);
        }
        if(i!=6||area==2){
          for(int j=-6;j<=6;j++)for(int k=-2;k<=2;k++)dot(x+j,y-12+k-(j<0?-j:j)/2,0);
          dot(x-1,y-13,1);dot(x+1,y-13,1);
        }
        continue;
      }
#endif
      for (int j = -7; j <= 7; j++) {
        int d = (7 - (j < 0 ? -j : j)) * 3 / 4;
        if (g->mask[1] & (1 << ((10 - j) * 3 / 16)))
          continue;
        for (int k = -d; k <= d; k++)
          dot(x + k, y - 10 + j,
              k == -d || k == d ? 0
              : k < 0           ? 4
              : j < 1           ? 3
                                : 2);
      }
      if (!(g->mask[1] & 4))
        dot(x - 1, y - 13, 1);
    }
  const Projection *p = &v->pt[cell];
  int x = p->x - ox, y = p->y - oy, wet = !heights[cell];
  if (!(p->mask[1] & 1))
    for (int k = -9; k <= 9; k++) {
      int q = k * k / 36;
      dot(x + k, y - q, wet ? 5 : 6);
      if (!wet)
        dot(x + k, y - 1 - q, 6);
    }
  const B *pixels = ROMDEV_DATA + 1048576UL + 48UL * sizeof(View) +
                    ((L)p->size * 24 + pose) * 960;
  for (int j = 0; j < 40; j++) {
    int rise = 39 - j + lift;
    if (wet && rise < 4)
      continue;
    for (int k = 0; k < 24; k++) {
      int c = pixels[j * 24 + k];
      if (c != 255 && !(p->mask[k / 8] & (1 << (rise * 3 / 16))))
        dot(x - 12 + k, y - rise, c);
    }
  }
}
void main(void) {
  GDHandle gd = GetMainDevice();
  if (!HasDepth(gd, 8, 1, 1) || SetDepth(gd, 8, 1, 1))
    return;
  PixMap *screen = *(*gd)->gdPMap;
  ColorSpec entries[256];
  for (int i = 0; i < 256; i++) {
    L c = palette[i];
    entries[i].value = i;
    entries[i].rgb.red = (c >> 16) * 257;
    entries[i].rgb.green = ((c >> 8) & 255) * 257;
    entries[i].rgb.blue = (c & 255) * 257;
  }
  SetEntries(0, 255, entries);
  chrome(screen->baseAddr);
  PixMap src;
  src.pixelSize = 8;
  src.baseAddr = back;
  src.rowBytes = 0x8000 | W;
  SetRect(&src.bounds, 0, 0, W, 164);
  Rect from, to;
  SetRect(&to, 64, 80, 576, 400);
  int a = 0, cell = 498, dir = 0, jump = 0, score = 0, step = 0, old = -1;
#ifdef FOX_HOLLOW
  beginHollow();chime();
#endif
  B map[16];
  for (;;) {
    L t = ticks();
    keys(map);
#ifdef FOX_HOLLOW
    if(ended())map[15]=map[6]=map[1]=0;
#endif
    int pad = map[15], rot = ((a + 3) / 6) & 7;
    if (map[4] & 16) {
      a = jump = dir = step = score = 0;
#ifdef FOX_HOLLOW
      beginHollow();
#endif
      cell = 498;
    } else if (map[6] & 2)
      a = (a + ((pad & 8) ? 47 : 1)) % 48;
    else if (pad & 120) {
      int heading = (pad & 64) ? 4 : (pad & 32) ? 0 : (pad & 16) ? 2 : 6;
      dir = (heading + rot) & 7;
      int next = cell + moves[dir], delta = heights[next] - heights[cell];
      if (heights[next] != 255 && delta >= -9 && delta <= 9) {
        cell = next;
        step ^= 1;
      }
#ifndef FOX_HOLLOW
      for (int i = 0; i < 7; i++)
        if (gems[i] == cell && !(score & (1 << i))) {
          score |= 1 << i;
          chime();
        }
#endif
    } else
      step = 0;
    if (jump)
      jump--;
    else if (map[1] & 32)
      jump = 5;
#ifdef FOX_HOLLOW
    if(jump==5)chime();
    int event=hollow(cell,jump);
    if(event){chime();old=-1;}
    if((event==3&&!ended())||(map[4]&16)){
      for (int i=112;i<256;i++){
        L c=palette[i];
        entries[i].rgb.red=(area==1?((c>>8)&255):c>>16)*257;
        entries[i].rgb.green=(area==1?c>>16:area==2?(c&255):((c>>8)&255))*257;
        entries[i].rgb.blue=(area==2?((c>>8)&255):(c&255))*257;
      }
      SetEntries(0,255,entries);
    }
    score=loot;
#endif
    if (old != score) {
      hud(screen->baseAddr, score);
      old = score;
    }
    const View *v = (const View *)(ROMDEV_DATA + 1048576UL) + (L)a;
    int x = v->pt[cell].x - 128, y = v->pt[cell].y - 94;
    if (x < 0)
      x = 0;
    if (x > 252)
      x = 252;
    if (y < 0)
      y = 0;
    if (y > 180)
      y = 180;
    ground(v, x >> 2, y >> 2);
    draw(v, cell, x & ~3, y & ~3, score,
         ((dir - (a + 3) / 6) & 7) + (jump ? 16 : step * 8), arc[jump]);
    SetRect(&from, x & 3, y & 3, (x & 3) + 256, (y & 3) + 160);
    // Present at a fixed tick even when the number of visible gems changes.
    while (ticks() - t < 5) {
    }
    CopyBits(&src, screen, &from, &to, 0, 0);
    ram[0] = a;
    ram[1] = ticks() - t;
    ram[2]++;
    ram[3] = ticks();
    ram[4] = score;
    ram[5] = cell;
    ram[6] = jump;
    while (ticks() - t < 6) {
    }
  }
}
