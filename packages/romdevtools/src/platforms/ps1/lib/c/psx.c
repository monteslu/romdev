/* psx.c - PlayStation 3D helper lib (see psx.h for the API and the frame flow).
 *
 * HOW A PS1 FRAME IS DRAWN (and what this file does):
 *   1. The CPU transforms every vertex itself (the GPU is a 2D rasterizer: it has
 *      no matrices and no Z-buffer). This lib does it in 16.16 fixed point.
 *   2. Each polygon becomes a small PACKET of GP0 command words in a buffer.
 *   3. Hidden-surface removal is a PAINTER SORT: packets are linked into an
 *      ORDERING TABLE, an array of list heads indexed by depth. Walking the table
 *      from the far end draws far polygons first, near ones over them.
 *   4. One DMA (channel 2, linked-list mode) feeds the whole table to the GPU.
 *   5. Drawing happens in an off-screen buffer in VRAM; on vertical blank the
 *      display is pointed at it and the other buffer becomes the draw target.
 * Texturing is AFFINE (no perspective correction) and nearest-neighbour, which is
 * why big textured floors are split into small quads on this console.
 */
#include "psx.h"

/* ── hardware registers ── */
#define GPUSTAT (*(volatile unsigned int*)0x1F801814)
#define I_STAT  (*(volatile unsigned int*)0x1F801070)   /* interrupt flags (bit 0 = vblank) */
#define I_MASK  (*(volatile unsigned int*)0x1F801074)
#define DPCR    (*(volatile unsigned int*)0x1F8010F0)   /* DMA channel enables */
#define D2_MADR (*(volatile unsigned int*)0x1F8010A0)   /* DMA 2 (GPU): start address */
#define D2_BCR  (*(volatile unsigned int*)0x1F8010A4)
#define D2_CHCR (*(volatile unsigned int*)0x1F8010A8)

/* ── VRAM layout (1024x512, 16 bits per pixel) ──
     (0,0)   320x240  frame buffer 0
     (0,240) 320x240  frame buffer 1
     (320,0) 256x256  texture page: 16 cells of 64x64, one per texture slot
     (576,0) 64x64    font atlas (8x8 cells, ASCII 32..95)                      */
#define TEXPAGE_X 320
#define FONT_X    576
#define TPAGE_TEX  (5u | (2u << 7))     /* x=5*64, 15-bit direct colour */
#define TPAGE_FONT (9u | (2u << 7))

/* ── HARDWARE IDIOM: ordering table + packet buffer (the painter sort; one DMA sends it) ── */
#define OT_LEN     2048                 /* depth buckets: 16 per world unit */
#define PRIM_WORDS 60000
static unsigned int ot[OT_LEN];
static unsigned int prim_buf[PRIM_WORDS];
static unsigned int *prim_ptr;
static unsigned int *bg_tail, *hud_tail;   /* in-order chains behind / in front of the 3D */
static int in_frame, back;                 /* back = buffer being drawn (0/1) */

#define ADDR24(p) (((unsigned int)(p)) & 0x00FFFFFFu)

static void frame_begin(void)
{
    int i;
    if (in_frame) return;
    in_frame = 1;
    /* empty table: every bucket points at the next NEARER one; bucket 0 ends the list */
    ot[0] = 0x00FFFFFFu;
    for (i = 1; i < OT_LEN; i++) ot[i] = ADDR24(&ot[i - 1]);
    prim_ptr = prim_buf;
    bg_tail = &ot[OT_LEN - 1];
    hud_tail = &ot[0];
}

/* a packet = [tag: word count << 24 | address of next packet] + its GP0 words */
static unsigned int *prim_new(int words)
{
    unsigned int *p = prim_ptr;
    if (!in_frame) frame_begin();
    if (p + words + 1 > prim_buf + PRIM_WORDS) return 0;   /* buffer full: drop */
    prim_ptr = p + words + 1;
    return p;
}
/* depth-sorted insert: newest packet goes to the head of its bucket */
static unsigned int *prim_sorted(int words, int bucket)
{
    unsigned int *p = prim_new(words);
    if (!p) return 0;
    if (bucket < 1) bucket = 1;
    if (bucket > OT_LEN - 2) bucket = OT_LEN - 2;
    p[0] = ((unsigned int)words << 24) | (ot[bucket] & 0x00FFFFFFu);
    ot[bucket] = ADDR24(p);
    return p + 1;
}
/* in-order insert after a chain's tail (background and HUD keep call order) */
static unsigned int *prim_chain(int words, unsigned int **tail)
{
    unsigned int *p = prim_new(words), *t;
    if (!p) return 0;
    t = *tail;
    p[0] = ((unsigned int)words << 24) | (*t & 0x00FFFFFFu);
    *t = (*t & 0xFF000000u) | ADDR24(p);
    *tail = p;
    return p + 1;
}

/* ── VRAM upload (GP0 0xA0): w*h 16-bit pixels sent two per word ── */
static void vram_begin(int x, int y, int w, int h)
{
    GP0 = 0x01000000u;                                /* flush the texture cache */
    GP0 = 0xA0000000u;
    GP0 = ((unsigned)y << 16) | (unsigned)x;
    GP0 = ((unsigned)h << 16) | (unsigned)w;
}

/* ── built-in font: 5x7 glyphs for ASCII 32..95 (lowercase prints as uppercase) ── */
static const unsigned char FONT[64][7] = {
 {0,0,0,0,0,0,0},{4,4,4,4,4,0,4},{10,10,0,0,0,0,0},{10,10,31,10,31,10,10},
 {4,15,20,14,5,30,4},{24,25,2,4,8,19,3},{12,18,20,8,21,18,13},{4,4,0,0,0,0,0},
 {2,4,8,8,8,4,2},{8,4,2,2,2,4,8},{0,4,21,14,21,4,0},{0,4,4,31,4,4,0},
 {0,0,0,0,12,4,8},{0,0,0,31,0,0,0},{0,0,0,0,0,12,12},{0,1,2,4,8,16,0},
 {14,17,19,21,25,17,14},{4,12,4,4,4,4,14},{14,17,1,2,4,8,31},{31,2,4,2,1,17,14},
 {2,6,10,18,31,2,2},{31,16,30,1,1,17,14},{6,8,16,30,17,17,14},{31,1,2,4,8,8,8},
 {14,17,17,14,17,17,14},{14,17,17,15,1,2,12},{0,12,12,0,12,12,0},{0,12,12,0,12,4,8},
 {2,4,8,16,8,4,2},{0,0,31,0,31,0,0},{8,4,2,1,2,4,8},{14,17,1,2,4,0,4},
 {14,17,1,13,21,21,14},{14,17,17,17,31,17,17},{30,17,17,30,17,17,30},{14,17,16,16,16,17,14},
 {28,18,17,17,17,18,28},{31,16,16,30,16,16,31},{31,16,16,30,16,16,16},{14,17,16,23,17,17,15},
 {17,17,17,31,17,17,17},{14,4,4,4,4,4,14},{7,2,2,2,2,18,12},{17,18,20,24,20,18,17},
 {16,16,16,16,16,16,31},{17,27,21,21,17,17,17},{17,17,25,21,19,17,17},{14,17,17,17,17,17,14},
 {30,17,17,30,16,16,16},{14,17,17,17,21,18,13},{30,17,17,30,20,18,17},{15,16,16,14,1,1,30},
 {31,4,4,4,4,4,4},{17,17,17,17,17,17,14},{17,17,17,17,17,10,4},{17,17,17,21,21,21,10},
 {17,17,10,4,10,17,17},{17,17,17,10,4,4,4},{31,1,2,4,8,16,31},{14,8,8,8,8,8,14},
 {0,16,8,4,2,1,0},{14,2,2,2,2,2,14},{4,10,17,0,0,0,0},{0,0,0,0,0,0,31} };

