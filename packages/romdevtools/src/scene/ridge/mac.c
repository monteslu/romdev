// Macintosh II preview. 16-bit int, 32-bit pointers and long.
typedef unsigned char B;
typedef unsigned short U;
typedef unsigned long L;
extern L ticks(void);
extern void keys(B *map);
extern void chime(void);
#define screen (*(volatile B *volatile *)0x824)
#define ram ((volatile U *)0x20000)
#define back ((B *)0x30000)
#define spriteRAM ((L *)0x50000)
/*TABLES*/
#define W 512
#define H 320
#define X0 64
#define Y0 80

// Ease into a steeper viewing angle on the far half of the orbit.
// Apply the same vertical scale to the landscape, gems and player.
static int relief(int a) { return 24 + (trig[a + 10] >> 5); }
static int elevation(int a, int h) { return (h * relief(a) + 16) / 32; }

// Render 33 front-to-back heightfield profiles and record the near
// silhouettes that can stand between the camera and the fox.
static void ground(int a, int px, int pz, U *horizon) {
  int pitch = relief(a);
  int s = trig[a] * 5 / 4, c = trig[a + 10] * 5 / 4;
  int x0 = px * 640 + 64 * 256 - 16 * c + 24 * s + 128,
      z0 = pz * 640 + 64 * 256 + 16 * s + 24 * c + 128;
  for (int i = 0; i <= 32; i++) {
    U x = x0, z = z0;
    int top = 41;
    B *p = (B *)0x40000 + 41 * i + 41;
    for (int y = 49; top > 0; y--) {
      B k = land[((z >> 1) & 0x3f80) | ((x >> 8) & 127)];
      int y1 = y - (((k >> 3) * pitch + 16) >> 5);
      if (y == 25)
        horizon[i] = top * 8;
      if (y1 < top) {
        do {
          *--p = k & 3;
        } while (--top > y1 && top > 0);
      }
      x -= s;
      z -= c;
    }
    x0 += c;
    z0 -= s;
  }
  // Four adjacent heightfield samples select a pre-dithered 16x8 gradient.
  B *g = (B *)0x40000;
  for (int i = 0; i < 32; i++) {
    U *out = (U *)back + i;
    for (int j = 0; j < 40; j++, g++) {
      int code = g[0] + 4 * g[1] + 16 * g[41] + 64 * g[42];
      const U *tile = patterns + code * 8;
      out[0] = tile[0];
      out[32] = tile[1];
      out[64] = tile[2];
      out[96] = tile[3];
      out[128] = tile[4];
      out[160] = tile[5];
      out[192] = tile[6];
      out[224] = tile[7];
      out += 256;
    }
    g++;
  }
}
// Expand the packed walking, jumping and idle poses once at boot.
static void openFox(void) {
  L *p = spriteRAM;
  for (int i = 0; i < 960; i++) {
    L k = sprites[i];
    for (int j = 0; j < 2; j++) {
      L d = 0;
      for (int b = 0; b < 16; b++) {
        d = (d << 2) | (k & 0x80000000UL ? 3 : 0);
        k <<= 1;
      }
      *p++ = d;
    }
  }
}
static void actor(int h, int pose, int jump, U *clip) {
  const L *p = spriteRAM + pose * 160;
  int base = 200 - h * 4 / 3;
  int y = base - jump - 80;
  // Hard contact shadow on land and broken white ripples on the river.
  if (clip[16] >= base) {
    L *q = (L *)back + 16 * base + 7;
    if (h) {
      for (int r = -3; r <= 3; r++) {
        int n = 5 + r * r;
        q[16 * r] |= 0xffffffffUL >> n;
        q[16 * r + 1] |= 0xffffffffUL << n;
      }
    } else {
      q[-128] &= 0xc007ffffUL;
      q[-127] &= 0xffff003fUL;
      q[-112] &= 0xf000ffffUL;
      q[-111] &= 0xffc000ffUL;
      q[-80] &= 0xfff00007UL;
      q[-79] &= 0xe000ffffUL;
    }
  }
  // Interpolate the near silhouette at 8-pixel spacing on the sprite.
  U edge[8];
  for (int i = 0; i < 8; i++) {
    int left = 14 + i / 2;
    int w = (i & 1) ? 3 : 1;
    edge[i] = ((4 - w) * clip[left] + w * clip[left+1]) >> 2;
  }
  L *out = (L *)back + 16 * y + 7;
  for (int j = 0; j < 40; j++, p += 4) {
    if (!jump && !h && j >= 36)
      break;
    L ml = p[0], mr = p[1];
    for (int i = 0; i < 4; i++) {
      L strip = 0xff000000UL >> (8 * i);
      if (y >= edge[i]) ml &= ~strip;
      if (y >= edge[i + 4]) mr &= ~strip;
    }
    for (int k = 0; k < 2; k++) {
      out[0] = (out[0] & ~ml) | (p[2] & ml);
      out[1] = (out[1] & ~mr) | (p[3] & mr);
      out += 16;
      y++;
    }
  }
}
// Keep the visible page untouched until the landscape and actors are ready.
static void present(void) {
  volatile L *dst = (volatile L *)(screen + Y0 * 80 + X0 / 8);
  const L *p = (L *)back;
  for (int i = 0; i < H; i++) {
    *dst++ = *p++;
    *dst++ = *p++;
    *dst++ = *p++;
    *dst++ = *p++;
    *dst++ = *p++;
    *dst++ = *p++;
    *dst++ = *p++;
    *dst++ = *p++;
    *dst++ = *p++;
    *dst++ = *p++;
    *dst++ = *p++;
    *dst++ = *p++;
    *dst++ = *p++;
    *dst++ = *p++;
    *dst++ = *p++;
    *dst++ = *p++;
    dst += 4;
  }
}
static void stripe(volatile B *p, int x, int y, int count, int black) {
  p += 80UL * y + (x >> 3);
  int edge = x & 7;
  B mask = 255 >> edge;
  count += edge;
  while (count >= 8) {
    if (black)
      *p |= mask;
    else
      *p &= ~mask;
    count -= 8;
    p++;
    mask = 255;
  }
  mask &= 255 << (8 - count);
  if (count) {
    if (black)
      *p |= mask;
    else
      *p &= ~mask;
  }
}
static void rect(int x, int y, int w, int h, int black) {
  while (h--)
    stripe(screen, x, y++, w, black);
}
static void label(int x, int y, const char *s, int scale) {
  while (*s) {
    if (*s != ' ') {
      const B *p = font + 7 * (*s - 'A');
      for (int i = 0; i < 7; i++)
        for (int j = 0; j < 5; j++)
          if ((16 >> j) & p[i])
            rect(x + j * scale, y + i * scale, scale, scale, 1);
    }
    x += 6 * scale;
    s++;
  }
}
static void hud(int score) {
  rect(64, 404, 512, 32, 0);
#ifdef FOX_HOLLOW
  label(75,414,!hearts?"GAME OVER":score==127?"YOU WIN":area==2?"DUSK":area?"AUTUMN":"SPRING",2);
#else
  label(75, 414, score == 127 ? "VALLEY CLEAR" : "CRYSTALS", 2);
#endif
  for (int i = 0; i < 7; i++) {
    for (int j = -8; j <= 8; j++) {
      int d = 8 - (j < 0 ? -j : j);
      int x = 244 + 23 * i;
      stripe(screen, x - d, 420 + j, d * 2 + 1, 1);
      if (!(score & (1 << i)) && d > 2)
        stripe(screen, x - d + 2, 420 + j, d * 2 - 3, 0);
    }
  }
#ifdef FOX_HOLLOW
  label(439,414,ended()?"START AGAIN":hearts==3?"THREE LIVES":hearts==2?"TWO LIVES":"LAST LIFE",2);
#else
  label(439, 414, "START RESET", 2);
#endif
}
// Draw the menu and window directly into the monochrome framebuffer.
static void chrome(void) {
  volatile L *p = (volatile L *)screen;
  for (int i = 0; i < 480; i++) {
    L shade = (i & 1) ? 0xaaaaaaaaUL : 0x55555555UL;
    for (int j = 0; j < 20; j++)
      *p++ = shade;
  }
  rect(60, 43, 529, 406, 1);
  rect(55, 37, 530, 405, 1);
  rect(57, 39, 526, 401, 0);
  rect(62, 78, 516, 324, 1);
  for (int i = 0; i < 6; i++)
    rect(64, 48 + i * 4, 512, 2, 1);
  rect(72, 44, 32, 28, 0);
  rect(78, 48, 20, 20, 1);
  rect(80, 50, 16, 16, 0);
  rect(258, 42, 124, 32, 0);
#ifdef FOX_HOLLOW
  rect(220,42,200,32,0);label(230,47,"FOX HOLLOW",3);
#else
  label(276, 47, "RIDGE", 3);
#endif
  rect(0, 0, 640, 27, 0);
  rect(0, 27, 640, 2, 1);
  label(63, 7, "B TURN   LEFT B REVERSE   A JUMP   PAD MOVE", 2);
  hud(0);
}
static void jewels(int a, int cell, int score, U *horizon) {
  int s = trig[a], c = trig[a + 10];
  for (int i = 0; i < 7; i++)
#ifdef FOX_HOLLOW
    if (!hidden(i)) {
#else
    if (!(score & (1 << i))) {
#endif
#ifdef FOX_HOLLOW
      int t=perch[i],dx=(t&31)-(cell&31),dz=(t>>5)-(cell>>5);
#else
      int t = gems[i], dx = (t & 31) - (cell & 31), dz = (t >> 5) - (cell >> 5);
#endif
      int x = 256 + ((c * dx - s * dz) >> 3);
      int z = (s * dx + c * dz) >> 4;
      int y =
          182 + z - elevation(a, heights[t]) * 4 / 3 + (trig[(ram[2] * 3 + i * 7) % 40] >> 6);
      if (x < 16 || x > 495 || y < 14 || y > 305)
        continue;
      if (z >= 0 && y - 10 > horizon[(x + 8) >> 4])
        continue;
      for (int j = -12; j <= 12; j++) {
        int d = 12 - (j < 0 ? -j : j);
#ifdef FOX_HOLLOW
        if(i>=3&&(i!=6||area==2))d=(j<0?-j:j)>5?0:j<0?12:7;
#endif
        int left = x - d;
        B *q = back + (y + j) * 64 + (left >> 3);
        L outer = (0xffffffffUL << (31 - 2 * d)) >> (left & 7);
        L inner =
            d > 2 ? (0xffffffffUL << (35 - 2 * d)) >> ((left & 7) + 2) : 0;
        L fill = d > 5 ? (0xffffffffUL << (41 - 2 * d)) >> ((left & 7) + 5) : 0;
        for (int k = 0; k < 4; k++) {
          *q = (*q & ~(outer >> 24)) | ((inner ^ fill) >> 24);
          q++;
          outer <<= 8;
          inner <<= 8;
          fill <<= 8;
        }
      }
    }
}
static const int moves[] = {32, 33, 1, -31, -32, -33, -1, 31};
static const int arc[] = {0, 18, 33, 40, 33, 18};
// Expose yaw, draw cost, frame index, tick, pickups, cell and jump
// phase at $20000 as big-endian words for romdev playback checks.
void main(void) {
  int a = 0, cell = 498, dir = 0, jump = 0, score = 0, step = 0;
#ifdef FOX_HOLLOW
  beginHollow();chime();
#endif
  B map[16];
  U clip[33];
  openFox();
  chrome();
  for (;;) {
    L t = ticks();
    keys(map);
#ifdef FOX_HOLLOW
    if(ended())map[15]=map[6]=map[1]=0;
#endif
    int pad = map[15], rot = (a + 2) / 5;
    if (map[4] & 16) {
      a = jump = dir = step = 0;
#ifdef FOX_HOLLOW
      beginHollow();
#endif
      cell = 498;
      if (score)
        hud(0);
      score = 0;
    } else if (map[6] & 2)
      a = (a + ((pad & 8) ? 39 : 1)) % 40;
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
          if (score == 127)
            hud(score);
          else
            for (int j = -8; j <= 8; j++) {
              int d = 8 - (j < 0 ? -j : j);
              stripe(screen, 244 + 23 * i - d, 420 + j, d * 2 + 1, 1);
            }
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
    if(hollow(cell,jump)){score=loot;hud(score);chime();}
    if(map[4]&16)hud(0);
#endif
    ground(a, (cell & 31) - 16, (cell >> 5) - 16, clip);
    jewels(a, cell, score, clip);
    actor(elevation(a, heights[cell]),
          (((dir - (a + 2) / 5 + 1) & 7) / 2) + (jump ? 8 : step * 4),
          arc[jump], clip);
    // Start the framebuffer copy on a fresh display tick.
    L rendered = ticks();
    while (ticks() == rendered) {}
    present();
    ram[0] = a;
    ram[1] = ticks() - t;
    ram[2]++;
    ram[3] = ticks();
    ram[4] = score;
    ram[5] = cell;
    ram[6] = jump;
    while (ticks() - t < 8) {
    }
  }
}
