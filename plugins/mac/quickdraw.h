/* Single-device Color QuickDraw subset for the firmware-free preview.
 * Guest pointers are 68k addresses. Use the emulated bus for caller data.
 * The display and its handles exist for the lifetime of the application. */
extern unsigned char *VidMem;
enum {
  rdGDH = 0x3000,
  rdPMH = 0x3004,
  rdCTH = 0x3008,
  rdGD = 0x3020,
  rdPM = 0x3080,
  rdPort = 0x3100,
  rdCT = 0x3200,
  rdWidth = 640,
  rdHeight = 480
};
static unsigned rd_depth, rd_palette[256];
static unsigned rd_rgb(CPTR c) {
  return ((get_byte(c) & 255) << 16) | ((get_byte(c + 2) & 255) << 8) |
         (get_byte(c + 4) & 255);
}
static void rd_store_rgb(CPTR c, unsigned rgb) {
  for (int i = 0; i < 3; i++)
    put_word(c + i * 2, ((rgb >> (16 - 8 * i)) & 255) * 257);
}
static void rd_entry(unsigned i, unsigned rgb) {
  if (i >= 256)
    return;
  rd_palette[i] = rgb;
  put_word(rdCT + 8 + 8 * i, i);
  rd_store_rgb(rdCT + 10 + 8 * i, rgb);
}
unsigned rd_video_bytes(void) { return rdWidth * rdHeight * rd_depth / 8; }
static void rd_reset_port(void);
static void rd_mode(unsigned depth) {
  rd_depth = depth;
  rd_reset_port();
  memset(VidMem, 0, rd_video_bytes());
  put_long(rdGDH, rdGD);
  put_long(rdPMH, rdPM);
  put_long(rdCTH, rdCT);
  put_word(rdGD + 4, depth > 8 ? 2 : 0);
  put_word(rdGD + 20, 0x8801);
  put_long(rdGD + 22, rdPMH);
  put_long(rdGD + 34, 0);
  put_long(rdGD + 38, (rdHeight << 16) | rdWidth);
  put_long(rdPM, 0xf9900000);
  put_word(rdPM + 4, 0x8000 | rdWidth * depth / 8);
  put_long(rdPM + 6, 0);
  put_long(rdPM + 10, (rdHeight << 16) | rdWidth);
  put_long(rdPM + 22, 72 << 16);
  put_long(rdPM + 26, 72 << 16);
  put_word(rdPM + 30, depth > 8 ? 16 : 0);
  put_word(rdPM + 32, depth);
  put_word(rdPM + 34, depth > 8 ? 3 : 1);
  put_word(rdPM + 36, depth == 16 ? 5 : depth == 32 ? 8 : depth);
  put_long(rdPM + 42, rdCTH);
  put_long(rdPort + 2, rdPMH);
  put_word(rdPort + 6, 0xc000);
  put_long(rdPort + 16, 0);
  put_long(rdPort + 20, (rdHeight << 16) | rdWidth);
  put_word(rdCT + 6, depth == 1 ? 1 : 255);
  for (int i = 0; i < 256; i++)
    rd_entry(i, (255 - i) * 0x010101);
  if (depth == 1)
    rd_entry(1, 0);
}
void rd_qd_init(void) { rd_mode(1); }
static unsigned rd_unpack(unsigned v) {
  if (rd_depth <= 8)
    return rd_palette[v];
  if (rd_depth == 32)
    return v & 0xffffff;
  unsigned r = v >> 10 & 31, g = v >> 5 & 31, b = v & 31;
  return (r * 255 / 31 << 16) | (g * 255 / 31 << 8) | b * 255 / 31;
}
static unsigned rd_read(unsigned i) {
  const unsigned char *b = VidMem;
  switch (rd_depth) {
  case 1:
    return b[i / 8] >> (7 - (i & 7)) & 1;
  case 8:
    return b[i];
  case 16:
    return b[i * 2] * 256 + b[i * 2 + 1];
  default:
    return (b[i * 4 + 1] << 16) | (b[i * 4 + 2] << 8) | b[i * 4 + 3];
  }
}
void rd_display(unsigned short *dst) {
  for (unsigned i = 0; i < rdWidth * rdHeight; i++) {
    unsigned c = rd_unpack(rd_read(i));
    dst[i] = ((c >> 8) & 0xf800) | ((c >> 5) & 0x7e0) | ((c >> 3) & 31);
  }
}
typedef struct {
  int t, l, b, r;
} rd_rect;
static rd_rect rd_bounds = {0, 0, 480, 640}, rd_clip;
static unsigned rd_fg, rd_bg;
static int rd_x, rd_y;
static int rd_pw, rd_ph, rd_scale, rd_bold;
static unsigned char rd_pat[8];
static void rd_pen_normal(void) {
  rd_pw = rd_ph = 1;
  memset(rd_pat, 255, 8);
}
static int rd_pen_dim(int v) { return v < 0 ? 0 : v > 16 ? 16 : v; }
static void rd_pattern(CPTR p) {
  for (int i = 0; i < 8; i++)
    rd_pat[i] = get_byte(p + i);
}
static unsigned rd_ink(int x, int y, unsigned fg, unsigned bg) {
  return (rd_pat[y & 7] & (128 >> (x & 7))) ? fg : bg;
}
/* Fixed preview lettering. Pascal strings have an unsigned byte length. */
static const unsigned char rd_letters[][5] = {
    {126, 9, 9, 9, 126},   {127, 73, 73, 73, 54},  {62, 65, 65, 65, 34},
    {127, 65, 65, 34, 28}, {127, 73, 73, 73, 65},  {127, 9, 9, 9, 1},
    {62, 65, 73, 73, 122}, {127, 8, 8, 8, 127},    {0, 65, 127, 65, 0},
    {32, 64, 65, 63, 1},   {127, 8, 20, 34, 65},   {127, 64, 64, 64, 64},
    {127, 2, 12, 2, 127},  {127, 2, 4, 8, 127},    {62, 65, 65, 65, 62},
    {127, 9, 9, 9, 6},     {62, 65, 81, 33, 94},   {127, 9, 25, 41, 70},
    {38, 73, 73, 73, 50},  {1, 1, 127, 1, 1},      {63, 64, 64, 64, 63},
    {31, 32, 64, 32, 31},  {127, 32, 24, 32, 127}, {99, 20, 8, 20, 99},
    {3, 4, 120, 4, 3},     {97, 81, 73, 69, 67},   {62, 81, 73, 69, 62},
    {0, 66, 127, 64, 0},   {98, 81, 73, 73, 70},   {34, 65, 73, 73, 54},
    {24, 20, 18, 127, 16}, {39, 69, 69, 69, 57},   {62, 73, 73, 73, 48},
    {1, 113, 9, 5, 3},     {54, 73, 73, 73, 54},   {6, 73, 73, 73, 62},
    {0, 0, 0, 0, 0},       {2, 1, 81, 9, 6},       {0, 0, 64, 0, 0},
    {0, 0, 95, 0, 0},      {8, 8, 8, 8, 8},        {0, 0, 36, 0, 0},
    {64, 32, 16, 8, 4}};