static int font_pixel(int x, int y)
{
    int row = y & 7, col = x & 7;
    if (row > 6 || col < 1 || col > 5) return 0;
    return (FONT[(y >> 3) * 8 + (x >> 3)][row] >> (5 - col)) & 1;
}
static void font_upload(void)
{
    int x, y;
    vram_begin(FONT_X, 0, 64, 64);
    for (y = 0; y < 64; y++)
        for (x = 0; x < 64; x += 2)
            GP0 = (font_pixel(x, y) ? 0xFFFFu : 0) | (font_pixel(x + 1, y) ? 0xFFFF0000u : 0);
}

/* GTE control registers (ctc2): the rotation matrix is five words of packed
   4.12 fixed-point pairs; 24/25 = screen centre (16.16), 26 = projection distance. */
#define GTE_CTL(reg, val) __asm__ volatile("ctc2 %0, $" #reg "\n\tnop" : : "r"((unsigned int)(val)))
#define PACK(lo, hi) (((unsigned)(hi) << 16) | ((unsigned)(lo) & 0xFFFFu))

#define FOCAL 220                       /* focal length in pixels (projection plane distance) */

/* ── HARDWARE IDIOM: GPU bring-up, GTE enable, DMA submit, vertical-blank wait, buffer flip ── */
static void light_default(void);
void psx_init(void)
{
    I_MASK = 0;                            /* we poll the vblank flag; no interrupt handler */
    /* switch the GTE on (status register bit 30 = coprocessor 2 usable), then give
       it the projection: screen centre and the distance to the projection plane */
    __asm__ volatile("mfc0 $8, $12\n\tlui $9, 0x4000\n\tor $8, $8, $9\n\tmtc0 $8, $12\n\tnop\n\tnop" : : : "$8", "$9");
    GTE_CTL(5, 0); GTE_CTL(6, 0); GTE_CTL(7, 0);            /* translation: none (eye-relative input) */
    GTE_CTL(24, (SCREEN_W / 2) << 16); GTE_CTL(25, (SCREEN_H / 2) << 16);
    GTE_CTL(26, FOCAL);
    GP1 = 0x00000000u;                     /* reset */
    GP1 = 0x08000001u;                     /* display mode 320x240 NTSC 15bpp */
    GP1 = 0x06000000u | (0x260u | ((0x260u + 320u*8u) << 12));   /* horizontal range */
    GP1 = 0x07000000u | (16u | ((16u + 240u) << 10));            /* vertical range */
    GP1 = 0x05000000u;                     /* display start (0,0) */
    GP1 = 0x04000002u;                     /* DMA direction: CPU to GP0 */
    DPCR |= 0x00000800u;                   /* enable DMA channel 2 (GPU) */
    /* clear all of VRAM once so neither buffer shows garbage */
    GP0 = 0x02000000u; GP0 = 0; GP0 = (512u << 16) | 1023u;
    font_upload();
    GP1 = 0x03000000u;                     /* display on */
    back = 1; in_frame = 0;
    psx_camera(0, 0, 0, 0, 0);
    psx_model(0, 0, 0, 0);
    psx_cull(1); psx_blend(0); psx_layer(LAYER_OBJECT);
    psx_fog(0, 0, 0);
    light_default();
}

unsigned int psx_frame;                 /* frames presented so far */
void psx_vsync(void)
{
    unsigned int by = back ? 240u : 0u;
    if (!in_frame) frame_begin();
    /* drawing environment for the back buffer: dither on, clip + offset to it */
    GP0 = 0xE1000000u | 0x200u | TPAGE_TEX;
    GP0 = 0xE3000000u | (by << 10);
    GP0 = 0xE4000000u | 319u | ((by + 239u) << 10);
    GP0 = 0xE5000000u | (by << 11);
    /* send the ordering table: DMA 2, linked-list mode, starting at the FAR end */
    D2_MADR = ADDR24(&ot[OT_LEN - 1]);
    D2_BCR = 0;
    D2_CHCR = 0x01000401u;
    while (D2_CHCR & 0x01000000u) { }
    /* wait for vertical blank, then show the buffer we just drew. Like most PS1 3D
       games this runs at 30 frames a second: two vertical blanks per frame (the
       flag is still set from the first one if drawing took longer than a blank). */
    while (!(I_STAT & 1u)) { }
    I_STAT = ~1u;
    while (!(I_STAT & 1u)) { }
    I_STAT = ~1u;
    GP1 = 0x05000000u | (by << 10);
    back ^= 1;
    in_frame = 0;
    psx_frame++;
}

/* ── background layer ── */
void psx_clear(color c)
{
    unsigned int *p, by;
    in_frame = 0; frame_begin();
    by = back ? 240u : 0u;
    p = prim_chain(3, &bg_tail);
    if (!p) return;
    p[0] = 0x02000000u | (c & 0x00FFFFFFu);    /* fill: absolute VRAM coords */
    p[1] = by << 16;
    p[2] = (240u << 16) | 320u;
}

#define XY(x,y) ((((unsigned)(y) & 0xFFFFu) << 16) | ((unsigned)(x) & 0xFFFFu))

static void grad_rect(unsigned int **tail, int x, int y, int w, int h, color top, color bottom, int blend)
{
    unsigned int *p = prim_chain(8, tail);
    if (!p) return;
    p[0] = (blend ? 0x3A000000u : 0x38000000u) | (top & 0xFFFFFFu);   /* Gouraud quad */
    p[1] = XY(x, y);
    p[2] = top & 0xFFFFFFu;    p[3] = XY(x + w, y);
    p[4] = bottom & 0xFFFFFFu; p[5] = XY(x, y + h);
    p[6] = bottom & 0xFFFFFFu; p[7] = XY(x + w, y + h);
}
void psx_backdrop(int y0, int y1, color top, color bottom)
{
    if (y0 < 0) y0 = 0;
    if (y1 > SCREEN_H) y1 = SCREEN_H;
    if (y1 <= y0) return;
    grad_rect(&bg_tail, 0, y0, SCREEN_W, y1 - y0, top, bottom, 0);
}

/* ── HUD layer ── */
void psx_rect(int x, int y, int w, int h, color c)
{
    unsigned int *p = prim_chain(3, &hud_tail);
    if (!p) return;
    p[0] = 0x60000000u | (c & 0xFFFFFFu);      /* variable-size rectangle */
    p[1] = XY(x, y);
    p[2] = XY(w, h);
}
void psx_grect(int x, int y, int w, int h, color top, color bottom)
{ grad_rect(&hud_tail, x, y, w, h, top, bottom, 0); }
void psx_panel(int x, int y, int w, int h, color c)
{
    unsigned int *p = prim_chain(1, &hud_tail);
    if (p) p[0] = 0xE1000000u | 0x200u | TPAGE_TEX;   /* blend mode 0: half back + half front */
    grad_rect(&hud_tail, x, y, w, h, c, c, 1);
}
void psx_tri2d(int x0,int y0,int x1,int y1,int x2,int y2,color c)
{
    unsigned int *p = prim_chain(4, &hud_tail);
    if (!p) return;
    p[0] = 0x20000000u | (c & 0xFFFFFFu);
    p[1] = XY(x0, y0); p[2] = XY(x1, y1); p[3] = XY(x2, y2);
}

