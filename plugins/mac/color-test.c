#include "romdev_mac.h"
#define CHECK(x)                                                               \
  do {                                                                         \
    if (!(x)) {                                                                \
      *status = __LINE__;                                                      \
      return;                                                                  \
    }                                                                          \
  } while (0)
void main(void) {
  volatile short *status = (volatile short *)0x20000L;
  long version;
  CHECK(!Gestalt(0x71642020L, &version) && version >= 0x200);
  GDHandle gd = GetMainDevice();
  CHECK(gd && (*gd)->gdRect.right == 640 && (*gd)->gdRect.bottom == 480);
  PixMapHandle pm = (*gd)->gdPMap;
  CHECK((**pm).pixelSize == 1 && !HasDepth(gd, 24, 1, 1));
  CHECK(SetDepth(gd, 24, 1, 1) == -50);
  CHECK(HasDepth(gd, 32, 1, 1) && !SetDepth(gd, 32, 1, 1));
  CHECK(LockPixels(pm));
  PixMap *p = *pm;
  CHECK(p->pixelSize == 32 && (p->rowBytes & 16383) == 2560);
  CHECK(GetPixBaseAddr(pm) == p->baseAddr);
  ((volatile long *)p->baseAddr)[307199L] = 0xff8844L;
  UnlockPixels(pm);
  RGBColor c, red = {65535, 0, 0};
  GetCPixel(639, 479, &c);
  CHECK(c.red == 65535 && c.green == 0x8888 && c.blue == 0x4444);
  Rect r, s, u;
  SetRect(&r, -5, -5, 645, 485);
  InsetRect(&r, 5, 5);
  CHECK(SectRect(&r, &(*gd)->gdRect, &u) && u.right == 640);
  Point pt = {479, 639};
  CHECK(PtInRect(pt, &r));
  RGBColor mixed = {0x2020, 0x8f8f, 0xd2d2};
  SetCPixel(6, 5, &mixed);
  GetCPixel(6, 5, &c);
  CHECK(c.red == mixed.red && c.green == mixed.green && c.blue == mixed.blue);
  RGBForeColor(&red);
  PaintRect(&r);
  MoveTo(1, 2);
  LineTo(33, 6);
  CHECK(((volatile long *)p->baseAddr)[0] == 0xff0000L);
  PenState pen;
  PenSize(2, 3);
  GetPenState(&pen);
  CHECK(pen.pnLoc.h == 33 && pen.pnSize.h == 2 && pen.pnSize.v == 3);
  PenNormal();
  SetPenState(&pen);
  const unsigned char label[] = {3, 'M', 'A', 'C'};
  TextFont(0);
  TextSize(16);
  TextFace(1);
  CHECK(StringWidth(label) == 39);
  MoveTo(20, 40);
  DrawString(label);
  GetPen(&pt);
  CHECK(pt.h == 59 && pt.v == 40);
  SetRect(&s, 0, 0, 80, 50);
  ScrollRect(&s, 2, 0, 0);
  GetCPixel(0, 0, &c);
  CHECK(c.green == 65535);
  GetCPixel(2, 0, &c);
  CHECK(c.green == 0);
  *status = 320;
  while (ticks() < 40) {
  }
  CHECK(!SetDepth(gd, 16, 1, 1) && p->pixelSize == 16);
  ((volatile UInt16 *)p->baseAddr)[307199L] = 0x03e0;
  GetCPixel(639, 479, &c);
  CHECK(c.green == 65535 && !c.red && !c.blue);
  *status = 160;
  while (ticks() < 80) {
  }
  CHECK(!SetDepth(gd, 8, 1, 1) && p->pixelSize == 8);
  ColorSpec entry = {3, {0, 0, 65535}};
  SetEntries(-1, 0, &entry);
  CHECK(Color2Index(&entry.rgb) == 3);
  PixMap src;
  src.baseAddr = (unsigned char *)ROMDEV_DATA;
  src.pixelSize = 8;
  src.rowBytes = 0x8002;
  SetRect(&src.bounds, 0, 0, 2, 1);
  CopyBits(&src, p, &src.bounds, &r, 0, 0);
  CHECK(p->baseAddr[0] == 3 && p->baseAddr[307199L] == 5 &&
        ROMDEV_DATA[128] == 0xfe);
  *status = 80;
  while (ticks() < 120) {
  }
  CHECK(!SetDepth(gd, 1, 0, 0) && p->pixelSize == 1);
  *status = 10;
}
