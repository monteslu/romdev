#include <genesis.h>
extern const u8 world[], actors[];
static u16 sat[80 * 4], num;
static void sprite(s16 x, s16 y, u16 tile) {
  if (x <= -8 || x >= 320 || y <= -8 || y >= 224)
    return;
  u16 *p = sat + (num << 2);
  *p++ = y + 128;
  *p++ = ++num;
  *p++ = 0x8000 + 1408 + tile;
  *p = x + 128;
}
// River Walk for YM2612. Two parallel modulator/carrier pairs per voice.
static void fmInit(void) {
  Z80_requestBus(TRUE);
  YM2612_reset();
  YM2612_writeReg(0, 0x2b, 0);
  for (u16 v = 0; v < 6; v++) {
    u16 part = v / 3, ch = v % 3;
    YM2612_writeReg(part, 0xb0 + ch, 4);
    YM2612_writeReg(part, 0xb4 + ch, v == 2 ? 0x80 : v == 3 ? 0x40 : 0xc0);
    for (u16 op = 0; op < 4; op++) {
      u16 reg = ch + 4 * op, mod = op < 2;
      YM2612_writeReg(part, 0x30 + reg, mod ? (v == 1 ? 1 : 2) : 1);
      YM2612_writeReg(part, 0x40 + reg,
                      mod ? (v == 1 ? 32 : 40)
                          : (v == 0   ? 18
                             : v == 1 ? 19
                             : v == 5 ? 20
                                      : 27));
      YM2612_writeReg(part, 0x50 + reg, (v == 2 || v == 3) ? 17 : 25);
      YM2612_writeReg(part, 0x60 + reg, mod ? 18 : 14);
      YM2612_writeReg(part, 0x70 + reg, v == 4 ? 16 : 10);
      YM2612_writeReg(part, 0x80 + reg, 0x5a);
    }
  }
  Z80_releaseBus();
}
static void note(u16 v, u16 midi) {
  static const u16 f[] = {644, 682, 723,  766,  811,  859,
                          910, 964, 1022, 1083, 1147, 1215};
  u16 part = v / 3, ch = v % 3, key = 4 * part + ch;
  u16 freq = ((midi / 12 - 1) << 11) | f[midi % 12];
  YM2612_writeReg(0, 0x28, key);
  YM2612_writeReg(part, 0xa4 + ch, freq >> 8);
  YM2612_writeReg(part, 0xa0 + ch, freq);
  YM2612_writeReg(0, 0x28, 0xf0 | key);
}
static void music(u16 tick, u16 fx, u16 hop) {
  static const u8 melody[] = {
      66, 0, 69, 71, 0, 69, 66, 64, 62, 0, 0,  59, 62, 0,  66, 0,
      67, 0, 66, 62, 0, 59, 62, 64, 64, 0, 61, 0,  0,  57, 61, 64,
      66, 0, 69, 71, 0, 73, 71, 69, 66, 0, 64, 61, 0,  0,  57, 61,
      62, 0, 67, 66, 0, 62, 59, 62, 64, 0, 69, 0,  64, 61, 62, 0};
  static const u8 chords[][3] = {{38, 57, 66}, {35, 54, 62}, {31, 55, 59},
                                 {33, 52, 61}, {35, 54, 62}, {30, 57, 61},
                                 {31, 55, 59}, {33, 52, 61}};
  static const u8 reward[] = {62, 66, 69, 66, 64, 62, 57, 62};
  u16 i = (tick / 15) & 63, p = tick % 15;
  const u8 *c = chords[i >> 3];
  Z80_requestBus(TRUE);
  if (!p) {
    if (melody[i])
      note(0, melody[i]);
    if (!(i % 4)) {
      note(1, c[0]);
      note(2, c[1]);
      note(3, c[2]);
    } else if (i % 4 == 3)
      note(1, c[0] + 7);
    else if (i % 4 == 2)
      note(1, c[0] + 12);
  }
  if (p == 7 && (i & 1))
    note(4, c[1 + (i % 4 == 1)]);
  if (fx && !(fx % 8))
    note(5, reward[(8 - fx / 8) & 7]);
  else if (!fx && hop == 32)
    note(5, 55);
  Z80_releaseBus();
}
// 2 water pages of 150 patterns, 660 shared shapes and 320 sky patterns.
// Keep the display on the completed page while the VDP fetches the next.
static void show(u16 page) {
  volatile u16 *v = (volatile u16 *)0xc00004;
  *v = page ? 0x8238 : 0x8230;
  *v = page ? 0x8407 : 0x8406;
}
static void moveWater(u16 frame, u16 step) {
  const u8 *p = world + ((u32)frame << 15);
  // Stream half of the next 150 patterns on each refresh. On the second
  // refresh, one contiguous DMA avoids setting up 20 separate row transfers.
  u16 offset = step * 2400;
  DMA_doDma(DMA_VRAM, (void *)(p + offset), offset + (frame & 1) * 4800, 1200,
            2);
  if (step) {
    DMA_doDma(DMA_VRAM, (void *)(p + 16896), (frame & 1 ? 0xe600 : 0xc600),
              1152, 2);
    show(frame & 1);
  }
}
int main(bool hard) {
  SYS_disableInts();
  VDP_setScreenWidth320();
  VDP_setPlaneSize(64, 32, TRUE);
  VDP_setWindowAddress(0xd000);
  VDP_setSpriteListAddress(0xf800);
  VDP_setHScrollTableAddress(0xfc00);
  VDP_setBGAAddress(0xc000);
  VDP_setBGBAddress(0xc000);
  VDP_setEnable(FALSE);
  PAL_setColors(0, (const u16 *)actors, 64, CPU);
  DMA_doDma(DMA_VRAM, (void *)(actors + 128), 30720, 5120, 2);
  DMA_doDma(DMA_VRAM, (void *)(actors + 34944), 9600, 10560, 2);
  DMA_doDma(DMA_VRAM, (void *)(actors + 56064), 40960, 2048, 2);
  // Window plane is off, its 4 KiB holds 16 quadrants of the swim ripples.
  DMA_doDma(DMA_VRAM, (void *)(actors + 355072), 0xd000, 2048, 2);
  for (int j = 0; j < 2; j++)
    moveWater(0, j);
  DMA_doDma(DMA_VRAM, (void *)(world + 15360), 0xc000, 512, 2);
  DMA_doDma(DMA_VRAM, (void *)(world + 15360), 0xe000, 512, 2);
  DMA_doDma(DMA_VRAM, (void *)(actors + 359168), 1505 * 32, 496, 2);
  JOY_init();
  fmInit();
  VDP_setEnable(TRUE);
  u16 age = 0, was = 0, tick = 0, dir = 0, dive = 0, view = 1, phase = 0;
  u16 gate = 0, hits = 0, done = 0, gas = 0;
  int section = 0, bearing = 0;
  int speed = 0, travel = 0, lean = 0, trim = 0;
  static const signed char heave[] = {0,1,2,3,3,2,0,-2,-3,-2,-1,0,1,1,0,-1};

  u16 lap = 0, chain = 0, air = 0, surge = 0, visible = 0;
  s16 sx0 = 0, sx1 = 0, sx2 = 0, sy0 = 0, sy1 = 0, sy2 = 0;
  u16 life0 = 32, life1 = 32, life2 = 32;
  s16 x = 160, y = 154, ax = 160, ay = 154;
  for (;;) {
    JOY_update();
    u16 key = JOY_readJoypad(JOY_1);
    int dx = !!(key & BUTTON_RIGHT) - !!(key & BUTTON_LEFT);
    int dy = !!(key & BUTTON_DOWN) - !!(key & BUTTON_UP);
    gas = key & (BUTTON_UP | BUTTON_A | BUTTON_B | BUTTON_C);
    if (done) {
      if (!gas)
        done = 2;
      else if (done == 2) {
        lap = chain = air = surge = gate = hits = done = age = dive = 0;
        section = bearing = speed = travel = lean = trim = 0;
        x = 160;
      }
    } else {
      lean += (lean < dx * 8) - (lean > dx * 8);
      dir = lean > 1 ? 2 : lean < -1 ? 6 : 0;
      trim += lean;
      x += trim >> 2;
      trim &= 3;
      if (air && !--air) {
        // Touch down straight for an exit burst.
        surge = !dx && dy > 0 ? 24 : 0;
        life0 = 0;
        sx0 = x;
        sy0 = 161;
      }
      if (x < 16)
        x = 16;
      if (x > 304)
        x = 304;
      int wave = heave[((view / 3) + (x >> 5)) & 15];
      y = 160 + wave - ((air * (56 - air)) >> 4) - air / 5;
      if (!air && age >= 54 && x + 36 >= ax && x <= ax + 36)
        y -= (age - 53) * 2;
      if (surge)
        surge--;
      static const signed char lanes[12] = {0,  -48, 24,  48,  0, -24,
                                            24, 48,  -24, -48, 0, 24};
      int post = 160;
      int top = chain >= 4 ? 40 : 32;
      if (gas) speed += (speed < top) - (speed > top);
      else if (dy > 0) speed = speed > 3 ? speed - 3 : 0;
      else if (speed && !(tick & 1)) --speed;
      travel += surge && gas ? 64 : speed;
      int spacing = gate || lap ? 96 : 64;
      if (travel >= spacing) {
        travel -= spacing;
        ++age;
        x -= forces[section] * (lap == 1 ? -3 : 3);
        if (x < 18)
          x = 18;
        if (x > 302)
          x = 302;
        if (++section == 720)
          section = 0;
        bearing = (bearings[section] * (lap == 1 ? -1 : 1)) & 127;
        post = 160 + lanes[gate] * (lap == 1 ? -1 : 1);
        if (age >= 60) {
          dive = (x + 36 >= post && x <= post + 36) ? 0 : 4;
          if (!dive)
            hits++;
          if (!dive)
            air = 56;
          chain = dive ? 0 : chain + 1;
          gate++;
          if (gate == 12 && hits >= 9 && lap < 2) {
            gate = hits = 0;
            lap++;
          }
          if (gate == 12) {
            air = 0;
            done = 1;
            age = hits >= 9 ? 60 : 62;
          } else
            age = 0;
        }
      }
      if (!done)
        post = 160 + (lanes[gate] + leads[section]) * (lap == 1 ? -1 : 1);
      ax = done ? 160 : post;
      ay = done ? 104 : 78 + age / 2 + (age * age * 15 >> 10);
    }
    u16 pose =
        dir + ((tick & 8) ? 8 : 0) + (y >= 140 ? 16 : 0) + (dive >= 4 ? 32 : 0);
    num = 0;
    for (int j = 0; j < 4; j++)
      for (int i = 0; i < 3; i++)
        sprite(x - 12 + i * 8, y - 30 + 8 * j + ((tick >> 3) & 1) + dive * 2,
               j * 3 + i);
    sprite(10, 9, 124);
    sprite(18, 9, 121 + lap);
    sprite(288, 9, 111 + (hits < 9 ? hits : 9));
    sprite(296, 9, 125);
    for (int i = 0; i < 4; i++)
      sprite(143 + i * 8, 9, 126 + (chain > i));
    if (dive < 4) {
      u16 *p = sat + (num << 2);
      *p++ = 284;
      *p++ = 0xd00 | (++num);
      *p++ = 0xa000 | (1280 + 8 * ((tick >> 2) & 15));
      *p = x + 112;
    }
    u16 band = ay < 139 ? 0 : ay < 167 ? 1 : 2;
    const u16 poseId = age >> 1;
    const u8 *data = actors + 60160UL + (32 * band + poseId) * 3072UL;
    if (!phase)
      visible = data[2720];

    // The most recent ring wins if several crests coincide. Cap coverage
    // while a full-size splash is visible to respect the 320-pixel limit.
    for (int j = 0; j < 3; j++) {
      u16 frame = (j == 0 ? life0 : j == 1 ? life1 : life2) >> 1;
      if (frame >= 16)
        continue;
      s16 cx = j == 0 ? sx0 : j == 1 ? sx1 : sx2;
      s16 cy = j == 0 ? sy0 : j == 1 ? sy1 : sy2;
      if (visible && j >= 2)
        continue;
      for (int q = 0; q < 4; q++) {
        u16 *p = sat + (num << 2);
        *p++ = cy + 128 - ((q & 2) ? 16 : 0);
        *p++ = 0xd00 | (++num);
        *p++ = (q & 2 ? 0xe000 : 0xc000) | (q << 11) | (1664 + 8 * frame);
        *p = cx + 128 - ((q & 1) ? 32 : 0);
      }
    }
    if (life0 < 32)
      life0++;
    if (life1 < 32)
      life1++;
    if (life2 < 32)
      life2++;
    for (int q = 0; q < 2; q++) {
      u16 tile = 1420;
      for (int row = 0; row < 2; row++)
        for (int col = 0; col < 4; col++) {
          s16 width = col == 3 ? 16 : 32;
          s16 xx = ax + ((q & 1) ? -32 * col - width : 32 * col);
          s16 yy = ay - 24 + 24 * row;
          if ((visible & (1 << (row * 4 + col))) && xx < 320 &&
              xx + width > 0 && yy < 224 && yy >= 50) {
            u16 *p = sat + (num << 2);
            *p++ = yy + 128;
            *p++ = (col == 3 ? 0x600 : 0xe00) | (++num);
            *p++ = 0x8000 | (q << 11) | tile;
            *p++ = xx + 128;
          }
          tile += col == 3 ? 6 : 12;
        }
    }
    for (int j = 0; j < 4; j++) {
      int v = (tick + 7 * j) & 31;
      if (dive)
        sprite(x - 12 + 6 * j, y - v, 96);
      else if (!air && (gas || dx || dy) && v < 15)
        sprite(x - 4 + ((j & 1) ? 1 : -1) * (10 + v),
               y - 4 - ((v * (15 - v)) >> 3), 96);
    }
    if (life0 < 24) {
      const signed char *f = foam + life0 * 12;
      for (int j = 0; j < 12; j += 2)
        sprite(sx0 - 4 + f[j], sy0 - f[j + 1], 96);
    }
    if (age < 18)
      for (int j = 0; j < 3; j++) {
        int dt = age - (j & 3);
        if (dt < 0)
          continue;
        int ux = 4 + ((dt * (j + 3)) >> 2), uy = (dt * (17 - j - dt)) >> 2;
        sprite(ax - 4 + ((j & 1) ? ux : -ux), ay - 4 - uy, 96);
      }
    sat[num * 4 - 3] = 0;
    music(tick++, surge, air == 55 ? 32 : 0);
    VDP_waitVSync();
    // Two additional rows of ocean sit below the usual 224-line frame.
    // Follow the parabola without shifting the HUD or rider sprites.
    const s16 pitch = (air * (56 - air)) >> 6;
    VDP_setVerticalScroll(BG_A, pitch);
    VDP_setVerticalScroll(BG_B, pitch);
    DMA_doDma(DMA_VRAM, (void *)(actors + 10368UL + pose * 384UL), 45056, 192,
              2);
    if (!(phase & 1))
      DMA_doDma(DMA_VRAM, (void *)(data), 45440, 1360, 2);
    DMA_doDma(DMA_VRAM, sat, 0xf800, num * 4, 2);
    if (phase)
      DMA_doDma(DMA_VRAM, (void *)(world + 48UL * 32768 + 1536UL * bearing),
                view & 1 ? 0xe000 : 0xc000, 768, 2);
    moveWater(view, phase++);
    if (phase == 2) {
      phase = 0;
      if (++view == 48)
        view = 0;
    }
  }
}