static void glyph(int x, int y, int s, int ch, color c)
{
    unsigned int *p, u, v;
    if (ch >= 'a' && ch <= 'z') ch -= 32;
    if (ch <= 32 || ch > 95) return;
    ch -= 32;
    u = (unsigned)(ch & 7) * 8; v = (unsigned)(ch >> 3) * 8;
    p = prim_chain(9, &hud_tail);
    if (!p) return;
    /* textured quad; the colour multiplies the white glyph (128 = full) */
    p[0] = 0x2C000000u | ((c >> 1) & 0x7F7F7Fu);
    p[1] = XY(x, y);                 p[2] = u | (v << 8);
    p[3] = XY(x + 8 * s, y);         p[4] = (u + 8) | (v << 8) | (TPAGE_FONT << 16);
    p[5] = XY(x, y + 8 * s);         p[6] = u | ((v + 8) << 8);
    p[7] = XY(x + 8 * s, y + 8 * s); p[8] = (u + 8) | ((v + 8) << 8);
}
void psx_text_big(int x, int y, int scale, const char *s, color c)
{
    int i;
    for (i = 0; s[i]; i++) glyph(x + i * 6 * scale + scale, y + scale, scale, s[i], RGB(0, 0, 0));
    for (i = 0; s[i]; i++) glyph(x + i * 6 * scale, y, scale, s[i], c);
}
void psx_text(int x, int y, const char *s, color c) { psx_text_big(x, y, 1, s, c); }
int psx_text_width(const char *s) { int n = 0; while (s[n]) n++; return n * 6; }
void psx_number(int x, int y, unsigned int value, color c)
{
    char buf[12]; int n = 11;
    buf[n] = 0;
    do { buf[--n] = (char)('0' + value % 10); value /= 10; } while (value && n > 0);
    psx_text(x, y, buf + n, c);
}

/* ── HARDWARE IDIOM: pad read over the serial port (SIO0) ── */
/* read controller port 1 the way the
   hardware does it: select the pad, exchange 5 bytes, buttons come back active-LOW. */
#define SIO_DATA (*(volatile unsigned char*)0x1F801040)
#define SIO_STAT (*(volatile unsigned short*)0x1F801044)
#define SIO_MODE (*(volatile unsigned short*)0x1F801048)
#define SIO_CTRL (*(volatile unsigned short*)0x1F80104A)
#define SIO_BAUD (*(volatile unsigned short*)0x1F80104E)

/* exchange one byte; -1 on timeout. Each byte is followed by an ACK pulse from
   the pad (STAT bit 7) which must be seen before the next byte is sent. */
static int sio_xfer(int out)
{
    int t, r;
    for (t = 20000; t && !(SIO_STAT & 0x1); t--) { }   /* TX ready */
    SIO_DATA = (unsigned char)out;
    for (t = 20000; t && !(SIO_STAT & 0x2); t--) { }   /* RX has a byte */
    if (!t) return -1;
    r = SIO_DATA;
    for (t = 400; t && !(SIO_STAT & 0x80); t--) { }    /* ACK (absent after the last byte) */
    return r;
}

unsigned int psx_pad(void)
{
    int id, b0, b1; volatile int t;
    SIO_CTRL = 0x0040;                       /* reset the port */
    SIO_MODE = 0x000D; SIO_BAUD = 0x0088;    /* 8 bits, no parity, 250 kbit/s */
    SIO_CTRL = 0x0003;                       /* TX enable + select pad port 1 */
    t = SIO_DATA;                            /* flush the receive buffer */
    for (t = 0; t < 300; t++) { }
    sio_xfer(0x01);                          /* address the controller */
    id = sio_xfer(0x42);                     /* 0x42 = read buttons; reply = pad type */
    sio_xfer(0x00);                          /* 0x5A */
    b0 = sio_xfer(0x00);                     /* buttons low byte (active-low) */
    b1 = sio_xfer(0x00);                     /* buttons high byte */
    SIO_CTRL = 0;                            /* deselect */
    if (id < 0 || id == 0xFF || b0 < 0 || b1 < 0) return 0;   /* no pad */
    return (~((unsigned int)b0 | ((unsigned int)b1 << 8))) & 0xFFFF;
}
int psx_pressed(unsigned int mask) { return (psx_pad() & mask) ? 1 : 0; }

/* ── GAME LOGIC (clay): maths helpers - trig table, square root, colour blend (plain C) ── */
/* trig: quarter-wave table, binary angle (FIX(256) = one turn) */
static const short SINTAB[65] = {
0,804,1608,2410,3212,4011,4808,5602,6393,7179,7962,8739,9512,10278,11039,11793,
12539,13279,14010,14732,15446,16151,16846,17530,18204,18868,19519,20159,20787,21403,
22005,22594,23170,23731,24279,24811,25329,25832,26319,26790,27245,27683,28105,28510,
28898,29268,29621,29956,30273,30571,30852,31113,31356,31580,31785,31971,32137,32285,
32412,32521,32609,32678,32728,32757,32767 };
static fix sin_lut(int idx) { /* idx 0..255 → 16.16 sine */
    int q = (idx >> 6) & 3, p = idx & 63; int v;
    if (q == 0) v = SINTAB[p];
    else if (q == 1) v = SINTAB[64 - p];
    else if (q == 2) v = -SINTAB[p];
    else v = -SINTAB[64 - p];
    return (fix)v * 2;
}
/* linear interpolation between table entries keeps slow rotations smooth */
fix psx_sin(fix a)
{
    int i = (a >> 16) & 255; fix f = a & 0xFFFF;
    fix s0 = sin_lut(i), s1 = sin_lut((i + 1) & 255);
    return s0 + FMUL(s1 - s0, f);
}
fix psx_cos(fix a) { return psx_sin(a + FIX(64)); }

static unsigned int isqrt32(unsigned int v)
{
    unsigned int r = 0, b = 1u << 30;
    while (b > v) b >>= 2;
    while (b) { if (v >= r + b) { v -= r + b; r = (r >> 1) + b; } else r >>= 1; b >>= 2; }
    return r;
}

/* ── colour helpers ── */
#define CR(c) ((int)((c) & 255))
#define CG(c) ((int)(((c) >> 8) & 255))
#define CB(c) ((int)(((c) >> 16) & 255))
color psx_mix(color a, color b, int t)
{
    int r = CR(a) + (((CR(b) - CR(a)) * t) >> 8);
    int g = CG(a) + (((CG(b) - CG(a)) * t) >> 8);
    int bl = CB(a) + (((CB(b) - CB(a)) * t) >> 8);
    return RGB(r, g, bl);
}

/* ── HARDWARE IDIOM: 3D state, the GTE rotation matrix, fog and the surface layers ── */
static fix cam_x, cam_y, cam_z, cam_cy, cam_sy, cam_cp, cam_sp;
static fix mdl_x, mdl_y, mdl_z, mdl_cy, mdl_sy;
static fix light_x, light_y, light_z; static int light_amb;
static color fog_col; static fix fog_near, fog_far, fog_scale; static int fog_on;
static int cull_on, blend_on; static fix layer_bias;
static fix far_z;
static int mdl_ident;                       /* model yaw is 0: skip the rotation */
static int fog_near8, fog_far8, far_z8, fog_k;   /* fog in the GTE depth unit (1/256) */
static unsigned char fog_rgb[TEX_SLOTS + 1][3];  /* fog target: [0] flat colour, [1+t] texture t */
static unsigned char tex_avg[TEX_SLOTS][3];
static void fog_targets(void);