static int rd_inside(rd_rect, int, int);
static void rd_write(unsigned, unsigned);
static void rd_letter(unsigned ch, unsigned color) {
  if (ch >= 'a' && ch <= 'z')
    ch -= 32;
  int k = ch >= 'A' && ch <= 'Z'   ? ch - 'A'
          : ch >= '0' && ch <= '9' ? 26 + ch - '0'
          : ch == ' '              ? 36
          : ch == '.'              ? 38
          : ch == '!'              ? 39
          : ch == '-'              ? 40
          : ch == ':'              ? 41
          : ch == '/'              ? 42
                                   : 37;
  for (int j = 0; j < 7 * rd_scale; j++)
    for (int i = 0; i < 5 * rd_scale; i++)
      if (rd_letters[k][i / rd_scale] & (1 << (j / rd_scale))) {
        int x = rd_x + i, y = rd_y - 7 * rd_scale + j;
        for (int b = 0; b <= rd_bold; b++)
          if (rd_inside(rd_clip, x + b, y))
            rd_write(y * 640 + x + b, color);
      }
  rd_x = (short)(rd_x + 6 * rd_scale + rd_bold);
}
static void rd_reset_port(void) {
  rd_pen_normal();
  rd_scale = 1;
  rd_bold = 0;
  rd_fg = rd_x = rd_y = 0;
  rd_bg = 0xffffff;
  rd_clip = rd_bounds;
}
static rd_rect rd_rect_at(CPTR p) {
  return (rd_rect){(short)get_word(p), (short)get_word(p + 2),
                   (short)get_word(p + 4), (short)get_word(p + 6)};
}
static void rd_put_rect(CPTR p, rd_rect r) {
  put_word(p, r.t);
  put_word(p + 2, r.l);
  put_word(p + 4, r.b);
  put_word(p + 6, r.r);
}
static rd_rect rd_intersect(rd_rect a, rd_rect b) {
  return (rd_rect){a.t > b.t ? a.t : b.t, a.l > b.l ? a.l : b.l,
                   a.b < b.b ? a.b : b.b, a.r < b.r ? a.r : b.r};
}
static int rd_inside(rd_rect r, int x, int y) {
  return x >= r.l && x < r.r && y >= r.t && y < r.b;
}
static unsigned rd_pack(unsigned c) {
  if (rd_depth == 32)
    return c;
  if (rd_depth == 16)
    return ((c >> 9) & 0x7c00) | ((c >> 6) & 0x3e0) | ((c >> 3) & 31);
  unsigned best = 0, dist = ~0u;
  for (unsigned i = 0; i < (1u << rd_depth); i++) {
    int r = (c >> 16) - (rd_palette[i] >> 16),
        g = ((c >> 8) & 255) - ((rd_palette[i] >> 8) & 255),
        b = (c & 255) - (rd_palette[i] & 255);
    unsigned d = r * r + g * g + b * b;
    if (d < dist) {
      dist = d;
      best = i;
    }
  }
  return best;
}
static void rd_write(unsigned i, unsigned v) {
  unsigned char *b = VidMem;
  switch (rd_depth) {
  case 1: {
    int mask = 128 >> (i & 7);
    b[i / 8] = (b[i / 8] & ~mask) | ((v & 1) ? mask : 0);
    break;
  }
  case 8:
    b[i] = v;
    break;
  case 16:
    b[i * 2] = v >> 8;
    b[i * 2 + 1] = v;
    break;
  default:
    b[i * 4] = 0;
    b[i * 4 + 1] = v >> 16;
    b[i * 4 + 2] = v >> 8;
    b[i * 4 + 3] = v;
  }
}
/* srcCopy to the main screen from a same-depth guest PixMap.
 * Stage the visible area first so overlapping screen copies are safe. */
