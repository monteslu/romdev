static void inlet(Race *r, const B *texture) {
  for (int i = 0; i < 40; i++)
    coastDepth[i] = 0;
#ifdef PLANAR
  // Resolve the nearest bank before spending cycles drawing its column.
  B strips[40], heights[40];
  U steps[40];
#endif
  int elevation = eye(r);
  for (int side = 0; side < 2; side++) {
    int prev = 0, py = 0, ph = 0, valid = 0;
    for (int n = -1; n <= 19; n++) {
      int id = side * 256 + ((r->progress + n) & 255);
      const short *p = shorePoints[id];
      int dx = p[0] - r->x, dz = p[1] - r->z;
      int d = along(dx, dz, r->heading) + 99;
      if (d < 60) {
        valid = 0;
        continue;
      }
      int x = 20 + (long)along(dx, dz, r->heading + 64) * 18 / d;
      int y = elevation / d, h = (long)p[2] * 140 / d;
      // A vertex behind the near plane can project its next visible
      // neighbour inside the viewport. Continue that bank to the edge.
      if (!valid && d < 190 && x > 0 && x < 40 &&
          (side ? x >= 20 : x < 20)) {
        prev = side ? 40 : 0;
        py = y + 18;
        ph = h + (h >> 2);
        valid = 1;
      }
      if (valid && x != prev) {
        int start = x < prev ? x : prev, end = x > prev ? x : prev;
        if (start < 0)
          start = 0;
        if (end > 40)
          end = 40;
        for (int j = start; j < end; j++) {
          int bottom = 45 + y + (j - x) * (py - y) / (prev - x);
          // The cliff can fill the near corner even when its foot projects
          // below the visible page. Mac has 240 rows and each Amiga page
          // spans 64 KiB. Leave one extra row for the swash below the bank.
          if (bottom > 238 - OY || bottom <= coastDepth[j])
            continue;
          int height = h + (j - x) * (ph - h) / (prev - x);
          if (height < 1)
            continue;
          coastDepth[j] = bottom;
          int step = 16384 / height;
          if (height > bottom + OY + 1)
            height = bottom + OY + 1;
          // Interpolate across each section of coast, keeping the rock layers
          // together when a section grows to fill the view.
          int strip = id * 13 - (j - x) * 13 / (prev - x);
          int bank = p[2] < 54 ? 0 : p[2] < 96 ? 16 : p[2] < 145 ? 32 : 48;
          int key = bank + (strip & 15);
#if defined(PLANAR)
          strips[j] = key;
          heights[j] = height;
          steps[j] = step;
#else
#if MONO
          B *out = back + 160L * (bottom + OY) + 2 * j;
          const B *a = texture + key * 256;
          *(U *)(out + 160) = *(U *)(out + 240) = 0;
#else
          B *out = back + 320L * (bottom + OY) + 8 * j;
          const B *a = texture + key * 512L;
          *(L *)(out + 320) = *(L *)(out + 324) = 0x09090909;
#endif
          for (int k = 0, t = 0; k < height; k++, t += step) {
#if MONO
            const U *src = (const U *)(a + ((t >> 6) & 252));
            *(U *)out = src[0];
            *(U *)(out + 80) = src[1];
            out -= 160;
#else
            const L *src = (const L *)(a + ((t >> 5) & 504));
            *(L *)out = src[0];
            *(L *)(out + 4) = src[1];
            out -= 320;
#endif
          }
#endif
        }
      }
      valid = 1;
      prev = x;
      py = y;
      ph = h;
    }
  }
#ifdef PLANAR
  extern void cliff(const B *, B *, int, int);
  for (int j = 0; j < 40; j++) {
    if (!coastDepth[j]) continue;
    B *out = page + 160L * (coastDepth[j] + OY) + j;
    out[160] = out[200] = out[240] = out[280] = 255;
    cliff(texture + strips[j] * 256, out, heights[j] - 1, steps[j]);
  }
#endif
}