void psx_camera(fix ex, fix ey, fix ez, fix yaw, fix pitch)
{
    int cy, sy, cp, sp;
    cam_x = ex; cam_y = ey; cam_z = ez;
    cam_cy = psx_cos(yaw); cam_sy = psx_sin(yaw);
    cam_cp = psx_cos(pitch); cam_sp = psx_sin(pitch);
    /* the same yaw-then-pitch rotation as to_cam(), as a 3x3 matrix for the GTE.
       Row 2 is negated because screen y grows downward. */
    cy = cam_cy >> 4; sy = cam_sy >> 4; cp = cam_cp >> 4; sp = cam_sp >> 4;
    GTE_CTL(0, PACK(cy, 0));                               /* R11 R12 */
    GTE_CTL(1, PACK(-sy, (sy * sp) >> 12));                /* R13 R21 */
    GTE_CTL(2, PACK(-cp, (cy * sp) >> 12));                /* R22 R23 */
    GTE_CTL(3, PACK((sy * cp) >> 12, sp));                 /* R31 R32 */
    GTE_CTL(4, (cy * cp) >> 12);                           /* R33 */
}
void psx_model(fix tx, fix ty, fix tz, fix yaw)
{
    mdl_x = tx; mdl_y = ty; mdl_z = tz;
    mdl_cy = psx_cos(yaw); mdl_sy = psx_sin(yaw);
    mdl_ident = (mdl_sy == 0 && mdl_cy > 0);
}
void psx_light(fix dx, fix dy, fix dz, int ambient)
{
    /* normalise (work in 1/256 units so the squares fit 32 bits) */
    int x = dx >> 8, y = dy >> 8, z = dz >> 8;
    unsigned int len = isqrt32((unsigned)(x * x + y * y + z * z));
    if (!len) { len = 1; y = 1; }
    light_x = (x << 16) / (int)len; light_y = (y << 16) / (int)len; light_z = (z << 16) / (int)len;
    light_amb = ambient;
}
static void light_default(void) { psx_light(FIXF(-0.4f), FIX(1), FIXF(-0.5f), 110); }
void psx_fog(color c, fix near, fix far)
{
    fog_col = c; fog_near = near; fog_far = far;
    fog_on = far > near;
    far_z = fog_on ? far : FIX(120);
    fog_scale = fog_on ? (fix)(((long long)256 << 32) / (far - near)) : 0;   /* 0..256 per unit, 16.16 */
    fog_near8 = near >> 8; fog_far8 = far >> 8; far_z8 = far_z >> 8;
    fog_k = fog_on ? (256 << 16) / (fog_far8 - fog_near8 + 1) : 0;
    fog_targets();
}
/* what each kind of polygon fades to. A flat polygon fades to the fog colour. A
   textured one is texel x vertex colour / 128, so it fades to the vertex colour
   that turns the texture average into the fog colour. */
static void fog_targets(void)
{
    int t, k;
    fog_rgb[0][0] = (unsigned char)CR(fog_col); fog_rgb[0][1] = (unsigned char)CG(fog_col);
    fog_rgb[0][2] = (unsigned char)CB(fog_col);
    for (t = 0; t < TEX_SLOTS; t++)
        for (k = 0; k < 3; k++) {
            int v = (int)((fog_col >> (8 * k)) & 255) * 128 / (tex_avg[t][k] + 1);
            fog_rgb[t + 1][k] = (unsigned char)(v > 255 ? 255 : v);
        }
}
void psx_cull(int on) { cull_on = on; }
void psx_blend(int on) { blend_on = on; }
void psx_layer(int layer)
{
    /* the ordering table sorts by distance, so surfaces are pushed BACK by a few
       world units: the ground furthest, things painted on it a little less */
    layer_bias = layer == LAYER_GROUND ? FIX(6) : layer == LAYER_DECAL ? FIX(3) :
                 layer == LAYER_SHADOW ? FIXF(0.3f) : 0;
}

int psx_horizon(void)
{
    /* a point far away at eye height projects to 120 + focal * tan(pitch) */
    if (cam_cp < FIXF(0.05f)) return cam_sp > 0 ? SCREEN_H : 0;
    return SCREEN_H / 2 + F2I(FDIV(cam_sp, cam_cp) * 220);
}

color psx_lit(color c, fix nx, fix ny, fix nz)
{
    /* rotate the normal by the model yaw, then N.L */
    fix wx = FMUL(nx, mdl_cy) + FMUL(nz, mdl_sy);
    fix wz = -FMUL(nx, mdl_sy) + FMUL(nz, mdl_cy);
    fix d = FMUL(wx, light_x) + FMUL(ny, light_y) + FMUL(wz, light_z);
    int k;
    if (d < 0) d = 0;
    k = light_amb + (((256 - light_amb) * (d >> 8)) >> 8);       /* 0..256 */
    return RGB((CR(c) * k) >> 8, (CG(c) * k) >> 8, (CB(c) * k) >> 8);
}

/* ── the vertex pipeline ── */
typedef struct { fix x, y, z; int r, g, b, u, v; } PV;   /* camera space + attributes */

static void to_cam(const Vec3 *v, PV *o)
{
    /* model: yaw around Y, then translate */
    fix mx = FMUL(v->x, mdl_cy) + FMUL(v->z, mdl_sy);
    fix mz = -FMUL(v->x, mdl_sy) + FMUL(v->z, mdl_cy);
    /* world, relative to the eye */
    fix rx = mx + mdl_x - cam_x, ry = v->y + mdl_y - cam_y, rz = mz + mdl_z - cam_z;
    /* camera yaw, then pitch */
    fix cx = FMUL(rx, cam_cy) - FMUL(rz, cam_sy);
    fix cz = FMUL(rx, cam_sy) + FMUL(rz, cam_cy);
    o->x = cx;
    o->y = FMUL(ry, cam_cp) - FMUL(cz, cam_sp);
    o->z = FMUL(ry, cam_sp) + FMUL(cz, cam_cp);
}

#define NEAR  FIXF(0.3f)
/* view frustum half-slopes: the screen edge, and a wider guard band (the GPU drops
   any polygon wider than 1023 or taller than 511 pixels, so we clip before that). */
#define KX  FIXF(0.74f)
#define KY  FIXF(0.56f)
#define KGX FIXF(2.20f)
#define KGY FIXF(1.10f)

static fix plane_dist(const PV *p, int plane)
{
    switch (plane) {
    case 0:  return p->z - NEAR;
    case 1:  return p->x + FMUL(p->z, KGX);
    case 2:  return FMUL(p->z, KGX) - p->x;
    case 3:  return p->y + FMUL(p->z, KGY);
    default: return FMUL(p->z, KGY) - p->y;
    }
}

/* Sutherland-Hodgman: clip a convex polygon against one frustum plane */
static int clip_plane(const PV *in, int n, PV *out, int plane)
{
    int i, m = 0;
    for (i = 0; i < n; i++) {
        const PV *a = &in[i], *b = &in[(i + 1) % n];
        fix da = plane_dist(a, plane), db = plane_dist(b, plane);
        if (da >= 0) out[m++] = *a;
        if ((da >= 0) != (db >= 0)) {
            fix t = FDIV(da, da - db);
            PV *o = &out[m++];
            o->x = a->x + FMUL(b->x - a->x, t);
            o->y = a->y + FMUL(b->y - a->y, t);
            o->z = a->z + FMUL(b->z - a->z, t);
            o->r = a->r + (((b->r - a->r) * (t >> 4)) >> 12);
            o->g = a->g + (((b->g - a->g) * (t >> 4)) >> 12);
            o->b = a->b + (((b->b - a->b) * (t >> 4)) >> 12);
            o->u = a->u + (((b->u - a->u) * (t >> 4)) >> 12);
            o->v = a->v + (((b->v - a->v) * (t >> 4)) >> 12);
        }
    }
    return m;
}


