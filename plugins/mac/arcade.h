// Macintosh II arcade loop. The game owns scene(), reset() and play().
// Draw at 320 x 200 into an indexed PixMap. QuickDraw doubles the image.
#include "romdev_mac.h"
typedef unsigned char B;
typedef unsigned short U;
typedef unsigned long L;
typedef struct {
  U id;
  int tick, x, y, score, lives, mode, fire;
  int left, right, up, down, press;
  U seed;
} Arcade;
#define game (*(Arcade *)0x20000L)
#define pixels ((B *)0x40000L)
#define background ((B *)0x50000L)
static U rnd(void) { return game.seed = game.seed * 25173u + 13849u; }
static void pixel(int x, int y, int c) {
  if ((U)x < 320 && (U)y < 200)
    pixels[320L * y + x] = c;
}
static void line(int x, int y, int w, int c) {
  if ((U)y >= 200)
    return;
  if (x < 0) {
    w += x;
    x = 0;
  }
  if (x + w > 320)
    w = 320 - x;
  if (w <= 0)
    return;
  B *p = pixels + 320L * y + x;
  while (w--)
    *p++ = c;
}
static void box(int x, int y, int w, int h, int c) {
  for (int j = 0; j < h; j++)
    line(x, y + j, w, c);
}
static void erase(int x, int y, int w, int h) {
  for (int j = y; j < y + h; j++)
    if ((U)j < 200) {
      L at = 320L * j + x;
      for (int i = 0; i < w; i++)
        if ((U)(i + x) < 320)
          pixels[at + i] = background[at + i];
    }
}
static void disc(int x, int y, int r, int c) {
  for (int j = -r; j <= r; j++)
    for (int i = -r; i <= r; i++)
      if (i * i + j * j <= r * r)
        pixel(x + i, y + j, c);
}
static void color(ColorSpec *entry, U rgb) {
  entry->rgb.red = (rgb >> 8) * 0x1111u;
  entry->rgb.green = ((rgb >> 4) & 15) * 0x1111u;
  entry->rgb.blue = (rgb & 15) * 0x1111u;
}
static void sky(int horizon, int sun) {
  ColorSpec ramp[200];
  for (int y = 0; y < 200; y++) {
    if (y < horizon) {
      int t = y * 32 / horizon;
      for (int k = 0; k < 3; k++) {
        int shift = k * 4;
        int a = (palette[t >> 4] >> shift) & 15,
            b = (palette[1 + (t >> 4)] >> shift) & 15;
        U level = (a * 16 + (b - a) * (t & 15)) * 273u;
        if (k == 0)
          ramp[y].rgb.blue = level;
        else if (k == 1)
          ramp[y].rgb.green = level;
        else
          ramp[y].rgb.red = level;
      }
    } else
      color(&ramp[y], palette[3]);
    ramp[y].value = y + 16;
    L shade = (y + 16) * 0x01010101UL;
    L *dst = (L *)pixels + 80 * y;
    for (int j = 0; j < 80; j++)
      dst[j] = shade;
  }
  SetEntries(16, 199, ramp);
  for (int i = 0; i < 82; i++) {
    int x = rnd() % 320, y = 11 + rnd() % (horizon - 12);
    pixel(x, y, i % 4 ? 4 : 7);
    if (i % 11 == 0) {
      line(x - 1, y, 3, 7);
      pixel(x, y - 1, 7);
      pixel(x, y + 1, 7);
    }
  }
  if (sun > 0) {
    disc(sun, horizon - 24, 19, 5);
    disc(sun, horizon - 26, 17, 6);
  }
  if (sun < 0) {
    disc(-sun, horizon - 27, 16, 7);
    disc(-sun - 5, horizon - 31, 15, 1);
  }
  int h = horizon - 12;
  for (int x = 0; x < 320; x++) {
    h += (int)(rnd() >> 14) - 1 - (x % 3 == 0);
    if (h < horizon - 33)
      h += 2;
    if (h > horizon)
      h -= 2;
    for (int y = h; y <= horizon; y++)
      pixel(x, y, 4);
  }
}
static void note(int period) {
  if (period != 355)
    chime();
}
static void meter(void) {
  for (int i = 0; i < GOAL; i++)
    box(8 + 9 * i, 5, 6, 3, i < game.score ? 6 : 4);
  for (int i = 0; i < 3; i++)
    box(282 + 10 * i, 5, 7, 3, i < game.lives ? 13 : 4);
}
static void caption(int y, const char *s) {
  B str[64];
  int n = 0;
  while (*s && n < 63)
    str[++n] = *s++;
  str[0] = n;
  MoveTo(320 - StringWidth(str) / 2, y);
  DrawString(str);
}
static void footer(const char *s) {
  Rect r;
  SetRect(&r, 0, 440, 640, 480);
  EraseRect(&r);
  TextSize(16);
  caption(467, s);
}
static void finish(int won) {
  game.mode = won ? 3 : 2;
  footer(won ? "YOU WIN   B TO RESTART" : "GAME OVER   B TO RETRY");
  chime();
}
static void scene(void), reset(void), play(void);
void main(void) {
  GDHandle gd = GetMainDevice();
  if (!HasDepth(gd, 8, 1, 1) || SetDepth(gd, 8, 1, 1))
    return;
  ColorSpec colors[16];
  for (int i = 0; i < 16; i++) {
    colors[i].value = i;
    color(&colors[i], palette[i]);
  }
  SetEntries(0, 15, colors);
  RGBForeColor(&colors[7].rgb);
  RGBBackColor(&colors[0].rgb);
  TextSize(23);
  caption(31, TITLE);
  PixMap src;
  src.baseAddr = pixels;
  src.pixelSize = 8;
  src.rowBytes = 0x8000 | 320;
  SetRect(&src.bounds, 0, 0, 320, 200);
  Rect dst;
  SetRect(&dst, 0, 40, 640, 440);
  game.seed = 371;
  scene();
  for (int i = 0; i < 16000; i++)
    ((L *)background)[i] = ((L *)pixels)[i];
  for (;;) {
    game.tick = game.score = 0;
    game.lives = 3;
    game.mode = 1;
    game.left = game.right = game.up = game.down = game.fire = game.press = 0;
    reset();
    meter();
    footer(HINT);
    play();
    game.id = 0x4d41;
    for (;;) {
      L t = ticks();
      CopyBits(&src, *(*gd)->gdPMap, &src.bounds, &dst, srcCopy, 0);
      while (ticks() - t < 2) {
      }
      B map[16];
      keys(map);
      game.left = !!(map[15] & 8);
      game.right = !!(map[15] & 16);
      game.up = !!(map[15] & 64);
      game.down = !!(map[15] & 32);
      int action = !!(map[6] & 2);
      game.press = action && !game.fire;
      game.fire = action;
      if (game.mode != 1) {
        if (game.press) {
          do {
            keys(map);
          } while (map[6] & 2);
          break;
        }
        continue;
      }
      if (!game.tick && !action && !(map[15] & 120))
        continue;
      if (game.tick < 32000)
        game.tick++;
      play();
    }
    for (int i = 0; i < 16000; i++)
      ((L *)pixels)[i] = ((L *)background)[i];
  }
}
