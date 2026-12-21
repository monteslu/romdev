// Sweep both side walls from near to far. The same camera used by the
// buoy projection determines where the beach meets the water.
extern void bankStrip(u16 *, const u16 *, int, int) __attribute__((long_call));
static FAST_DRAW void banks(Race *r) {
  const unsigned *inv = (const unsigned *)0x08b00000;
  for (int x = 0; x < 120; x++)
    shoreline[x] = 0;
  int elevation = eye(r);
  for (int side = 0; side < 2; side++) {
    int x1 = 0, y1 = 0, h1 = 0, valid = 0;
    for (int n = -2; n <= 22; n++) {
      int id = side * 256 + ((r->progress + n) & 255);
      const short *point = coast[id];
      int dx = point[0] - r->x, dz = point[1] - r->z;
      int d = along(dx, dz, r->heading) + 99;
      if (d < 48 || d >= 4096) {
        valid = 0;
        continue;
      }
      int lat = along(dx, dz, r->heading + 64);
      int recip = inv[d] >> 6;
      int x = 60 + (((lat * 70) >> 4) * recip >> 14), y = (elevation * recip) >> 10,
          h = (point[2] * 140 * recip) >> 10;
      if (valid && x != x1) {
        int start = x < x1 ? x : x1, stop = x > x1 ? x : x1;
        if (start < 0)
          start = 0;
        if (stop > 120)
          stop = 120;
        if (stop > start) {
          int du = (int)(inv[mag(x1 - x)] >> 8) * (x1 > x ? 1 : -1);
          int dy = ((y1 - y) * (du >> 2)) >> 14,
              dh = ((h1 - h) * (du >> 2)) >> 14;
          const u16 *base =
              (const u16 *)0x08a00000 + (side * 256 + ((id - 1) & 255)) * 1024;
          for (int j = start; j < stop; j++) {

            int bottom = 45 + ((y + (j - x) * dy) >> 8);
            int size = (h + (j - x) * dh) >> 8;
            if (size < 1 || bottom >= 160 || bottom <= shoreline[j])
              continue;
            shoreline[j] = bottom;
            int u = limit(15 - (((j - x) * du + du / 2) >> 12), 0, 15);
            const u16 *col = base + u * 64;
            int step = inv[size] >> 8;
            u16 *out = screen + bottom * 120 + j;
            int glint = (r->phase + j * 7 + u * 3) & 31;
            if (bottom < 155) {
              out[120] = glint < 8 ? 0x0909 : 0x0707;
              out[240] = glint < 5 ? 0x0808 : 0x0606;
              if (glint > 11)
                out[360] = 0x0505;
            }
            if (size > bottom + 1)
              size = bottom + 1;
            bankStrip(out, col, size, step);
          }
        }
      }
      x1 = x;
      y1 = y;
      h1 = h;
      valid = 1;
    }
  }
}