static void draw_poly(PV *v, int n, int tex)
{
    PV tmp[2][10]; PV *p = v;
    int i, and_code = 0x1F, clip_code = 0, bucket, sx[10], sy[10];
    unsigned int col[10];
    fix zsum = 0, zmin = 0x7FFFFFFF;

    for (i = 0; i < n; i++) {
        int c = 0, g = 0;
        fix kx = FMUL(v[i].z, KX), ky = FMUL(v[i].z, KY);
        fix gx = FMUL(v[i].z, KGX), gy = FMUL(v[i].z, KGY);
        if (v[i].z < NEAR) { c |= 1; g |= 1; }
        if (v[i].x < -kx) c |= 2;
        if (v[i].x > kx) c |= 4;
        if (v[i].y < -ky) c |= 8;
        if (v[i].y > ky) c |= 16;
        if (v[i].x < -gx) g |= 2;
        if (v[i].x > gx) g |= 4;
        if (v[i].y < -gy) g |= 8;
        if (v[i].y > gy) g |= 16;
        and_code &= c; clip_code |= g;
        zsum += v[i].z;
        if (v[i].z < zmin) zmin = v[i].z;
    }
    if (and_code) return;                    /* wholly off one side of the screen */
    if (zmin > far_z) return;                /* wholly beyond the far distance */

    if (cull_on) {
        /* face normal (camera space) dotted with the eye-to-polygon vector */
        long long ex1 = v[1].x - v[0].x, ey1 = v[1].y - v[0].y, ez1 = v[1].z - v[0].z;
        long long ex2 = v[2].x - v[0].x, ey2 = v[2].y - v[0].y, ez2 = v[2].z - v[0].z;
        long long nx = (ey1 * ez2 - ez1 * ey2) >> 18;
        long long ny = (ez1 * ex2 - ex1 * ez2) >> 18;
        long long nz = (ex1 * ey2 - ey1 * ex2) >> 18;
        if (nx * v[0].x + ny * v[0].y + nz * v[0].z >= 0) return;
    }

    bucket = (zsum / n + layer_bias) >> 12;

    if (clip_code) {
        int plane, src = 0;
        for (plane = 0; plane < 5; plane++) {
            if (!(clip_code & (1 << plane))) continue;
            n = clip_plane(p, n, tmp[src], plane);
            if (n < 3) return;
            p = tmp[src]; src ^= 1;
        }
    }

    for (i = 0; i < n; i++) {
        fix iz = (1 << 28) / (p[i].z >> 4);          /* 1/z in 16.16 */
        int r = p[i].r, g = p[i].g, b = p[i].b;
        sx[i] = SCREEN_W / 2 + ((FMUL(p[i].x, iz) * FOCAL) >> 16);
        sy[i] = SCREEN_H / 2 - ((FMUL(p[i].y, iz) * FOCAL) >> 16);
        if (fog_on && p[i].z > fog_near) {
            int t = FMUL(p[i].z - fog_near, fog_scale) >> 16;
            int fr = fog_rgb[tex + 1][0], fg = fog_rgb[tex + 1][1], fb = fog_rgb[tex + 1][2];
            if (t > 256) t = 256;
            r += ((fr - r) * t) >> 8; g += ((fg - g) * t) >> 8; b += ((fb - b) * t) >> 8;
        }
        r = r < 0 ? 0 : r > 255 ? 255 : r;
        g = g < 0 ? 0 : g > 255 ? 255 : g;
        b = b < 0 ? 0 : b > 255 ? 255 : b;
        col[i] = RGB(r, g, b);
    }

    if (tex < 0) {
        if (n == 4) {
            /* GP0 0x38: Gouraud quad. Quads are sent in strip order: a, b, d, c. */
            unsigned int *q = prim_sorted(8, bucket);
            if (!q) return;
            q[0] = (blend_on ? 0x3A000000u : 0x38000000u) | col[0];
            q[1] = XY(sx[0], sy[0]);
            q[2] = col[1]; q[3] = XY(sx[1], sy[1]);
            q[4] = col[3]; q[5] = XY(sx[3], sy[3]);
            q[6] = col[2]; q[7] = XY(sx[2], sy[2]);
        } else {
            for (i = 1; i + 1 < n; i++) {
                /* GP0 0x30: Gouraud triangle */
                unsigned int *q = prim_sorted(6, bucket);
                if (!q) return;
                q[0] = (blend_on ? 0x32000000u : 0x30000000u) | col[0];
                q[1] = XY(sx[0], sy[0]);
                q[2] = col[i];     q[3] = XY(sx[i], sy[i]);
                q[4] = col[i + 1]; q[5] = XY(sx[i + 1], sy[i + 1]);
            }
        }
    } else {
        unsigned int ub = (unsigned)(tex & 3) * 64, vb = (unsigned)(tex >> 2) * 64, uv[10];
        for (i = 0; i < n; i++)
            uv[i] = (ub + (unsigned)((p[i].u + 8) >> 4)) | ((vb + (unsigned)((p[i].v + 8) >> 4)) << 8);
        if (n == 4) {
            /* GP0 0x3C: Gouraud-shaded textured quad (colour x texel, 128 = 1.0) */
            unsigned int *q = prim_sorted(12, bucket);
            if (!q) return;
            q[0] = (blend_on ? 0x3E000000u : 0x3C000000u) | col[0];
            q[1] = XY(sx[0], sy[0]); q[2] = uv[0];
            q[3] = col[1]; q[4] = XY(sx[1], sy[1]); q[5] = uv[1] | (TPAGE_TEX << 16);
            q[6] = col[3]; q[7] = XY(sx[3], sy[3]); q[8] = uv[3];
            q[9] = col[2]; q[10] = XY(sx[2], sy[2]); q[11] = uv[2];
        } else {
            for (i = 1; i + 1 < n; i++) {
                /* GP0 0x34: Gouraud-shaded textured triangle */
                unsigned int *q = prim_sorted(9, bucket);
                if (!q) return;
                q[0] = (blend_on ? 0x36000000u : 0x34000000u) | col[0];
                q[1] = XY(sx[0], sy[0]); q[2] = uv[0];
                q[3] = col[i]; q[4] = XY(sx[i], sy[i]); q[5] = uv[i] | (TPAGE_TEX << 16);
                q[6] = col[i + 1]; q[7] = XY(sx[i + 1], sy[i + 1]); q[8] = uv[i + 1];
            }
        }
    }
}

static void set_col(PV *p, color c) { p->r = CR(c); p->g = CG(c); p->b = CB(c); p->u = 0; p->v = 0; }
#define TEXMAX (TEX_SIZE << 4)          /* texture coords are kept in 1/16 texels */

/* the software path: full 16.16 precision, clips against the frustum. Used only
   for the few polygons the GTE cannot handle (crossing the near plane, or too
   big for the GPU after projection). */
