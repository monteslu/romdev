// Aurora. Move the light with the D-pad. Hold B for a warm palette.
#include "romdev_mac.h"
static void ink(UInt16 r, UInt16 g, UInt16 b) {
  RGBColor color = {r * 257, g * 257, b * 257};
  RGBForeColor(&color);
}
void main(void) {
  GDHandle gd = GetMainDevice();
  if (!gd || !HasDepth(gd, 32, 1, 1) || SetDepth(gd, 32, 1, 1))
    return;
  Rect rect;
  unsigned char map[16];
  static const unsigned char title[] = {6, 'A', 'U', 'R', 'O', 'R', 'A'};
  int x = 320, y = 212;
  TextSize(28);
  for (;;) {
    unsigned long t = ticks();
    keys(map);
    if ((map[15] & 8) && x > 72)
      x -= 4;
    if ((map[15] & 16) && x < 568)
      x += 4;
    if ((map[15] & 64) && y > 84)
      y -= 4;
    if ((map[15] & 32) && y < 356)
      y += 4;
    int warm = map[6] & 2;
    for (int i = 0; i < 60; i++) {
      ink(16 + i, 12 + i, 50 + i * 2);
      SetRect(&rect, 0, i * 8, 640, i * 8 + 8);
      PaintRect(&rect);
    }
    for (int i = 60; i > 0; i--) {
      int d = i + i / 2;
      ink(warm ? 255 - i * 2 : 200 - i * 3, 255 - i * 3,
          warm ? 120 - i : 255 - i);
      SetRect(&rect, x - d, y - i, x + d, y + i);
      PaintRect(&rect);
    }
    ink(255, 250, 224);
    MoveTo(320 - StringWidth(title) / 2, 444);
    DrawString(title);
    *(volatile short *)0x20000L = x;
    while (ticks() - t < 4) {
    }
  }
}
