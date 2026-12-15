/* Standalone SDCC example. Paint a night sky, then advance a four-note
 * pulse phrase while cycling the lights and drifting the sky to the left.
 * build({output:"run", platform:"gb", language:"c",
 *        sources:{"main.c":<this file>}, crt0:<lib/c/gb_crt0.s>,
 *        codeLoc:0x150, dataLoc:0xC200}) */
__sfr __at 0xFF40 LCDC;
__sfr __at 0xFF42 SCY;
__sfr __at 0xFF43 SCX;
__sfr __at 0xFF44 LY;
__sfr __at 0xFF47 BGP;
__sfr __at 0xFF16 NR21;
__sfr __at 0xFF17 NR22;
__sfr __at 0xFF18 NR23;
__sfr __at 0xFF19 NR24;
__sfr __at 0xFF24 NR50;
__sfr __at 0xFF25 NR51;
__sfr __at 0xFF26 NR52;

static const unsigned char tiles[4][16] = {
  { 0 },
  { 0,0,0,0,0x10,0,0x28,0x38,0x10,0,0,0,0,0,0,0 },
  { 0,0,0xFF,0,0,0xFF,0xFF,0xFF,0xAA,0xFF,0,0xFF,0xFF,0,0,0 },
  { 0xFF,0,0xFF,0,0xF0,0x0F,0xFF,0,0xFF,0,0xE7,0,0xFF,0,0xFF,0 }
};

void main(void) {
  static const unsigned char colors[4] = { 0x1B, 0x17, 0x07, 0x17 };
  static const unsigned char notes[4] = { 6, 57, 89, 57 };
  volatile unsigned char *dst = (volatile unsigned char *)0x8000;
  unsigned char x, y, frame = 0, beat;
  if (LCDC & 0x80) while (LY < 144) {}
  LCDC = 0;
  for (y = 0; y < 4; ++y)
    for (x = 0; x < 16; ++x) *dst++ = tiles[y][x];
  dst = (volatile unsigned char *)0x9800;
  for (y = 0; y < 18; ++y)
    for (x = 0; x < 32; ++x)
      *dst++ = y > 14 ? 3 : y == 14 ? 2 : ((x + y*3) & 7) == 0;
  SCY = SCX = 0;
  BGP = colors[0];
  LCDC = 0x91;
  NR52 = 0x80;
  NR50 = 0x77;
  NR51 = 0x22;

  for (;;) {
    while (LY >= 144) {}
    while (LY < 144) {}
    if (!(frame & 1)) ++SCX;
    if (!(frame & 31)) {
      beat = (frame >> 5) & 3;
      BGP = colors[beat];
      NR21 = 0x80;
      NR22 = 0x83;
      NR23 = notes[beat];
      NR24 = 0x87;
    }
    ++frame;
  }
}