static void slow_poly(const Vec3 *v, const color *c, int n, int tex)
{
    PV p[4]; int i;
    for (i = 0; i < n; i++) { to_cam(&v[i], &p[i]); set_col(&p[i], c[i]); }
    if (tex >= 0) { p[1].u = TEXMAX; p[2].u = TEXMAX; p[2].v = TEXMAX; p[3].v = TEXMAX; }
    draw_poly(p, n, tex);
}

/* ── HARDWARE IDIOM: the GTE fast path (RTPS) with the clipping software path as fallback ── */
/*
   The GTE (coprocessor 2) is the PS1 3D math chip: load a rotation matrix once,
   then RTPS rotates one 16-bit vertex and perspective-projects it in ~15 cycles
   (the same work in C costs hundreds). We subtract the eye on the CPU, hand the
   GTE the camera-relative vertex in 1/256 units, and read back screen x/y and
   depth. FLAG bit 31 reports anything that saturated (behind the eye, off the
   coordinate range): those polygons take the software path instead. */
typedef struct { int x, y, z; } SV;     /* screen x, y + depth in 1/256 units */

#define GTE_RTPS ".word 0x4A180001"     /* cop2 command: rotate, translate, perspective (1 vertex) */

static int gte_xform(const Vec3 *v, int n, SV *o)
{
    int i; unsigned int flags = 0;
    for (i = 0; i < n; i++) {
        fix mx = v[i].x, mz = v[i].z;
        int rx, ry, rz; unsigned int xy, fl;
        if (!mdl_ident) {
            mx = FMUL(v[i].x, mdl_cy) + FMUL(v[i].z, mdl_sy);
            mz = -FMUL(v[i].x, mdl_sy) + FMUL(v[i].z, mdl_cy);
        }
        rx = (mx + mdl_x - cam_x) >> 8;
        ry = (v[i].y + mdl_y - cam_y) >> 8;
        rz = (mz + mdl_z - cam_z) >> 8;
        /* must fit the GTE 16-bit vertex (about 127 units from the eye) */
        if ((unsigned)(rx + 32000) > 64000u || (unsigned)(ry + 32000) > 64000u ||
            (unsigned)(rz + 32000) > 64000u) return 1;
        xy = ((unsigned)ry << 16) | ((unsigned)rx & 0xFFFFu);
        __asm__ volatile("mtc2 %0, $0\n\tmtc2 %1, $1\n\tnop\n\tnop\n\t" GTE_RTPS : : "r"(xy), "r"(rz));
        __asm__ volatile("mfc2 %0, $14\n\tmfc2 %1, $19\n\tcfc2 %2, $31\n\tnop" : "=r"(xy), "=r"(rz), "=r"(fl));
        o[i].x = (short)(xy & 0xFFFFu); o[i].y = (short)(xy >> 16); o[i].z = rz;
        flags |= fl;
    }
    return (flags & 0x80000000u) ? 1 : 0;
}

/* emit an already-projected triangle or quad. Returns 0 if it is too large for
   the GPU (the caller then clips it on the software path), 1 when handled. */
static int emit_fast(const SV *s, const color *c, int n, int tex)
{
    int i, minx, maxx, miny, maxy, minz, zsum, bucket;
    unsigned int col[4];
    minx = maxx = s[0].x; miny = maxy = s[0].y; minz = zsum = s[0].z;
    for (i = 1; i < n; i++) {
        if (s[i].x < minx) minx = s[i].x;
        if (s[i].x > maxx) maxx = s[i].x;
        if (s[i].y < miny) miny = s[i].y;
        if (s[i].y > maxy) maxy = s[i].y;
        if (s[i].z < minz) minz = s[i].z;
        zsum += s[i].z;
    }
    if (maxx < 0 || minx >= SCREEN_W || maxy < 0 || miny >= SCREEN_H) return 1;   /* off screen */
    if (minz > far_z8) return 1;                                              /* beyond far */
    if (maxx - minx > 1023 || maxy - miny > 511) return 0;                    /* GPU size limit */
    if (cull_on && (s[1].x - s[0].x) * (s[2].y - s[0].y) - (s[2].x - s[0].x) * (s[1].y - s[0].y) <= 0)
        return 1;                                                             /* back face */
    /* average depth picks the ordering-table bucket (16 buckets per world unit) */
    bucket = ((n == 4 ? zsum >> 2 : (zsum * 85) >> 8) + (layer_bias >> 8)) >> 4;

    for (i = 0; i < n; i++) {
        if (fog_on && s[i].z > fog_near8) {
            int r = CR(c[i]), g = CG(c[i]), b = CB(c[i]), t = 256;
            int fr = fog_rgb[tex + 1][0], fg = fog_rgb[tex + 1][1], fb = fog_rgb[tex + 1][2];
            if (s[i].z < fog_far8) t = ((s[i].z - fog_near8) * fog_k) >> 16;
            r += ((fr - r) * t) >> 8; g += ((fg - g) * t) >> 8; b += ((fb - b) * t) >> 8;
            col[i] = RGB(r, g, b);
        } else col[i] = c[i] & 0xFFFFFFu;
    }

    if (tex < 0) {
        if (n == 4) {
            /* GP0 0x38: Gouraud quad. Quads are sent in strip order: a, b, d, c. */
            unsigned int *q = prim_sorted(8, bucket);
            if (!q) return 1;
            q[0] = (blend_on ? 0x3A000000u : 0x38000000u) | col[0];
            q[1] = XY(s[0].x, s[0].y);
            q[2] = col[1]; q[3] = XY(s[1].x, s[1].y);
            q[4] = col[3]; q[5] = XY(s[3].x, s[3].y);
            q[6] = col[2]; q[7] = XY(s[2].x, s[2].y);
        } else {
            /* GP0 0x30: Gouraud triangle */
            unsigned int *q = prim_sorted(6, bucket);
            if (!q) return 1;
            q[0] = (blend_on ? 0x32000000u : 0x30000000u) | col[0];
            q[1] = XY(s[0].x, s[0].y);
            q[2] = col[1]; q[3] = XY(s[1].x, s[1].y);
            q[4] = col[2]; q[5] = XY(s[2].x, s[2].y);
        }
    } else {
        /* GP0 0x3C: Gouraud-shaded textured quad (colour x texel, 128 = 1.0).
           Each vertex carries a texture coordinate; word 2 also names the CLUT
           (unused in 15-bit mode) and word 5 the texture page. */
        unsigned int ub = (unsigned)(tex & 3) * 64, vb = ((unsigned)(tex >> 2) * 64) << 8;
        unsigned int *q = prim_sorted(12, bucket);
        if (!q) return 1;
        q[0] = (blend_on ? 0x3E000000u : 0x3C000000u) | col[0];
        q[1] = XY(s[0].x, s[0].y); q[2] = ub | vb;
        q[3] = col[1]; q[4] = XY(s[1].x, s[1].y); q[5] = (ub + TEX_SIZE) | vb | (TPAGE_TEX << 16);
        q[6] = col[3]; q[7] = XY(s[3].x, s[3].y); q[8] = ub | (vb + (TEX_SIZE << 8));
        q[9] = col[2]; q[10] = XY(s[2].x, s[2].y); q[11] = (ub + TEX_SIZE) | (vb + (TEX_SIZE << 8));
    }
    return 1;
}

static void poly(const Vec3 *v, const color *c, int n, int tex)
{
    SV s[4];
    if (gte_xform(v, n, s) == 0 && emit_fast(s, c, n, tex)) return;
    slow_poly(v, c, n, tex);
}

