#ifndef FAST_DRAW
#define FAST_DRAW
#endif
// World coordinates in eighths of a metre, one turn = 256. The path is
// used for guidance, checkpoint ordering and computer drivers.
typedef struct {
  int x, z, heading, lean, v, progress, phase, air, chain, gate, notice, boost,
      finished, place, launch, splash, wake, trim;
  long time, opponents[5];
  int draft, slingshot, pass;
} Race;
static int limit(int v, int a, int b) { return v < a ? a : v > b ? b : v; }
static int mag(int v) { return v < 0 ? -v : v; }
static int sine(int a) { return sn[a & 255]; }
static inline int along(int x, int z, int h) {
  return ((long)x * sine(h + 64) + (long)z * sine(h)) >> 7;
}
static void reset(Race *r) {
  r->x = pathXY[0][0];
  r->z = pathXY[0][1];
  r->heading = pathXY[0][2];
  r->lean = r->v = r->progress = r->phase = r->air = r->chain = r->gate =
      r->notice = r->boost = r->finished = 0;
  r->launch = r->splash = r->wake = r->trim = 0;
  r->time = 0;
  r->draft = r->slingshot = r->pass = 0;
  for (int n = 0; n < 5; n++)
    r->opponents[n] = 80 + n * 64;
  r->place = 6;
}
static long rival(Race *r, int n) { return r->opponents[n]; }
// The same lateral weave drives the rival hull and the two wake arms.
static int lane(long tick, int n) {
  return (n - 2) * 38 + sine((tick >> 1) + (n + 40) * 83) / 3;
}
static int swellHeight(int phase) {
  return (sine(phase * 2) + sine(phase * 3 + 45) / 2) >> 5;
}
// Raise the chase camera through the jump, keeping the horizon fixed.
// All projections share this height, including cliff feet and rival wakes.
static inline int eye(const Race *r) {
  return r->launch ? 7300 + 7 * r->air * (32 - r->air) : 7300;
}
static FAST_DRAW void run(Race *r, int steer, int gas, int carve, int turbo) {
  if (r->finished) {
    if (!gas)
      r->finished = 2;
    else if (r->finished == 2)
      reset(r);
    return;
  }
  if (!r->time && !gas)
    return;
  r->time++;
  int i = r->progress & 255, dx = r->x - pathXY[i][0], dz = r->z - pathXY[i][1],
      dir = pathXY[i][2];
  int side = along(dx, dz, dir + 64), forward = along(dx, dz, dir);
  if (forward >= 41)
    r->progress++;
  if (r->progress >= 768) {
    r->finished = 1;
    return;
  }
  int turn = (signed char)(dir - r->heading);
  r->lean = limit(r->lean + steer * 2, -12, 12);
  if (!steer)
    r->lean -= limit(r->lean, -2, 2);
  int wanted = turn - limit(side / 32, -39, 39) + r->lean * (carve ? 5 : 3);
  if (r->launch)
    wanted = turn + r->lean;
  if (r->splash)
    r->splash--;
  if (r->wake)
    r->wake--;
  long distance = (long)(r->progress - (forward >= 41)) * 64 + forward * 4 / 5;
  // Distinct surge windows and corner entry speeds let rivals trade places.
  int inTow = 0;
  if (r->pass)
    r->pass--;
  if (r->slingshot)
    r->slingshot--;
  for (int n = 0; n < 5; n++) {
    int leg = (r->opponents[n] >> 6) & 255;
    int corner =
        mag((signed char)(pathXY[(leg + 3) & 255][2] - pathXY[leg][2]));
    int surge = ((r->time + 73 * n) & 255) < 42 + n * 4;
    int pace =
        6 + (n >= 2) + (n == 4) + surge * 2 - (corner > 8) - (corner > 14);
    r->opponents[n] += pace;
    long gap = r->opponents[n] - distance;
    if (gap > 44 && gap < 270 && gas && !r->air &&
        mag(side - lane(r->time, n)) < 25)
      inTow = 1;
  }
  if (inTow && !r->slingshot)
    r->draft = limit(r->draft + 1, 0, 16);
  else if (r->draft >= 12 && gas && steer) {
    r->boost = limit(r->boost + 38, 0, 96);
    r->draft = 0;
    r->slingshot = 38;
  } else if (r->draft)
    r->draft--;
  if (!r->air && !r->wake && r->v > 20) {
    for (int n = 0; n < 5; n++) {
      long gap = rival(r, n) - distance;
      if (gap > 18 && gap < 175 &&
          mag(mag(side - lane(r->time, n)) - (12 + gap / 3)) < 10) {
        r->wake = 18;
        r->air = 5;
        break;
      }
    }
  }
  r->heading =
      (r->heading + limit((wanted + (wanted < 0 ? -4 : 4)) / 6, -4, 4)) & 255;
  if (r->boost)
    r->boost--;
  if (turbo && r->chain == 5 && !r->boost) {
    r->chain = 3;
    r->boost = 90;
  }
  int top = (r->boost ? 61 : 33 + 3 * r->chain + (r->wake ? 5 : 0)) -
            (carve && !r->launch ? 10 : 0);
#if defined(PACKED_VIDEO) || defined(COMPACT_HUD)
  if (mag(side) > 150) {
#else
  if (mag(side) > 290) {
#endif
    top = 20;
    r->heading = (dir - (side > 0 ? 38 : -38)) & 255;
  }
  // Off throttle the bow sheds more speed climbing a swell. In flight
  // retain forward momentum until contact. Down without gas is a brake.
  int slope = swellHeight(r->phase + 5) - swellHeight(r->phase);
  if (gas)
    r->v += limit(top - r->v, -2, 1);
  else if (!r->air && (carve || slope > 0 || (r->time & 1)))
    r->v -= limit(r->v, 0, carve ? 4 : 1);
  r->x += (r->v * sine(r->heading + 64) + 256) >> 9;
  r->z += (r->v * sine(r->heading) + 256) >> 9;
  r->phase = (r->phase + 2 + (r->v >> 3)) & 255;
  if (r->air) {
    if (r->launch && r->air <= 9 && carve)
      r->trim = 1;
    if (!--r->air && r->launch) {
      r->launch = 0;
      r->splash = 14;
      if (r->trim || mag(r->lean) < 5) {
        r->boost = limit(r->boost + 32, 0, 96);
        r->trim = 1;
      } else
        r->v -= r->v / 3;
    }
  } else if (swellHeight(r->phase) >= 4 &&
             swellHeight(r->phase - 2 - (r->v >> 3)) < 4 && r->v > 37)
    r->air = 3;
  for (int n = 0; n < 11; n++) {
    if (mag(r->x - boards[n][0]) < 74 && mag(r->z - boards[n][1]) < 74 &&
        r->v > 18 && !r->launch && !r->splash) {
      r->air = 32;
      r->launch = 1;
      r->trim = 0;
    }
  }
  if (r->notice > 0)
    r->notice--;
  else if (r->notice < 0)
    r->notice++;
  const short *b = flags[r->gate];
  int f = pathXY[b[2]][2];
  int passed = (r->progress - b[2]) & 255;
  if (passed < 6 && (passed >= 3 || along(r->x - b[0], r->z - b[1], f) >= 0)) {
    int dist = along(b[0] - r->x, b[1] - r->z, f + 64) * b[3];
    if (dist >= 24 && dist < 290) {
      if (r->chain < 5)
        r->chain++;
      r->notice = 25;
    } else {
      r->chain = 0;
      r->notice = -25;
      r->v >>= 1;
    }
    r->gate = (r->gate + 1) % 29;
  }
  int prior = r->place;
  r->place = 1;
  for (int n = 0; n < 5; n++)
    if (rival(r, n) > distance)
      r->place++;
  if (r->place < prior)
    r->pass = 18;
}
#ifdef PACKED_VIDEO
__attribute__((always_inline))
#endif
static inline void px(int x, int y, int c) {
  if ((unsigned)x < 240 && (unsigned)y < 160)
    dot(x + OX, y + OY, c);
}
#ifdef COMPACT_HUD
// Opaque 8-pixel cells keep the white type legible against sun and spray.
static void caption(int x, int y, const char *s, int k, int c) {
  if (k > 2) {
    x += 26;
    k = 2;
  }
  if (k == 2)
    x = (x + 4) & ~7;
  while (*s) {
    int ch = *s++;
    const unsigned char *g = glyph + (ch - 32) * 5;
    if (ch != 32)
      for (int j = 0; j < 5; j++) {
        int line = g[j];
        if (k == 1) {
          for (int i = 0; i < 4; i++)
            dot(OX + x + i, OY + y + j, (line & (4 >> i)) ? c : 0);
          continue;
        }
        int left = OX + x, top = OY + y + 2 * j;
#if defined(PLANAR) || MONO
        static const unsigned char bits[] = {0, 12, 48, 60, 192, 204, 240, 252};
        B ink = bits[line];
#ifdef PLANAR
        B *dst = page + (L)top * 160 + (left >> 3);
        for (int plane = 0; plane < 4; plane++, dst += 40)
          dst[0] = dst[160] = (c & (1 << plane)) ? ink : 0;
#else
        B *dst = back + (L)top * 160 + (left >> 2);
        U mask = ((ink & 192) ? 0xf000 : 0) | ((ink & 48) ? 0xf00 : 0) |
                 ((ink & 12) ? 0xf0 : 0);
        *(U *)dst = *(U *)(dst + 80) = *(U *)(dst + 160) = *(U *)(dst + 240) =
            ~mask;
#endif
#else
        B *dst = back + (L)top * 320 + left;
        for (int i = 0; i < 4; i++) {
          B b = (line & (4 >> i)) ? c : 0;
          dst[0] = dst[1] = dst[320] = dst[321] = b;
          dst += 2;
        }
#endif
      }
    x += 4 * k;
  }
}
#else
static FAST_DRAW void label(int x, int y, const char *s, int k, int c) {
  while (*s) {
    const unsigned char *g = glyph + (*s++ - 32) * 5;
    for (int j = 0; j < 5 * k; j++)
      for (int i = 0; i < 3 * k; i++)
        if (g[k == 4   ? j >> 2
              : k == 2 ? j >> 1
                       : j] &
            (4 >> (k == 4   ? i >> 2
                   : k == 2 ? i >> 1
                            : i)))
          px(x + i, y + j, c);
    x += 4 * k;
  }
}
static void caption(int x, int y, const char *s, int k, int c) {
  label(x + 1, y + 1, s, k, 0);
  label(x, y, s, k, c);
}
#endif
// Silhouette of the nearest land along each horizontal camera ray.
static inline int hidden(int x, int base) {
#ifdef COMPACT_HUD
  return coastDepth[limit((x + OX) >> 3, 0, 39)] > base;
#else
  return shoreline[limit(x >> 1, 0, 119)] > base;
#endif
}
static FAST_DRAW void actor(const unsigned char *img, int w, int h, int x,
                            int y, int size, int lean, int paint, int flip, int base) {
  if (size < 2 || x < -size || x > 239 + size || y < 0)
    return;
  int width = (size * (img == jump ? 40 : w) + h / 2) / h;
#ifdef PLANAR
  extern const B strips[];
  extern void stretch(const B *, B *, int, int, int, int, int, int);
  int slot = img == jump ? 12 : img == mark ? flip * 6 :
    33 + 6 * (paint == 12 ? 0 : paint == 5 ? 1 : paint == 13 ? 2 : paint == 6 ? 3 : 4);
  int blocks = (width + 4) >> 3;
  if (!blocks) blocks = 1;
  int left = (x + OX - 4 * blocks + 4) >> 3;
  int skip = left < 0 ? -left : 0;
  int visible = limit(40 - left, 0, blocks) - skip;
  int top = y - size, step = (h << 8) / size;
  int first = top < 0 ? -top : 0;
  int lines = limit(y, 0, 160) - top - first;
  // Split at the occluder rather than dropping a whole rider at once.
  for (int j = 0; j < visible && lines > 0;) {
    int start = j;
    while (j < visible && coastDepth[left + skip + j] <= base) j++;
    int run = j - start;
    if (run)
      stretch(strips + rowOffsets[slot + blocks - 1] + 5 * (skip + start),
              page + (top + first + OY) * 160 + left + skip + start,
              run - 1, lines - 1, 160 - run, 5 * blocks, first * step, step);
    j++;
  }
  return;
#endif
  int stepU = ((long)w << 10) / width;
  int stepV = ((long)h << 10) / size;
  int delta = lean ? lean * 256 / size : 0;
  long origin = (long)(x - width / 2 + lean) * 256;
  int v = 0;
  for (int j = 0; j < size; j++, v += stepV, origin -= delta) {
    int yy = y + j - size, xx = origin >> 8;
    if ((unsigned)yy >= 160)
      continue;
    const unsigned char *row = img + (v >> 10) * w;
    int stop = width < 240 - xx ? width : 240 - xx;
    int i = xx < 0 ? -xx : 0;
    long u = (long)i * stepU;
    if (flip)
      u = ((long)w << 10) - 1 - u;
    int du = flip ? -stepU : stepU;
    for (; i < stop; i++, u += du) {
      int c = row[u >> 10];
      if (c == 255 || (base < 256 && hidden(xx + i, base)))
        continue;
      if (c == 14)
        c = paint;
      else if (c == 15 && paint != 14)
        c = paint == 13 ? 14 : 1;
#ifdef PACKED_VIDEO
      if (!((xx + i) & 1) && i + 1 < stop) {
        int other = row[(u + du) >> 10];
        if (other != 255) {
          if (other == 14)
            other = paint;
          else if (other == 15 && paint != 14)
            other = paint == 13 ? 14 : 1;
          screen[yy * 120 + ((xx + i) >> 1)] = c | (other << 8);
          i++;
          u += du;
          continue;
        }
      }
#endif
      dot(xx + i + OX, yy + OY, c);
    }
  }
}
static FAST_DRAW void paintRace(Race *r, int t) {
  int crest = swellHeight(r->phase), bow = swellHeight(r->phase + 6);
  int elevation = eye(r);
  int h = r->heading, water = 119 + ((elevation - 7300) >> 7) - crest - ((bow - crest) * r->v >> 6),
      lift = r->launch ? r->air * (32 - r->air) / 6 + r->air / 3 : r->air;
  // Project anchored objects in camera space. Draw far objects first.
  struct Obj {
    short d, x, k, c;
  } list[24];
  int count = 0;
  for (int n = 0; n < 45; n++) {
    int x, z, k, c;
    if (n < 29) {
      x = flags[n][0];
      z = flags[n][1];
      k = 1;
      c = flags[n][3] > 0 ? 14 : 13;
    } else if (n < 40) {
      x = boards[n - 29][0];
      z = boards[n - 29][1];
      k = 2;
      c = 14;
    } else {
      long p = rival(r, n - 40);
      int a = (p >> 6) & 255, b = (a + 1) & 255, u = p & 63,
          off = lane(r->time, n - 40);
      x = pathXY[a][0] + ((pathXY[b][0] - pathXY[a][0]) * u >> 6) -
          ((sine(pathXY[a][2]) * off) >> 7);
      z = pathXY[a][1] + ((pathXY[b][1] - pathXY[a][1]) * u >> 6) +
          ((sine(pathXY[a][2] + 64) * off) >> 7);
      k = 3;
      c = (int[]){12, 5, 13, 6, 11}[n - 40];
    }
    x -= r->x;
    z -= r->z;
    if (mag(x) > 2300 || mag(z) > 2300)
      continue;
    int d = along(x, z, h) + 99, lat = along(x, z, h + 64);
    if (d < 64 || d > 2090 || mag(lat) > d || count >= 24)
      continue;
    int j = count++;
    while (j && list[j - 1].d < d) {
      list[j] = list[j - 1];
      j--;
    }
    list[j].x = 120 + (long)lat * 140 / d;
    list[j].d = d;
    list[j].k = k;
    list[j].c = c;
  }
  for (int n = 0; n < count; n++) {
    int x = list[n].x, d = list[n].d, c = list[n].c,
        base = 47 + elevation / d, y = base - 2 - swellHeight(r->phase + d - 99) * 98 / d;
    if (list[n].k == 1)
      actor(mark, 14, 23, x, y, limit(5700 / d, 6, 69), 0, c, c == 13, base);
    else if (list[n].k == 2) {
      int rise = limit(3800 / d, 5, 38);
      actor(jump, 24, 9, x, y + rise / 5, rise, 0, 14, 0, base);
      if (!r->air && d < 213 && d >= 99 && mag(x - 120) < rise && !hidden(x, base))
        lift = limit((213 - d) / 4, 0, 10);
    }
    else {
      int size = limit(3700 / d, 4, 43);
      // Widen the spray behind the other craft in perspective.
      for (int j = 0; j < 20; j += WAKE_STEP) {
        int dist = d - j * 10;
        if (dist < 76)
          break;
        int span = (10 + j * 4) * 140 / dist, sy = 45 + elevation / dist;
        for (int sign = -1; sign <= 1; sign += 2) {
          int wx = 120 + (long)(x - 120) * d / dist + sign * span;
          if (hidden(wx, sy + 2)) continue;
#ifndef COMPACT_HUD
          px(wx + sign, sy, 5);
          if ((t + j) & 1)
            px(wx + 2 * sign, sy, 8);
#endif
          px(wx, sy, 7);
          if ((j + t + c) & 2)
            px(wx + sign, sy + 1, 9);
        }
      }
      for (int i = 0; i < size; i++)
        if (!hidden(x + i - size / 2, base))
          px(x + i - size / 2, y + (i * t % 3), i & 1 ? 9 : 7);
      actor(jet, 23, 29, x, y, size, sine(t * 3 + c * 41) * size >> 10, c, 0, base);
    }
  }
  int cx = 120 + r->lean / 2;
#ifndef COMPACT_HUD
  // Distort the reflection across the troughs under the hull.
  for (int j = 0; j < 15; j += 2) {
    int span = 13 - j / 2, dx = sine(t * 11 + j * 16) >> 5;
    for (int i = -span; i <= span; i++) {
      int c = (j > 4 && mag(i + dx) < 5 && !lift) ? (j < 10 ? 15 : 14)
              : j < 5                             ? 2
                                                  : 4;
      px(cx + i + dx, water + j, c);
    }
  }
  if (r->v && lift < 9)
    for (int j = 0; j < 38; j++) {
      int drift = -(r->lean * j >> 5),
          span = 8 + (j >> 1) + ((sine(j * 19 - t * 13) * j) >> 10);
      for (int sign = -1; sign <= 1; sign += 2) {
        int x = cx + drift + sign * span;
        px(x, water + j, 4);
        px(x + sign, water + j, 7);
        if (((j * 7 + t) & 7) > 1)
          px(x + 2 * sign, water + j, 9);
      }
    }
#else
#ifdef PLANAR
  span(cx - 12, water, 25, 2);
#else
  for (int i = -12; i <= 12; i++)
    px(cx + i, water, 2);
#endif
#endif
  if (r->v && lift < 9) {
    // The wake bends away from the turn. A boost lengthens its bright core.
    for (int j = 2; j < 37; j += WAKE_STEP) {
      int center = cx - (r->lean * j >> 4);
      int width = 5 + (j >> 1) + (sine(t * 17 + j * 11) >> 6);
      for (int sign = -1; sign <= 1; sign += 2) {
        int edge = center + sign * width;
        px(edge, water + j, r->boost ? 9 : 7);
        px(edge + sign, water + j + 1, 5);
      }
      if (r->boost)
        px(center + (sine(j * 29 + t * 13) >> 5), water + j, 9);
    }
  }
  if (r->splash) {
    // The impact spreads along the surface and trails behind the moving hull.
    int age = 14 - r->splash;
    for (int a = 0; a < 256; a += WAKE_STEP * 3) {
      int radius = 13 + age * 3 + (sine(a * 5 + t * 8) >> 5);
      int x = cx + ((radius * sine(a + 64)) >> 7);
      int y = water + age * 2 + ((radius * sine(a)) >> 9);
      if (hidden(x, y)) continue;
      px(x, y, 9);
      px(x + 1, y, 7);
      if (age < 9) px(x, y - 1, 8);
    }
  }
  if (r->v && lift < 12)
    for (int n = 0; n < (r->splash ? SPRAY_COUNT * 2 : SPRAY_COUNT); n++) {
      const signed char *point = sprayPath[(n + t * 17) & 255];
      int side = point[0] > 0 ? 1 : -1;
      int x = cx + point[0] - ((r->lean * point[2]) >> 5);
      int y = water + point[1];
      if (r->splash) {
        int a = 14 - r->splash;
        y -= a * (15 - a) * (n % 11) >> 4;
        x += side * a * 2;
      }
#ifndef COMPACT_HUD
      px(x + side, y + 1, 3);
      if (r->splash)
        px(x, y - 1, 8);
#endif
      px(x, y, 9);
      px(x + side, y, 7);
      px(x + 2 * side, y + 1, 6);
    }
#ifdef PLANAR
  drawHero(hero + ((r->lean + 12) >> 1) * 2220L,
           page + (OY + water - lift - 37) * 160L + 14);
#else
  actor(jet, 23, 29, cx, water - lift, 37, r->lean, 14, 0, 256);
#endif
  // A miniature of the Cartwheel spline. The gold pip is the rider.
#ifdef PLANAR
  outline();
#else
  for (int n = 0; n < 256; n += MAP_STEP) {
    int mx = 197 + ((pathXY[n][0] + 2320) >> 8),
        my = 130 + ((pathXY[n][1] + 3560) >> 8);
#ifndef COMPACT_HUD
    px(mx, my + 1, 0);
#endif
    px(mx, my, 8);
  }
#endif
  for (int n = 0; n <= 5; n++) {
    int id = n == 5 ? r->progress & 255 : (rival(r, n) >> 6) & 255;
    int mx = 197 + ((pathXY[id][0] + 2320) >> 8),
        my = 130 + ((pathXY[id][1] + 3560) >> 8);
    for (int j = 0; j < 3; j++)
#ifdef PLANAR
      span(mx - 1, my + j - 1, 3, n == 5 ? 13 : 14);
#else
      for (int i = 0; i < 3; i++)
        px(mx + i - 1, my + j - 1, n == 5 ? 13 : 14);
#endif
  }
  char hud[] = "LAP 1/3     6/6     000";
  hud[4] += limit(r->progress >> 8, 0, 2);
  hud[12] = 48 + r->place;
  int speed = r->v * 3;
  hud[20] += speed / 100;
  hud[21] += speed / 10 % 10;
  hud[22] += speed % 10;
  caption(5, 4, hud, 2, 9);
#ifdef PLANAR
  caption(196, 4, "KM/H", 2, 9);
  for (int j = 0; j < 5; j++)
    for (int y = 0; y < POWER_HEIGHT; y++)
      span(6 + j * 10 - y / 2, 18 + y, 8, j < r->chain ? 13 : 1);
#else
  caption(190, 9, "KM/H", 1, 9);
  for (int j = 0; j < 5; j++)
    for (int y = 0; y < POWER_HEIGHT; y++)
      for (int x = 0; x < 8; x++)
        px(6 + j * 10 + x - y / 2, 18 + y, j < r->chain ? 13 : 1);
#endif
  if (!r->time || r->finished) {
    caption(51, 54,
            !r->time        ? "REEF RUSH"
            : r->place == 1 ? "VICTORY!"
                            : "FINISHED",
            4, 13);
    caption(72, 76, r->finished ? "GAS TO RETRY" : "GAS TO START", 2, 9);
  } else {
    const short *g = flags[r->gate];
    int dx = g[0] - r->x, dz = g[1] - r->z,
        lat = along(dx, dz, h + 64) - g[3] * 95;
    int x =
        limit(120 + lat * 100L / limit(along(dx, dz, h), 120, 3000), 13, 227);
#ifdef PLANAR
    for (int j = 0; j < 7; j++) {
      span(x - 7 + j, 25 + j, 15 - 2 * j, 0);
      span(x - 7 + j, 24 + j, 15 - 2 * j, g[3] == 1 ? 14 : 13);
    }
#else
    for (int j = 0; j < 7; j++)
      for (int i = -7 + j; i <= 7 - j; i++) {
        px(x + i, 25 + j, 0);
        px(x + i, 24 + j, g[3] == 1 ? 14 : 13);
      }
#endif
    if (r->notice)
      caption(6, 143,
              r->notice < 0   ? "MISS"
              : r->chain == 5 ? "BOOST READY"
                              : "CLEAN",
              2, r->notice < 0 ? 14 : 13);
    if (r->launch)
      caption(80, 133, r->trim ? "BRACED" : "BIG AIR!", 2, 13);
    else if (r->splash)
      caption(93, 133, r->trim ? "SMOOTH" : "ROUGH", 2, r->trim ? 13 : 14);
    else if (r->slingshot)
      caption(90, 137, "SLING!", 2, 13);
    else if (r->draft)
      caption(90, 137, r->draft >= 12 ? "BREAK OUT" : "DRAFT", 2, 9);
    else if (r->boost)
      caption(94, 137, "TURBO", 2, 13);
    else if (r->pass)
      caption(94, 137, "PASS!", 2, 9);
    else if (r->wake)
      caption(94, 145, "WAKE", 2, 9);
  }
}