static void rd_copy(CPTR sp) {
  CPTR src = get_long(sp + 18), dst = get_long(sp + 14);
  if (get_long(sp) || get_word(sp + 4) || dst != rdPM ||
      get_word(src + 32) != rd_depth)
    return;
  rd_rect s = rd_rect_at(get_long(sp + 10)), d = rd_rect_at(get_long(sp + 6));
  rd_rect a = rd_rect_at(src + 6), clip = rd_intersect(rd_clip, d);
  if (s.r <= s.l || s.b <= s.t || clip.r <= clip.l || clip.b <= clip.t)
    return;
  unsigned pitch = get_word(src + 4) & 16383, base = get_long(src);
  if (src != rdPM && (base >= 0x400000 || a.b <= a.t || a.r <= a.l ||
                      pitch * 8 < (a.r - a.l) * rd_depth ||
                      pitch * (a.b - a.t) > 0x400000 - base))
    return;
  static unsigned buf[640 * 480];
  for (int y = clip.t; y < clip.b; y++) {
    int v = s.t + (unsigned)(y - d.t) * (s.b - s.t) / (d.b - d.t);
    for (int x = clip.l; x < clip.r; x++) {
      int u = s.l + (unsigned)(x - d.l) * (s.r - s.l) / (d.r - d.l);
      unsigned val = rd_read(y * 640 + x);
      if (src == rdPM) {
        if (rd_inside(rd_bounds, u, v))
          val = rd_read(v * 640 + u);
      } else if (rd_inside(a, u, v)) {
        CPTR p = base + (v - a.t) * pitch + (u - a.l) * rd_depth / 8;
        val = rd_depth == 1    ? (get_byte(p) >> (7 - ((u - a.l) & 7))) & 1
              : rd_depth == 8  ? get_byte(p)
              : rd_depth == 16 ? get_word(p)
                               : get_long(p);
      }
      buf[y * 640 + x] = val;
    }
  }
  for (int y = clip.t; y < clip.b; y++)
    for (int x = clip.l; x < clip.r; x++)
      rd_write(y * 640 + x, buf[y * 640 + x]);
}
static int rd_draw(unsigned op, CPTR sp) {
  CPTR p = get_long(sp);
  int n = 4, x = (short)get_word(sp + 2), y = (short)get_word(sp);
  switch (op) {
  case 0xa89e:
    rd_pen_normal();
    n = 0;
    break;
  case 0xa89b:
    rd_pw = rd_pen_dim(x);
    rd_ph = rd_pen_dim(y);
    break;
  case 0xa89d:
    rd_pattern(p);
    break;
  case 0xa89a:
  case 0xa898:
    put_word(p, rd_y);
    put_word(p + 2, rd_x);
    if (op == 0xa898) {
      put_word(p + 4, rd_ph);
      put_word(p + 6, rd_pw);
      put_word(p + 8, 8);
      for (int i = 0; i < 8; i++)
        put_byte(p + 10 + i, rd_pat[i]);
    }
    break;
  case 0xa899:
    rd_y = (short)get_word(p);
    rd_x = (short)get_word(p + 2);
    rd_ph = rd_pen_dim((short)get_word(p + 4));
    rd_pw = rd_pen_dim((short)get_word(p + 6));
    rd_pattern(p + 10);
    break;
  case 0xa887:
    n = 2;
    break; /* one built-in face */
  case 0xa888:
    rd_bold = (y >> 8) & 1;
    n = 2;
    break;
  case 0xa88a:
    rd_scale = y < 14 ? 1 : y < 21 ? 2 : y < 28 ? 3 : 4;
    n = 2;
    break;
  case 0xa88c:
    put_word(sp + 4, (get_byte(p) & 255) * (6 * rd_scale + rd_bold));
    break;
  case 0xa883:
    rd_letter(y & 255, rd_pack(rd_fg));
    n = 2;
    break;
  case 0xa884: {
    int count = get_byte(p) & 255;
    unsigned fg = rd_pack(rd_fg);
    for (int i = 1; i <= count; i++)
      rd_letter(get_byte(p + i) & 255, fg);
    break;
  }
  case 0xa8ef: {
    /* A null update region requests only the scroll and exposed fill. */
    if (p)
      return 0;
    rd_rect r = rd_intersect(rd_rect_at(get_long(sp + 8)), rd_clip);
    int dx = (short)get_word(sp + 6), dy = (short)get_word(sp + 4);
    unsigned bg = rd_pack(rd_bg);
    for (int j = r.t; j < r.b; j++)
      for (int i = r.l; i < r.r; i++) {
        int u = dx > 0 ? r.r - 1 - (i - r.l) : i,
            v = dy > 0 ? r.b - 1 - (j - r.t) : j;
        rd_write(v * 640 + u, rd_inside(r, u - dx, v - dy)
                                  ? rd_read((v - dy) * 640 + u - dx)
                                  : bg);
      }
    n = 12;
    break;
  }
  case 0xa874:
    put_long(p, rdPort);
    break;
  case 0xa873:
    if (p != rdPort)
      return 0;
    break;
  case 0xa87b:
    rd_clip = rd_intersect(rd_bounds, rd_rect_at(p));
    break;
  case 0xaa14:
    rd_fg = rd_rgb(p);
    break;
  case 0xaa15:
    rd_bg = rd_rgb(p);
    break;
  case 0xaa19:
  case 0xaa1a:
    rd_store_rgb(p, op == 0xaa19 ? rd_fg : rd_bg);
    break;
  case 0xaa33:
    put_long(sp + 4, rd_pack(rd_rgb(p)));
    break;
  case 0xaa34:
    rd_store_rgb(p, rd_unpack(get_long(sp + 4) & (rd_depth <= 8 ? 255 : ~0u)));
    n = 8;
    break;
  case 0xaa16:
  case 0xaa17:
    x = (short)get_word(sp + 6);
    y = (short)get_word(sp + 4);
    n = 8;
    if (op == 0xaa16) {
      if (rd_inside(rd_clip, x, y))
        rd_write(y * 640 + x, rd_pack(rd_rgb(p)));
    } else
      rd_store_rgb(
          p, rd_inside(rd_bounds, x, y) ? rd_unpack(rd_read(y * 640 + x)) : 0);
    break;
  case 0xa8a7:
    rd_put_rect(get_long(sp + 8), (rd_rect){(short)get_word(sp + 4),
                                            (short)get_word(sp + 6), y, x});
    n = 12;
    break;
  case 0xa8a8:
  case 0xa8a9: {
    p = get_long(sp + 4);
    rd_rect r = rd_rect_at(p);
    int k = op == 0xa8a8 ? 1 : -1;
    r.l += x;
    r.t += y;
    r.r += k * x;
    r.b += k * y;
    rd_put_rect(p, r);
    n = 8;
    break;
  }
  case 0xa8aa:
  case 0xa8ab: {
    rd_rect a = rd_rect_at(get_long(sp + 4)), b = rd_rect_at(get_long(sp + 8)),
            r = rd_intersect(a, b);
    if (op == 0xa8aa) {
      int ok = r.r > r.l && r.b > r.t;
      put_word(sp + 12, ok ? 256 : 0);
      if (!ok)
        r = (rd_rect){0};
    } else
      r = (rd_rect){a.t < b.t ? a.t : b.t, a.l < b.l ? a.l : b.l,
                    a.b > b.b ? a.b : b.b, a.r > b.r ? a.r : b.r};
    rd_put_rect(p, r);
    n = 12;
    break;
  }
  case 0xa8ad:
    put_word(sp + 8, rd_inside(rd_rect_at(p), (short)get_word(sp + 6),
                               (short)get_word(sp + 4))
                         ? 256
                         : 0);
    n = 8;
    break;
  case 0xa893:
    rd_x = x;
    rd_y = y;
    break;
  case 0xa891: {
    int dx = abs(x - rd_x), dy = -abs(y - rd_y), sx = x > rd_x ? 1 : -1,
        sy = y > rd_y ? 1 : -1, e = dx + dy;
    unsigned c = rd_pack(rd_fg), bg = rd_pack(rd_bg);
    while (rd_x != x || rd_y != y) {
      if (rd_x < rd_clip.r && rd_y < rd_clip.b && rd_x + rd_pw > rd_clip.l &&
          rd_y + rd_ph > rd_clip.t)
        for (int v = rd_y; v < rd_y + rd_ph; v++)
          for (int u = rd_x; u < rd_x + rd_pw; u++)
            if (rd_inside(rd_clip, u, v))
              rd_write(v * 640 + u, rd_ink(u, v, c, bg));
      int t = 2 * e;
      if (t >= dy) {
        e += dy;
        rd_x += sx;
      }
      if (t <= dx) {
        e += dx;
        rd_y += sy;
      }
    }
    break;
  }
  case 0xa8a1:
  case 0xa8a2:
  case 0xa8a3:
  case 0xa8a4:
  case 0xa8a5: {
    unsigned char saved[8];
    if (op == 0xa8a5) {
      memcpy(saved, rd_pat, 8);
      rd_pattern(p);
      p = get_long(sp + 4);
      n = 8;
    }
    unsigned bg = rd_pack(rd_bg);
    rd_rect a = rd_rect_at(p), r = rd_intersect(a, rd_clip);
    unsigned c = rd_pack(op == 0xa8a3 ? rd_bg : rd_fg);
    for (int v = r.t; v < r.b; v++)
      for (int u = r.l; u < r.r; u++) {
        if (op == 0xa8a1 && v >= a.t + rd_ph && v < a.b - rd_ph &&
            u >= a.l + rd_pw && u < a.r - rd_pw)
          continue;
        unsigned i = v * 640 + u;
        rd_write(i, op == 0xa8a4   ? rd_read(i) ^ (rd_depth == 16 ? 32767 : ~0u)
                    : op == 0xa8a3 ? bg
                                   : rd_ink(u, v, c, bg));
      }
    if (op == 0xa8a5)
      memcpy(rd_pat, saved, 8);
    break;
  }
  case 0xa8ec:
    rd_copy(sp);
    n = 22;
    break;
  default:
    return 0;
  }
  m68k_areg(7) += n;
  return 1;
}
static int rd_qd(unsigned op, CPTR sp) {
  unsigned sel = m68k_dreg(0);
  switch (op) {
  case 0xa1ad: /* Gestalt('qd  ') */
    if (sel != 0x71642020) {
      m68k_dreg(0) = -5551;
      return 1;
    }
    m68k_areg(0) = 0x0200;
    m68k_dreg(0) = 0;
    return 1;
  case 0xaa2a:
  case 0xaa32:
    put_long(sp, rdGDH);
    return 1;
  case 0xaaa2: { /* PaletteDispatch */
    if ((sel & 65535) != 0x0a13 && (sel & 65535) != 0x0a14)
      return 0;
    unsigned d = get_word(sp + 4);
    int ok =
        get_long(sp + 6) == rdGDH && (d == 1 || d == 8 || d == 16 || d == 32);
    if (ok && (sel & 255) == 19 && d != rd_depth)
      rd_mode(d);
    put_word(sp + 10, (sel & 255) == 20 ? (ok ? d : 0) : (ok ? 0 : -50));
    m68k_areg(7) += 10;
    return 1;
  }
  case 0xab1d: {
    int valid = get_long(sp) == rdPMH;
    if (sel == 0x40001)
      put_word(sp + 4, valid ? 0x100 : 0);
    else if (sel == 0x4000f)
      put_long(sp + 4, valid ? 0xf9900000 : 0);
    else if (sel != 0x40002)
      return 0;
    m68k_areg(7) += 4;
    return 1;
  }
  case 0xaa3f: { /* SetEntries */
    CPTR src = get_long(sp);
    int count = (short)get_word(sp + 4) + 1, first = (short)get_word(sp + 6);
    if (count <= 256)
      for (int i = 0; i < count; i++, src += 8)
        rd_entry(first < 0 ? get_word(src) : first + i, rd_rgb(src + 2));
    m68k_areg(7) += 8;
    return 1;
  }
  default:
    return rd_draw(op, sp);
  }
}