void psx_gtri(Vec3 a, Vec3 b, Vec3 c, color ca, color cb, color cc)
{
    Vec3 v[3]; color col[3];
    v[0] = a; v[1] = b; v[2] = c; col[0] = ca; col[1] = cb; col[2] = cc;
    poly(v, col, 3, -1);
}
void psx_gquad(Vec3 a, Vec3 b, Vec3 c, Vec3 d, color ca, color cb, color cc, color cd)
{
    Vec3 v[4]; color col[4];
    v[0] = a; v[1] = b; v[2] = c; v[3] = d; col[0] = ca; col[1] = cb; col[2] = cc; col[3] = cd;
    poly(v, col, 4, -1);
}
void psx_tquad(int tex, Vec3 a, Vec3 b, Vec3 c, Vec3 d, color ca, color cb, color cc, color cd)
{
    Vec3 v[4]; color col[4];
    v[0] = a; v[1] = b; v[2] = c; v[3] = d; col[0] = ca; col[1] = cb; col[2] = cc; col[3] = cd;
    poly(v, col, 4, tex & (TEX_SLOTS - 1));
}
void psx_tri3d(Vec3 a, Vec3 b, Vec3 c, color col) { psx_gtri(a, b, c, col, col, col); }
void psx_quad3d(Vec3 a, Vec3 b, Vec3 c, Vec3 d, color col) { psx_gquad(a, b, c, d, col, col, col, col); }
void psx_tri3d_nc(Vec3 a, Vec3 b, Vec3 c, color col)
{ int k = cull_on; cull_on = 0; psx_gtri(a, b, c, col, col, col); cull_on = k; }
void psx_quad3d_nc(Vec3 a, Vec3 b, Vec3 c, Vec3 d, color col)
{ int k = cull_on; cull_on = 0; psx_gquad(a, b, c, d, col, col, col, col); cull_on = k; }

void psx_box(fix hx, fix hy, fix hz, color c)
{
    /* corner i: bit0 = +x, bit1 = +y, bit2 = +z */
    static const unsigned char FACE[6][4] = {
        {2,3,1,0},   /* front  (z-) */
        {7,6,4,5},   /* back   (z+) */
        {3,7,5,1},   /* right  (x+) */
        {6,2,0,4},   /* left   (x-) */
        {6,7,3,2},   /* top    (y+) */
        {0,1,5,4} }; /* bottom (y-) */
    static const signed char NORM[6][3] = { {0,0,-1},{0,0,1},{1,0,0},{-1,0,0},{0,1,0},{0,-1,0} };
    Vec3 cv[8], v[4]; SV cs[8], s[4]; color col[4]; int i, f, fast;
    for (i = 0; i < 8; i++) {
        cv[i].x = (i & 1) ? hx : -hx; cv[i].y = (i & 2) ? hy : -hy; cv[i].z = (i & 4) ? hz : -hz;
    }
    fast = gte_xform(cv, 8, cs) == 0;      /* 8 corners once, shared by the 6 faces */
    for (f = 0; f < 6; f++) {
        col[0] = col[1] = col[2] = col[3] = psx_lit(c, FIX(NORM[f][0]), FIX(NORM[f][1]), FIX(NORM[f][2]));
        if (fast) {
            for (i = 0; i < 4; i++) s[i] = cs[FACE[f][i]];
            if (emit_fast(s, col, 4, -1)) continue;
        }
        for (i = 0; i < 4; i++) v[i] = cv[FACE[f][i]];
        slow_poly(v, col, 4, -1);
    }
}

void psx_billboard(int tex, fix x, fix y, fix z, fix w, fix h, color c)
{
    /* the camera's right axis in world space is (cos yaw, 0, -sin yaw) */
    fix rx = FMUL(cam_cy, w >> 1), rz = -FMUL(cam_sy, w >> 1);
    fix sx = mdl_x, sy = mdl_y, sz = mdl_z, scy = mdl_cy, ssy = mdl_sy;
    int k = cull_on;
    Vec3 a, b, cc, d;
    a.x = x - rx; a.y = y + h; a.z = z - rz;
    b.x = x + rx; b.y = y + h; b.z = z + rz;
    cc.x = x + rx; cc.y = y; cc.z = z + rz;
    d.x = x - rx; d.y = y; d.z = z - rz;
    mdl_x = mdl_y = mdl_z = 0; mdl_cy = FIX(1); mdl_sy = 0; cull_on = 0;
    psx_tquad(tex, a, b, cc, d, c, c, c, c);
    mdl_x = sx; mdl_y = sy; mdl_z = sz; mdl_cy = scy; mdl_sy = ssy; cull_on = k;
}

/* ── textures ── */
void psx_texture(int slot, const texel *px)
{
    int x, y, n = 0; unsigned int sr = 0, sg = 0, sb = 0;
    slot &= TEX_SLOTS - 1;
    /* stored tiled 2x2 in a 64x64 cell, so a coordinate that lands exactly on the
       far edge (32) reads the wrapped texel instead of a neighbour texture */
    vram_begin(TEXPAGE_X + (slot & 3) * 64, (slot >> 2) * 64, 64, 64);
    for (y = 0; y < 64; y++)
        for (x = 0; x < 64; x += 2) {
            const texel *row = px + (y & 31) * TEX_SIZE;
            GP0 = (unsigned int)row[x & 31] | ((unsigned int)row[(x + 1) & 31] << 16);
        }
    for (y = 0; y < TEX_SIZE * TEX_SIZE; y++)
        if (px[y]) { sr += (px[y] & 31u) << 3; sg += ((px[y] >> 5) & 31u) << 3; sb += ((px[y] >> 10) & 31u) << 3; n++; }
    if (!n) n = 1;
    tex_avg[slot][0] = (unsigned char)(sr / n); tex_avg[slot][1] = (unsigned char)(sg / n);
    tex_avg[slot][2] = (unsigned char)(sb / n);
    fog_targets();
}

/* ── RNG (xorshift) ── */
static unsigned int rng_state = 0x12345678u;
void psx_srand(unsigned int s) { rng_state = s ? s : 1; }
unsigned int psx_rand(void)
{ unsigned int x = rng_state; x ^= x << 13; x ^= x >> 17; x ^= x << 5; return rng_state = x; }


/* A skyline in the background chain. Draw it before the world. Nothing
   here changes the camera, ordering table layers or the gameplay RNG. */
static void sky_tile(int x, int y, int w, int h, color a, color b)
{
    if (h > 0 && x < SCREEN_W && x + w > 0)
        grad_rect(&bg_tail, x, y, w, h, a, b, 0);
}

void psx_skyline(int horizon, int pan, color sky, color haze, color lamps)
{
    int i, j;
    color night = RGB(9, 9, 33), dark = RGB(17, 16, 54);
    psx_backdrop(0, horizon, sky, haze);
    psx_backdrop(horizon, SCREEN_H, psx_mix(haze, dark, 150), night);
    for (i = 0; i < 46; i++) {
        int x = ((i * 53 + pan / 4 + 384) % 384) - 32;
        int y = 3 + (i * i * 17 % 83) * (horizon - 10) / 83;
        color star = ((psx_frame + 5*i) & 63) < 8 ? RGB(245,245,255) : RGB(138,145,212);
        sky_tile(x, y, 1 + (i % 11 == 0), 1, star, star);
    }
    /* Striped disc. Chord lengths for the top and bottom semicircles. */
    for (i = -12; i <= 12; i++) {
        static const unsigned char radius[13] = {25,25,25,24,24,23,22,21,19,17,15,12,8};
        int r = radius[i < 0 ? -i : i];
        color tint = psx_mix(RGB(255,252,216), haze, (i+12)*9);
        sky_tile(239 + pan / 3 - r, horizon - 46 + i*2, r*2, i > 1 && (i & 1) ? 1 : 2, tint, tint);
    }
    for (i = 0; i < 32; i++) {
        int x = ((i * 12 + pan/2 + 384) % 384) - 32;
        int h = 8 + ((i * 37) & 31);
        sky_tile(x, horizon - h, 13, h, psx_mix(haze, sky, 128), haze);
    }
    for (i = 0; i < 16; i++) {
        int x = ((i * 24 + pan + 384) % 384) - 32;
        int h = 10 + ((i * 13) & 31), w = 12 + ((i * 7) & 7);
        int y = horizon - h;
        color tint = (i & 1) ? lamps : psx_mix(haze, RGB(255,220,185), 130);
        sky_tile(x, y, w, h, night, dark);
        sky_tile(x+2, y-4, 5, 4, night, night);
        sky_tile(x+1, y+2, 1, h-2, tint, dark);
        for (j = 5; j < h; j += 5)
            sky_tile(x+5, y+j, (j+i)%3 ? w-7 : 3, 1, tint, dark);
        if (horizon < 204)
            sky_tile(x+4, horizon, 3, h, psx_mix(dark,tint,110), night);
    }
}

/* A slanted logo with per-vertex colour. The glyph texture is the same
   one used for HUD text. Each corner gets its own modulation colour. */
static void logo_letter(int x, int y, int ch, color top, color bottom)
{
    unsigned *p, u, v;
    if (ch <= 32 || ch > 95) return;
    u = ((ch-32)&7)*8; v = ((ch-32)>>3)*8;
    p = prim_chain(12, &hud_tail);
    if (!p) return;
    top = (top>>1) & 0x7f7f7f; bottom = (bottom>>1) & 0x7f7f7f;
    p[0] = 0x3c000000 | top; p[1] = XY(x+6,y); p[2] = u | v<<8;
    p[3] = top; p[4] = XY(x+38,y); p[5] = (u+8) | v<<8 | TPAGE_FONT<<16;
    p[6] = bottom; p[7] = XY(x,y+32); p[8] = u | (v+8)<<8;
    p[9] = bottom; p[10] = XY(x+32,y+32); p[11] = (u+8) | (v+8)<<8;
}

void psx_marquee(const char *title, const char *tip, color accent)
{
    int i, x = 160 - 2*psx_text_width(title);
    int pulse = (psx_sin(FIX(psx_frame*4))>>9) + 128;
    color dark = RGB(7,8,31), white = RGB(255,255,255);
    psx_panel(x-11, 22, 342-2*x, 44, dark);
    psx_rect(x-11, 22, 49, 2, accent);
    psx_rect(282-x, 64, 49, 2, accent);
    for (i=0; title[i]; i++) logo_letter(x+i*24-1, 35, title[i], accent, dark);
    for (i=0; title[i]; i++) logo_letter(x+i*24-2, 31, title[i], dark, dark);
    for (i=0; title[i]; i++) logo_letter(x+i*24-3, 29, title[i], white, accent);
    x = 160-psx_text_width(tip)/2;
    psx_panel(x-6, 70, 332-2*x, 14, dark);
    psx_text(x, 73, tip, white);
    psx_grect(105, 203, 110, 18, RGB(34,29,68), dark);
    psx_rect(105, 220, 110, 1, accent);
    psx_text(127,208,"PRESS START",psx_mix(white,accent,pulse));
    i = pulse >> 6;
    psx_tri2d(110+i,207,116+i,212,110+i,217,accent);
    psx_tri2d(210-i,207,204-i,212,210-i,217,accent);
}
/* Optional arcade synth. Upload a looping 28-sample triangle to SPU RAM,
 * then shape six hardware voices by changing pitch and volume each tick. */
#define SONG_SPU(offset) (*(volatile unsigned short *)(0x1f801c00u + (offset)))
static unsigned song_fx, song_left;
void psx_cue(unsigned hz) { song_fx=hz; song_left=5; }

static void song_voice(unsigned channel, unsigned hz, unsigned gain)
{
    unsigned base=channel*16;
    /* Pan the lead and its echo to opposite sides. */
    SONG_SPU(base) = channel == 3 ? gain/3 : gain;
    SONG_SPU(base+2) = channel == 0 ? gain*3/4 : gain;
    SONG_SPU(base+4) = hz*28u*4096u/44100u;
}

void psx_music(const unsigned short notes[16], unsigned tempo)
{
    static unsigned ready, tick, step;
    if (!ready) {
        unsigned i;
        /* Two ADPCM blocks per FIFO transfer. Triangle and short noise loops. */
        static const unsigned short wave[16] = {
            0x0700,0xcba9,0xfed,0x4321,0x6765,0x2345,0xef01,0xabcd,
            0x0700,0xf387,0xa91b,0x3d71,0x6829,0xcd69,0x93e7,0x498e
        };
        SONG_SPU(0x1aa)=0x8000;
        SONG_SPU(0x1ac)=4;
        SONG_SPU(0x1a6)=0x200;
        for (i=0;i<16;i++) SONG_SPU(0x1a8)=wave[i];
        SONG_SPU(0x1aa)=0xc010;
        for (i=0;i<2048;i++) if (SONG_SPU(0x1ae)&0x400) break;
        for (i=0;i<4096;i++) if (!(SONG_SPU(0x1ae)&0x400)) break;
        SONG_SPU(0x1aa)=0xc000;
        SONG_SPU(0x180)=SONG_SPU(0x182)=0x3fff;
        for (i=0;i<6;i++) {
            SONG_SPU(i*16+6)=i == 5 ? 0x202 : 0x200;
            SONG_SPU(i*16+8)=0x000f;
            SONG_SPU(i*16+10)=0;
            SONG_SPU(i*16+14)=i == 5 ? 0x202 : 0x200;
        }
        SONG_SPU(0x188)=63;
        ready=1;
    }
    /* Four phrases share a 16-step motif. Vary the last measure, then
       answer the lead on voice 3. The gate envelope is tempo independent. */
    {
        unsigned beat = step & 15, phrase = step >> 4;
        unsigned index = (phrase & 1) && beat >= 12 ? 27-beat : beat;
        unsigned lead = notes[index], bass = notes[beat & 12]/4;
        unsigned echo = notes[(beat+13)&15];
        unsigned gate = tempo > tick ? 255*(tempo-tick)/tempo : 0;
        if (phrase == 2 && (beat & 3) == 2) lead = lead*3/2;
        if (phrase == 3 && (beat & 3) == 3) bass *= 2;
        song_voice(0, lead, lead ? gate*11 : 0);
        song_voice(1, bass, bass ? gate*8 + 420 : 0);
        song_voice(2, song_fx*(12+song_left)/16, song_left*850);
        song_voice(3, echo, echo ? gate*4 : 0);
        /* Kick sweeps down. A pitched noise sample alternates between
           short offbeat hats and a longer snare on beats two and four. */
        song_voice(4, tick == 0 ? 131 : 58, (beat&3) ? 0 : gate*13);
        song_voice(5, (beat&7)==4 ? 450 : 1580,
                   (beat&7)==4 ? gate*4 : ((beat&1) && tick == 0 ? 570 : 0));
    }
    if (song_left) song_left--;
    if (++tick >= tempo) { tick=0; step=(step+1)&63; }
}
