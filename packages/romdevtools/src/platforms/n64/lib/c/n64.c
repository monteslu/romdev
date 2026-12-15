/* n64.c - Nintendo 64 3D helper lib (see n64.h for the API and the frame flow).
 *
 * HOW AN N64 FRAME IS DRAWN (and what this file does):
 *   1. The CPU writes a DISPLAY LIST: 8-byte commands in the F3DEX2 format
 *      ("load this matrix", "load these 4 vertices", "draw triangles 0-1-2 and
 *      0-2-3", "set the combiner to texture x shade"...).
 *   2. It fills in an OSTask structure in the RSP's memory and starts the RSP.
 *      The graphics microcode transforms, lights and clips the vertices and
 *      feeds the RDP, which rasterizes with a Z-buffer into the frame buffer.
 *   3. The Video Interface (VI) scans the frame buffer out to the TV.
 *
 * romdev's N64 core renders through glide64, a high-level graphics plugin: it
 * reads the display list itself and draws it on the host GPU, so the microcode
 * is never executed. It picks its command table by summing the first 3072 bytes
 * of the task's microcode, so n64_init builds a 3072-byte block that SUMS to the
 * F3DEX2 checksum (0x5d3099f1). No Nintendo code is shipped. A software
 * framebuffer (poking pixels into RDRAM) shows nothing on this core.
 */
#include "n64.h"

/* ── RCP registers (KSEG1, uncached) ── */
#define SP_STATUS    (*(volatile unsigned int*)0xA4040010u)
#define MI_INTR      (*(volatile unsigned int*)0xA4300008u)   /* bit 3 = VI interrupt */
#define VI(n)        (*(volatile unsigned int*)(0xA4400000u + (n)*4))
#define VI_CURRENT   VI(4)
#define SI_DRAM_ADDR (*(volatile unsigned int*)0xA4800000u)
#define SI_PIF_RD    (*(volatile unsigned int*)0xA4800004u)
#define SI_PIF_WR    (*(volatile unsigned int*)0xA4800010u)
#define SI_STATUS    (*(volatile unsigned int*)0xA4800018u)

#define PHYS(p)  (((unsigned int)(p)) & 0x1FFFFFFFu)           /* RCP wants physical addresses */
#define UNCACHED(p) ((void*)(((unsigned int)(p)) | 0xA0000000u))

/* ── buffers in RDRAM ── */
#define DL_WORDS 60000
#define VTX_MAX  12000
typedef struct { short x, y, z; unsigned short flag; short s, t; unsigned char r, g, b, a; } Vtx;

static unsigned short fb[2][SCREEN_W * SCREEN_H] __attribute__((aligned(64)));   /* colour image */
static unsigned short zb[SCREEN_W * SCREEN_H] __attribute__((aligned(64)));   /* depth image */
static unsigned int dl_buf[DL_WORDS] __attribute__((aligned(16)));
static Vtx vtx_buf[VTX_MAX] __attribute__((aligned(16)));
/* GLideN64 reads the task data separately from Glide64's code checksum.
   Its F3DEX2 parser expects F3D at byte 14 and the major version at byte 31. */
static const char task_format[2048] __attribute__((aligned(16))) =
    "RSP Gfx ucode F3DEX2           2.08";
static unsigned int ucode[3072 / 4] __attribute__((aligned(16)));
static texel tex_data[TEX_SLOTS][TEX_SIZE * TEX_SIZE] __attribute__((aligned(16)));
static unsigned char font_tex[64 * 64 / 2] __attribute__((aligned(16)));     /* 4-bit intensity */
static short viewport[8] __attribute__((aligned(16)));
static int mtx_proj[16], mtx_view[16], mtx_ortho[16], mtx_ident[16];          /* 16.16 */
#define MTX_POOL 24                     /* view matrices per frame (one per camera change) */
static unsigned short mtx_mem[3 + MTX_POOL][32] __attribute__((aligned(16)));   /* RSP layout */
static int mtx_next;
static unsigned int pif_block[16] __attribute__((aligned(16)));

static volatile unsigned int *dl;
static unsigned int dl_count;
static Vtx *vtx;
static unsigned int vtx_count;
static int in_frame;

/* ── HARDWARE IDIOM: display list commands, render modes and combiner settings (F3DEX2 / RDP) ── */
#define G_VTX            0x01
#define G_TRI1           0x05
#define G_TRI2           0x06
#define G_TEXTURE        0xD7
#define G_GEOMETRYMODE   0xD9
#define G_MTX            0xDA
#define G_MOVEWORD       0xDB
#define G_MOVEMEM        0xDC
#define G_ENDDL          0xDF
#define G_RDPHALF_1      0xE1
#define G_TEXRECT        0xE4
#define G_RDPLOADSYNC    0xE6
#define G_RDPPIPESYNC    0xE7
#define G_RDPFULLSYNC    0xE9
#define G_SETSCISSOR     0xED
#define G_RDPSETOTHERMODE 0xEF
#define G_RDPHALF_2      0xF1
#define G_SETTILESIZE    0xF2
#define G_LOADBLOCK      0xF3
#define G_SETTILE        0xF5
#define G_FILLRECT       0xF6
#define G_SETFILLCOLOR   0xF7
#define G_SETFOGCOLOR    0xF8
#define G_SETPRIMCOLOR   0xFA
#define G_SETCOMBINE     0xFC
#define G_SETTIMG        0xFD
#define G_SETZIMG        0xFE
#define G_SETCIMG        0xFF

/* geometry mode bits */
#define GM_ZBUFFER 0x000001u
#define GM_SHADE   0x000004u
#define GM_CULL_F  0x000200u
#define GM_CULL_B  0x000400u
#define GM_FOG     0x010000u
#define GM_SMOOTH  0x200000u

/* "other modes", high word: cycle type, perspective texturing, bilinear filter */
#define OMH_1CYCLE 0x082CF0u
#define OMH_2CYCLE 0x182CF0u
#define OMH_FILL   0x300000u
#define OMH_HUD    0x000CF0u            /* 1 cycle, point sampled, no perspective */
/* low word = blender setup ("render mode"), the standard GBI combinations */
#define RM_ZB_OPA      0x00442078u      /* Z-buffered, opaque */
#define RM_ZB_EDGE     0x00443078u      /* Z-buffered, texture alpha cuts holes */
#define RM_ZB_XLU      0x004049D8u      /* Z-tested, blended, no Z write */
#define RM_ZB_DECAL    0x00442D58u      /* opaque, coplanar with what is there */
#define RM_ZB_XDECAL   0x00404DD8u      /* blended decal */
#define RM_OPA         0x0F0A4000u      /* no Z, opaque */
#define RM_XLU         0x00404240u      /* no Z, blended */
#define RM_FOG         0xC8000000u      /* first blender cycle: mix toward the fog colour */

/* colour combiner: out = (a - b) * c + d, separately for RGB and alpha, for two
   cycles. Input numbers: 1 = texel, 3 = primitive colour, 4 = shade (the vertex
   colour), 0 = the previous cycle; "zero" is 15/31/7 depending on the slot and
   6 is the constant 1 in the d slot. */
typedef struct { unsigned char a, b, c, d, Aa, Ab, Ac, Ad; } CCMode;
static const CCMode CC_SHADE     = { 15, 15, 31, 4,  7, 7, 7, 4 };   /* shade */
static const CCMode CC_SHADE_FOG = { 15, 15, 31, 4,  7, 7, 7, 6 };   /* shade, alpha 1 (shade alpha is the fog) */
static const CCMode CC_TEX       = { 1, 15, 4, 7,    1, 7, 4, 7 };   /* texel x shade */
static const CCMode CC_TEX_FOG   = { 1, 15, 4, 7,    7, 7, 7, 1 };   /* texel x shade, alpha = texel */
static const CCMode CC_TEXT      = { 15, 15, 31, 3,  7, 7, 7, 1 };   /* primitive colour, alpha = texel */
static const CCMode CC_PASS      = { 15, 15, 31, 0,  7, 7, 7, 0 };   /* second cycle: pass through */

static void dl_w(unsigned int w0, unsigned int w1)
{
    if (dl_count + 2 > DL_WORDS - 16) return;      /* list full: drop */
    dl[dl_count++] = w0; dl[dl_count++] = w1;
}
/* In 1-cycle mode the RDP uses the SECOND cycle's settings, so a 1-cycle mode is
   sent as (mode, mode) and a 2-cycle mode as (mode, pass). */
static void dl_combine(const CCMode *m, int two_cycle)
{
    const CCMode *n = two_cycle ? &CC_PASS : m;
    dl_w((G_SETCOMBINE << 24) | (m->a << 20) | (m->c << 15) | (m->Aa << 12) | (m->Ac << 9) | (n->a << 5) | n->c,
         ((unsigned)m->b << 28) | (n->b << 24) | (n->Aa << 21) | (n->Ac << 18) | (m->d << 15) |
         (m->Ab << 12) | (m->Ad << 9) | (n->d << 6) | (n->Ab << 3) | n->Ad);
}

/* ── matrices: 16.16 fixed point; the RSP wants 16 integer halves then 16 fractions ── */
static void mtx_store(int slot, const int *m)
{
    unsigned short *d = (unsigned short *)UNCACHED(mtx_mem[slot]);
    int i;
    for (i = 0; i < 16; i++) { d[i] = (unsigned short)(m[i] >> 16); d[16 + i] = (unsigned short)(m[i] & 0xFFFF); }
}
#define MTX_PROJ  0
#define MTX_ORTHO 1
#define MTX_IDENT 2
#define MTX_VIEW  3                     /* first of the per-frame view matrices */
static void dl_matrix(int slot, int projection)
{
    /* G_MTX: load (not multiply), no push; 0x04 selects the projection matrix */
    dl_w((G_MTX << 24) | 0x380000u | ((projection ? 0x06u : 0x02u) ^ 1u), PHYS(mtx_mem[slot]));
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

/* ── GAME LOGIC (clay): maths helpers - trig table, square root, colour blend (plain C) ── */
/* trig: quarter-wave table, binary angle (FIX(256) = one turn) */
static const short SINTAB[65] = {
0,804,1608,2410,3212,4011,4808,5602,6393,7179,7962,8739,9512,10278,11039,11793,
12539,13279,14010,14732,15446,16151,16846,17530,18204,18868,19519,20159,20787,21403,
22005,22594,23170,23731,24279,24811,25329,25832,26319,26790,27245,27683,28105,28510,
28898,29268,29621,29956,30273,30571,30852,31113,31356,31580,31785,31971,32137,32285,
32412,32521,32609,32678,32728,32757,32767 };
static fix sin_lut(int idx) {
    int q = (idx >> 6) & 3, p = idx & 63; int v;
    if (q == 0) v = SINTAB[p]; else if (q == 1) v = SINTAB[64 - p];
    else if (q == 2) v = -SINTAB[p]; else v = -SINTAB[64 - p];
    return (fix)v * 2;
}
fix n64_sin(fix a)
{
    int i = (a >> 16) & 255; fix f = a & 0xFFFF;
    fix s0 = sin_lut(i), s1 = sin_lut((i + 1) & 255);
    return s0 + FMUL(s1 - s0, f);
}
fix n64_cos(fix a) { return n64_sin(a + FIX(64)); }

static unsigned int isqrt32(unsigned int v)
{
    unsigned int r = 0, b = 1u << 30;
    while (b > v) b >>= 2;
    while (b) { if (v >= r + b) { v -= r + b; r = (r >> 1) + b; } else r >>= 1; b >>= 2; }
    return r;
}

/* ── colour helpers ── */
#define CR(c) ((int)(((c) >> 24) & 255))
#define CG(c) ((int)(((c) >> 16) & 255))
#define CB(c) ((int)(((c) >> 8) & 255))
color n64_mix(color a, color b, int t)
{
    int r = CR(a) + (((CR(b) - CR(a)) * t) >> 8);
    int g = CG(a) + (((CG(b) - CG(a)) * t) >> 8);
    int bl = CB(a) + (((CB(b) - CB(a)) * t) >> 8);
    return RGB(r, g, bl);
}

/* ── HARDWARE IDIOM: RDP state tracking - texture loads into TMEM, other modes, combiner, geometry mode ── */
static fix cam_x, cam_y, cam_z, cam_cy, cam_sy, cam_cp, cam_sp;
static fix mdl_x, mdl_y, mdl_z, mdl_cy, mdl_sy; static int mdl_ident;
static fix light_x, light_y, light_z; static int light_amb;
static color fog_col; static int fog_on, fog_mul, fog_off;
static int cull_on, blend_on, layer;
static int view_dirty;

/* Vertical blanks waited per frame. romdev's N64 core hands the host a frame at
   every buffer swap AND at every vertical blank, so 1 here plays at 30 frames a
   second in romdev (the same pace as the PS1 lib). An emulator that only counts
   vertical blanks would want 2 for the same 30. */
#define VI_PER_FRAME 1

#define NEAR_Z  FIXF(0.3f)
#define FAR_Z   FIX(120)
#define FOCAL   220                     /* focal length in pixels, same as the PS1 lib */

/* what the RDP is currently set up to draw; changing any field re-sends the state */
#define ST_NONE  0
#define ST_3D    1
#define ST_2D    2
#define ST_TEXT  3
static int st_kind, st_tex, st_blend, st_cull, st_fog, st_layer;
static int tmem_tex;                    /* which texture is loaded in TMEM (-1 none, 100 font) */

static void load_texture_block(const void *data, int fmt, int siz_load, int siz, int lrs, int dxt, int line)
{
    /* the standard "load texture block" sequence: point at the image, describe the
       load tile (7), copy the texels into TMEM, then describe the render tile (0). */
    dl_w((G_SETTIMG << 24) | (fmt << 21) | (siz_load << 19), PHYS(data));
    dl_w((G_SETTILE << 24) | (fmt << 21) | (siz_load << 19), 7u << 24);
    dl_w(G_RDPLOADSYNC << 24, 0);
    dl_w(G_LOADBLOCK << 24, (7u << 24) | ((unsigned)lrs << 12) | (unsigned)dxt);
    dl_w(G_RDPPIPESYNC << 24, 0);
    /* render tile: wrap in s and t, mask = 5 bits (32 texels) or 6 (64) */
    dl_w((G_SETTILE << 24) | (fmt << 21) | (siz << 19) | (line << 9),
         (line == 8 ? ((5u << 14) | (5u << 4)) : ((6u << 14) | (6u << 4))));
    dl_w(G_SETTILESIZE << 24, line == 8 ? ((31u << 2) << 12) | (31u << 2) : ((63u << 2) << 12) | (63u << 2));
}

static void set_state(int kind, int tex)
{
    unsigned int geom, rm, omh = OMH_1CYCLE;
    if (kind == st_kind && tex == st_tex && blend_on == st_blend && cull_on == st_cull &&
        fog_on == st_fog && layer == st_layer && !(kind == ST_3D && view_dirty)) return;

    dl_w(G_RDPPIPESYNC << 24, 0);
    if (kind != st_kind || (kind == ST_3D && view_dirty)) {
        if (kind == ST_3D) {
            /* the list runs later, at n64_flip, so every camera used this frame
               needs its own copy of the matrix */
            if (view_dirty && mtx_next < MTX_POOL - 1) mtx_next++;
            mtx_store(MTX_VIEW + mtx_next, mtx_view);
            dl_matrix(MTX_PROJ, 1); dl_matrix(MTX_VIEW + mtx_next, 0);
            view_dirty = 0;
        } else {
            dl_matrix(MTX_ORTHO, 1); dl_matrix(MTX_IDENT, 0);
        }
    }

    if (kind == ST_TEXT) {
        if (tmem_tex != 100) {
            /* 64x64 4-bit intensity font */
            load_texture_block(font_tex, 4, 2, 0, 1023, 512, 4);
            tmem_tex = 100;
        }
        dl_w((G_TEXTURE << 24) | 2u, 0xFFFFFFFFu);
        dl_w((G_RDPSETOTHERMODE << 24) | OMH_HUD, RM_XLU);
        dl_combine(&CC_TEXT, 0);
        dl_w(G_GEOMETRYMODE << 24, GM_SHADE | GM_SMOOTH);
    } else {
        if (tex >= 0) {
            if (tmem_tex != tex) {
                load_texture_block(tex_data[tex], 0, 2, 2, TEX_SIZE * TEX_SIZE - 1, 256, 8);
                tmem_tex = tex;
            }
            dl_w((G_TEXTURE << 24) | 2u, 0xFFFFFFFFu);     /* texturing on, scale 1.0 */
        } else {
            dl_w(G_TEXTURE << 24, 0xFFFFFFFFu);            /* texturing off */
        }
        geom = GM_SHADE | GM_SMOOTH;
        if (kind == ST_3D) {
            /* fog replaces the vertex alpha, so blended polygons go without it */
            int fog = fog_on && !blend_on;
            geom |= GM_ZBUFFER;
            /* with w = +z the projection is mirrored relative to the usual N64 setup,
               so "back" faces (clockwise = visible, as in the header) are GM_CULL_F */
            if (cull_on) geom |= GM_CULL_F;
            if (layer == LAYER_DECAL || layer == LAYER_SHADOW) rm = blend_on ? RM_ZB_XDECAL : RM_ZB_DECAL;
            else if (blend_on) rm = RM_ZB_XLU;
            else rm = tex >= 0 ? RM_ZB_EDGE : RM_ZB_OPA;
            if (fog) {
                /* fog needs two blender cycles: 1 mixes toward the fog colour by the
                   per-vertex fog amount, 2 is the normal mode. The cycle-2 selectors
                   are the cycle-1 ones shifted right by 2 bits. */
                geom |= GM_FOG;
                rm = RM_FOG | ((rm & 0xCCCC0000u) >> 2) | (rm & 0x0000FFFFu);
                omh = OMH_2CYCLE;
            } else omh = OMH_1CYCLE;
            dl_w((G_RDPSETOTHERMODE << 24) | omh, rm);
            if (fog) dl_combine(tex >= 0 ? &CC_TEX_FOG : &CC_SHADE_FOG, 1);
            else dl_combine(tex >= 0 ? &CC_TEX : &CC_SHADE, 0);
        } else {
            dl_w((G_RDPSETOTHERMODE << 24) | OMH_1CYCLE, blend_on ? RM_XLU : RM_OPA);
            dl_combine(tex >= 0 ? &CC_TEX : &CC_SHADE, 0);
        }
        dl_w(G_GEOMETRYMODE << 24, geom);
    }
    st_kind = kind; st_tex = tex; st_blend = blend_on; st_cull = cull_on; st_fog = fog_on; st_layer = layer;
}

/* ── HARDWARE IDIOM: VI setup, the microcode checksum block, frame begin, the OSTask kick, vertical-blank wait ── */
static void light_default(void);
static void set_projection(void);
void n64_init(void)
{
    int i, x, y;
    /* NTSC 320x240, 16 bits per pixel, scanning out fb */
    VI(0)  = 0x0000320E; VI(2) = 320; VI(3) = 2; VI(5) = 0x03E52239;
    VI(6)  = 0x0000020D; VI(7) = 0x00000C15; VI(8) = 0x0C150C15;
    VI(9)  = 0x006C02EC; VI(10)= 0x002501FF; VI(11)= 0x000E0204;
    VI(12) = 0x00000200; VI(13)= 0x00000400;
    VI(1)  = PHYS(fb[1]);

    /* the checksum block glide64 identifies the command set by (see the top comment) */
    { unsigned int *uc = (unsigned int *)UNCACHED(ucode);
      for (i = 0; i < 3072 / 4; i++) uc[i] = 0;
      uc[0] = 0x5d3099f1u; }

    /* font atlas: 64x64, 4 bits per pixel (two pixels per byte) */
    { unsigned char *f = (unsigned char *)UNCACHED(font_tex);
      for (y = 0; y < 64; y++)
          for (x = 0; x < 64; x += 2)
              f[y * 32 + (x >> 1)] = (unsigned char)((font_pixel(x, y) ? 0xF0 : 0) | (font_pixel(x + 1, y) ? 0x0F : 0)); }

    /* viewport: scale and centre, in quarter pixels; depth 0..1023 */
    { short *vp = (short *)UNCACHED(viewport);
      vp[0] = SCREEN_W * 2; vp[1] = SCREEN_H * 2; vp[2] = 511; vp[3] = 0;
      vp[4] = SCREEN_W * 2; vp[5] = SCREEN_H * 2; vp[6] = 511; vp[7] = 0; }

    /* 2D: pixel (x,y) -> clip space. w is a constant 480 so every entry is a whole
       number: x' = 3x - 480, y' = 480 - 4y, which divided by w gives -1..1. */
    for (i = 0; i < 16; i++) { mtx_ortho[i] = 0; mtx_ident[i] = (i % 5 == 0) ? FIX(1) : 0; }
    mtx_ortho[0] = FIX(3); mtx_ortho[5] = FIX(-4);
    mtx_ortho[12] = FIX(-480); mtx_ortho[13] = FIX(480); mtx_ortho[15] = FIX(480);
    mtx_store(MTX_ORTHO, mtx_ortho); mtx_store(MTX_IDENT, mtx_ident);
    set_projection();

    in_frame = 0;
    n64_camera(0, 0, 0, 0, 0);
    n64_model(0, 0, 0, 0);
    n64_cull(1); n64_blend(0); n64_layer(LAYER_OBJECT);
    n64_fog(0, 0, 0);
    light_default();
}

/* perspective projection for camera space (x right, y up, z forward) in the
   vertex unit (1/256 world unit): clip = (x*sx, y*sy, z*A + B, z) */
static void set_projection(void)
{
    long long n = NEAR_Z >> 8, f = FAR_Z >> 8;          /* in vertex units, 16.16 >> 8 = 24.8 */
    int i;
    for (i = 0; i < 16; i++) mtx_proj[i] = 0;
    mtx_proj[0] = (2 * FOCAL * 65536) / SCREEN_W;
    mtx_proj[5] = (2 * FOCAL * 65536) / SCREEN_H;
    mtx_proj[10] = (int)(((f + n) << 16) / (f - n));                    /* A */
    mtx_proj[11] = FIX(1);                                              /* w = z */
    mtx_proj[14] = (int)(-((2 * f * n) << 16) / (f - n));                /* B, in vertex units */
    mtx_store(MTX_PROJ, mtx_proj);
}

static void frame_begin(color c)
{
    unsigned int c16 = (unsigned)(((CR(c) >> 3) << 11) | ((CG(c) >> 3) << 6) | ((CB(c) >> 3) << 1) | 1);
    dl = (volatile unsigned int *)UNCACHED(dl_buf);
    dl_count = 0;
    vtx = (Vtx *)UNCACHED(vtx_buf);
    vtx_count = 0;
    in_frame = 1;
    st_kind = ST_NONE; st_tex = -2; tmem_tex = -1; view_dirty = 1; mtx_next = -1;

    dl_w((G_MOVEWORD << 24) | (6u << 16), 0);                          /* segment 0 = physical 0 */
    dl_w((G_MOVEMEM << 24) | 0x080008u, PHYS(viewport));
    dl_w((G_SETSCISSOR << 24), ((unsigned)(SCREEN_W << 2) << 12) | (unsigned)(SCREEN_H << 2));
    dl_w(G_SETZIMG << 24, PHYS(zb));
    dl_w((G_RDPSETOTHERMODE << 24) | OMH_FILL, 0);
    /* clear the Z-buffer: fill the depth image with "far" */
    dl_w((G_SETCIMG << 24) | (2u << 19) | (SCREEN_W - 1), PHYS(zb));
    dl_w(G_SETFILLCOLOR << 24, 0xFFFCFFFCu);
    dl_w((G_FILLRECT << 24) | (((SCREEN_W - 1) << 2) << 12) | ((SCREEN_H - 1) << 2), 0);
    dl_w(G_RDPPIPESYNC << 24, 0);
    /* clear the colour image */
    dl_w((G_SETCIMG << 24) | (2u << 19) | (SCREEN_W - 1), PHYS(fb[n64_frame & 1]));
    dl_w(G_SETFILLCOLOR << 24, (c16 << 16) | c16);
    dl_w((G_FILLRECT << 24) | (((SCREEN_W - 1) << 2) << 12) | ((SCREEN_H - 1) << 2), 0);
    if (fog_on) {
        dl_w(G_SETFOGCOLOR << 24, fog_col);
        dl_w((G_MOVEWORD << 24) | (8u << 16), ((unsigned)fog_mul << 16) | ((unsigned)fog_off & 0xFFFFu));
    }
}
void n64_clear(color c) { frame_begin(c); }
#define NEED_FRAME() do { if (!in_frame) frame_begin(RGB(0, 0, 0)); } while (0)

unsigned int n64_frame;                 /* frames presented so far */
void n64_flip(void)
{
    volatile unsigned int *task = (volatile unsigned int *)0xA4000FC0u;   /* OSTask in SP DMEM */
    int i, n;
    NEED_FRAME();
    dl_w(G_RDPFULLSYNC << 24, 0);
    dl_w(G_ENDDL << 24, 0);

    task[0] = 1;                    /* type: graphics task */
    task[1] = 0;                    /* flags */
    task[2] = 0; task[3] = 0;       /* boot microcode (none) */
    task[4] = PHYS(ucode);          /* microcode: only its checksum matters here */
    task[5] = 0xC00;
    task[6] = PHYS(task_format);          /* microcode data */
    task[7] = sizeof(task_format);
    task[8] = 0; task[9] = 0x400;   /* matrix stack */
    task[10] = 0; task[11] = 0;     /* output buffer */
    task[12] = PHYS(dl_buf);        /* the display list */
    task[13] = dl_count * 4;
    task[14] = 0; task[15] = 0;     /* yield buffer */
    /* start the RSP: clear HALT (bit 0) and BROKE (bit 2), interrupt on break (bit 8) */
    SP_STATUS = 0x00105;

    /* wait for the vertical interrupt: MI_INTR bit 3 is set at each vertical
       blank; writing VI_CURRENT acknowledges it. (Polled: no interrupt handler
       is installed.) See VI_PER_FRAME for the frame rate. */
    for (n = 0; n < VI_PER_FRAME; n++) {
        for (i = 0; i < 4000000 && !(MI_INTR & 0x08); i++) { }
        VI_CURRENT = 0;
    }
    /* Some HLE plugins present a frame on changes to VI origin. */
    VI(1) = PHYS(fb[n64_frame & 1]);
    in_frame = 0;
    n64_frame++;
}

/* ── vertices ── */
static Vtx *vtx_alloc(int n)
{
    Vtx *v;
    if (vtx_count + n > VTX_MAX || dl_count + 8 > DL_WORDS - 32) return 0;
    v = vtx + vtx_count; vtx_count += n;
    return v;
}
static void vtx_set(Vtx *v, int x, int y, int z, int s, int t, color c)
{
    v->x = (short)x; v->y = (short)y; v->z = (short)z; v->flag = 0;
    v->s = (short)s; v->t = (short)t;
    v->r = (unsigned char)(c >> 24); v->g = (unsigned char)(c >> 16);
    v->b = (unsigned char)(c >> 8); v->a = (unsigned char)c;
}
/* draw the n (3 or 4) vertices just written at v as one triangle or two */
static void draw_verts(const Vtx *v, int n)
{
    dl_w((G_VTX << 24) | ((unsigned)n << 12) | ((unsigned)n << 1), PHYS(v));   /* n vertices into slots 0.. */
    if (n == 4) dl_w((G_TRI2 << 24) | (0 << 16) | (2 << 8) | 4, (0 << 16) | (4 << 8) | 6);   /* 0-1-2, 0-2-3 */
    else dl_w((G_TRI1 << 24) | (0 << 16) | (2 << 8) | 4, 0);
}

/* ── 2D layer ── */
void n64_backdrop(int y0, int y1, color top, color bottom)
{
    Vtx *v;
    NEED_FRAME();
    if (y0 < 0) y0 = 0;
    if (y1 > SCREEN_H) y1 = SCREEN_H;
    if (y1 <= y0) return;
    { int b = blend_on; blend_on = 0; set_state(ST_2D, -1); blend_on = b; }
    if (!(v = vtx_alloc(4))) return;
    vtx_set(&v[0], 0, y0, 0, 0, 0, top);       vtx_set(&v[1], SCREEN_W, y0, 0, 0, 0, top);
    vtx_set(&v[2], SCREEN_W, y1, 0, 0, 0, bottom); vtx_set(&v[3], 0, y1, 0, 0, 0, bottom);
    draw_verts(v, 4);
}
static void rect2d(int x, int y, int w, int h, color top, color bottom, int blend)
{
    Vtx *v; int b = blend_on, k = cull_on;
    NEED_FRAME();
    blend_on = blend; cull_on = 0; set_state(ST_2D, -1); blend_on = b; cull_on = k;
    if (!(v = vtx_alloc(4))) return;
    vtx_set(&v[0], x, y, 0, 0, 0, top);            vtx_set(&v[1], x + w, y, 0, 0, 0, top);
    vtx_set(&v[2], x + w, y + h, 0, 0, 0, bottom); vtx_set(&v[3], x, y + h, 0, 0, 0, bottom);
    draw_verts(v, 4);
}
void n64_rect(int x, int y, int w, int h, color c) { rect2d(x, y, w, h, c, c, 0); }
void n64_grect(int x, int y, int w, int h, color top, color bottom) { rect2d(x, y, w, h, top, bottom, 0); }
void n64_panel(int x, int y, int w, int h, color c)
{ c = (c & 0xFFFFFF00u) | 0x80u; rect2d(x, y, w, h, c, c, 1); }      /* alpha 128 = half */
void n64_tri2d(int x0,int y0,int x1,int y1,int x2,int y2,color c)
{
    Vtx *v; int b = blend_on, k = cull_on;
    NEED_FRAME();
    blend_on = 0; cull_on = 0; set_state(ST_2D, -1); blend_on = b; cull_on = k;
    if (!(v = vtx_alloc(3))) return;
    vtx_set(&v[0], x0, y0, 0, 0, 0, c); vtx_set(&v[1], x1, y1, 0, 0, 0, c); vtx_set(&v[2], x2, y2, 0, 0, 0, c);
    draw_verts(v, 3);
}

/* text: one textured rectangle per glyph, straight from the font in TMEM */
static void glyphs(int x, int y, int s, const char *str, color c)
{
    int i;
    dl_w(G_SETPRIMCOLOR << 24, c);
    for (i = 0; str[i]; i++) {
        int ch = str[i], gx = x + i * 6 * s, u, v;
        if (ch >= 'a' && ch <= 'z') ch -= 32;
        if (ch <= 32 || ch > 95) continue;
        if (gx <= -8 * s || gx >= SCREEN_W || y <= -8 * s || y >= SCREEN_H) continue;
        ch -= 32; u = (ch & 7) * 8; v = (ch >> 3) * 8;
        /* G_TEXRECT: lower-right then upper-left corner (10.2 fixed), then the
           start texture coordinate (10.5) and the step per pixel (5.10) */
        dl_w((G_TEXRECT << 24) | ((unsigned)(((gx + 8 * s) << 2) & 0xFFF) << 12) | (unsigned)(((y + 8 * s) << 2) & 0xFFF),
             ((unsigned)((gx << 2) & 0xFFF) << 12) | (unsigned)((y << 2) & 0xFFF));
        dl_w(G_RDPHALF_1 << 24, ((unsigned)(u << 5) << 16) | (unsigned)(v << 5));
        dl_w(G_RDPHALF_2 << 24, ((unsigned)(1024 / s) << 16) | (unsigned)(1024 / s));
    }
}
void n64_text_big(int x, int y, int scale, const char *s, color c)
{
    NEED_FRAME();
    if (x < 0 || y < 0) return;          /* rectangles cannot start off-screen */
    set_state(ST_TEXT, -1);
    glyphs(x + scale, y + scale, scale, s, RGB(0, 0, 0));
    glyphs(x, y, scale, s, c);
}
void n64_text(int x, int y, const char *s, color c) { n64_text_big(x, y, 1, s, c); }
int n64_text_width(const char *s) { int n = 0; while (s[n]) n++; return n * 6; }
void n64_number(int x, int y, unsigned int value, color c)
{
    char buf[12]; int n = 11;
    buf[n] = 0;
    do { buf[--n] = (char)('0' + value % 10); value /= 10; } while (value && n > 0);
    n64_text(x, y, buf + n, c);
}

/* ── HARDWARE IDIOM: controller read through the PIF (JoyBus) ── */
/* ask the PIF (the controller interface chip) for controller 1's state.
   A 64-byte command block goes to PIF RAM, the PIF talks to the pad over the
   JoyBus, and the reply block comes back: 2 button bytes + stick x + stick y. */
static int stick_x, stick_y;
unsigned int n64_pad(void)
{
    volatile unsigned int *blk = (volatile unsigned int *)UNCACHED(pif_block);
    unsigned int reply, buttons; int i;
    blk[0] = 0xFF010401u;           /* pad byte, send 1 byte, receive 4, command 1 = read */
    blk[1] = 0xFFFFFFFFu;           /* room for the 4 reply bytes */
    blk[2] = 0xFE000000u;           /* end of commands */
    for (i = 3; i < 15; i++) blk[i] = 0;
    blk[15] = 1;                    /* last byte 1 = "run these commands" */
    SI_DRAM_ADDR = PHYS(pif_block); SI_PIF_WR = 0x1FC007C0u;
    for (i = 0; i < 2000 && (SI_STATUS & 3); i++) { }
    SI_DRAM_ADDR = PHYS(pif_block); SI_PIF_RD = 0x1FC007C0u;
    for (i = 0; i < 2000 && (SI_STATUS & 3); i++) { }
    SI_STATUS = 0;                  /* acknowledge the SI interrupt */
    reply = blk[1];
    buttons = reply >> 16;
    stick_x = (signed char)(reply >> 8); stick_y = (signed char)reply;
    if (stick_x < -40) buttons |= PAD_LEFT;
    if (stick_x > 40) buttons |= PAD_RIGHT;
    if (stick_y > 40) buttons |= PAD_UP;
    if (stick_y < -40) buttons |= PAD_DOWN;
    return buttons;
}
int n64_pressed(unsigned int mask) { return (n64_pad() & mask) ? 1 : 0; }
int n64_stick_x(void) { return stick_x; }
int n64_stick_y(void) { return stick_y; }

/* ── 3D state ── */
void n64_camera(fix ex, fix ey, fix ez, fix yaw, fix pitch)
{
    int i;
    cam_x = ex; cam_y = ey; cam_z = ez;
    cam_cy = n64_cos(yaw); cam_sy = n64_sin(yaw);
    cam_cp = n64_cos(pitch); cam_sp = n64_sin(pitch);
    /* view rotation (yaw, then pitch) as a matrix; the eye position is subtracted
       on the CPU so vertices stay small and precise. Row-vector convention:
       out = in * M, so the camera axes are the COLUMNS. */
    for (i = 0; i < 16; i++) mtx_view[i] = 0;
    mtx_view[0] = cam_cy;                 mtx_view[1] = -FMUL(cam_sy, cam_sp); mtx_view[2] = FMUL(cam_sy, cam_cp);
    mtx_view[4] = 0;                      mtx_view[5] = cam_cp;                mtx_view[6] = cam_sp;
    mtx_view[8] = -cam_sy;                mtx_view[9] = -FMUL(cam_cy, cam_sp); mtx_view[10] = FMUL(cam_cy, cam_cp);
    mtx_view[15] = FIX(1);
    view_dirty = 1;
}
void n64_model(fix tx, fix ty, fix tz, fix yaw)
{
    mdl_x = tx; mdl_y = ty; mdl_z = tz;
    mdl_cy = n64_cos(yaw); mdl_sy = n64_sin(yaw);
    mdl_ident = (mdl_sy == 0 && mdl_cy > 0);
}
void n64_light(fix dx, fix dy, fix dz, int ambient)
{
    int x = dx >> 8, y = dy >> 8, z = dz >> 8;
    unsigned int len = isqrt32((unsigned)(x * x + y * y + z * z));
    if (!len) { len = 1; y = 1; }
    light_x = (x << 16) / (int)len; light_y = (y << 16) / (int)len; light_z = (z << 16) / (int)len;
    light_amb = ambient;
}
static void light_default(void) { n64_light(FIXF(-0.4f), FIX(1), FIXF(-0.5f), 110); }

/* depth after the perspective divide (-1 near .. 1 far) for a camera distance d */
static fix ndc_depth(fix d)
{
    long long n = NEAR_Z, f = FAR_Z;
    fix k1 = (fix)(((f + n) << 16) / (f - n));
    fix k2 = (fix)((2 * f * n) / (f - n));
    if (d < NEAR_Z) d = NEAR_Z;
    return k1 - FDIV(k2, d);
}
void n64_fog(color c, fix near, fix far)
{
    fog_col = c;
    fog_on = far > near;
    if (fog_on) {
        /* the RSP computes fog = depth * multiplier + offset per vertex (0..255).
           Depth is not linear in distance (it bunches up far away), so solve for
           the two end points, and start 40% of the way in: hardware fog then
           looks close to the straight near..far ramp the PS1 lib draws. */
        fix zs = ndc_depth(near + FMUL(far - near, FIXF(0.4f))), ze = ndc_depth(far);
        long long m;
        if (ze <= zs) ze = zs + 1;
        m = ((long long)255 << 16) / (ze - zs);
        if (m > 32000) m = 32000;
        fog_mul = (int)m;
        m = -(((long long)zs * fog_mul) >> 16);
        if (m < -32000) m = -32000;
        fog_off = (int)m;
    }
    if (in_frame && fog_on) {
        dl_w(G_SETFOGCOLOR << 24, fog_col);
        dl_w((G_MOVEWORD << 24) | (8u << 16), ((unsigned)fog_mul << 16) | ((unsigned)fog_off & 0xFFFFu));
    }
}
void n64_cull(int on) { cull_on = on; }
void n64_blend(int on) { blend_on = on; }
void n64_layer(int l) { layer = l; }

int n64_horizon(void)
{
    if (cam_cp < FIXF(0.05f)) return cam_sp > 0 ? SCREEN_H : 0;
    return SCREEN_H / 2 + F2I(FDIV(cam_sp, cam_cp) * FOCAL);
}

color n64_lit(color c, fix nx, fix ny, fix nz)
{
    fix wx = FMUL(nx, mdl_cy) + FMUL(nz, mdl_sy);
    fix wz = -FMUL(nx, mdl_sy) + FMUL(nz, mdl_cy);
    fix d = FMUL(wx, light_x) + FMUL(ny, light_y) + FMUL(wz, light_z);
    int k;
    if (d < 0) d = 0;
    k = light_amb + (((256 - light_amb) * (d >> 8)) >> 8);       /* 0..256 */
    return RGB((CR(c) * k) >> 8, (CG(c) * k) >> 8, (CB(c) * k) >> 8);
}

/* model space -> eye-relative world space in vertex units (1/256). The RSP does
   the rest (view rotation, projection, clipping). Returns 0 if out of range. */
static int to_rel(const Vec3 *v, int *o)
{
    fix mx = v->x, mz = v->z;
    if (!mdl_ident) {
        mx = FMUL(v->x, mdl_cy) + FMUL(v->z, mdl_sy);
        mz = -FMUL(v->x, mdl_sy) + FMUL(v->z, mdl_cy);
    }
    o[0] = (mx + mdl_x - cam_x) >> 8;
    o[1] = (v->y + mdl_y - cam_y) >> 8;
    o[2] = (mz + mdl_z - cam_z) >> 8;
    return (unsigned)(o[0] + 32000) <= 64000u && (unsigned)(o[1] + 32000) <= 64000u &&
           (unsigned)(o[2] + 32000) <= 64000u;
}

/* vertex colour for the current state: textured polygons use the PS1 convention
   (128 = texture unchanged), blended ones get half alpha */
static color vcol(color c, int tex)
{
    if (tex >= 0) {
        int r = CR(c) * 2, g = CG(c) * 2, b = CB(c) * 2;
        c = RGB(r > 255 ? 255 : r, g > 255 ? 255 : g, b > 255 ? 255 : b);
    }
    return blend_on ? ((c & 0xFFFFFF00u) | 0x80u) : (c | 0xFFu);
}

static void poly(const Vec3 *p, const color *c, int n, int tex)
{
    static const short ST[4][2] = { {0, 0}, {TEX_SIZE << 5, 0}, {TEX_SIZE << 5, TEX_SIZE << 5}, {0, TEX_SIZE << 5} };
    int r[4][3], i; Vtx *v;
    NEED_FRAME();
    for (i = 0; i < n; i++) if (!to_rel(&p[i], r[i])) return;
    set_state(ST_3D, tex);
    if (!(v = vtx_alloc(n))) return;
    for (i = 0; i < n; i++) vtx_set(&v[i], r[i][0], r[i][1], r[i][2], ST[i][0], ST[i][1], vcol(c[i], tex));
    draw_verts(v, n);
}

void n64_gtri(Vec3 a, Vec3 b, Vec3 c, color ca, color cb, color cc)
{
    Vec3 v[3]; color col[3];
    v[0] = a; v[1] = b; v[2] = c; col[0] = ca; col[1] = cb; col[2] = cc;
    poly(v, col, 3, -1);
}
void n64_gquad(Vec3 a, Vec3 b, Vec3 c, Vec3 d, color ca, color cb, color cc, color cd)
{
    Vec3 v[4]; color col[4];
    v[0] = a; v[1] = b; v[2] = c; v[3] = d; col[0] = ca; col[1] = cb; col[2] = cc; col[3] = cd;
    poly(v, col, 4, -1);
}
void n64_tquad(int tex, Vec3 a, Vec3 b, Vec3 c, Vec3 d, color ca, color cb, color cc, color cd)
{
    Vec3 v[4]; color col[4];
    v[0] = a; v[1] = b; v[2] = c; v[3] = d; col[0] = ca; col[1] = cb; col[2] = cc; col[3] = cd;
    poly(v, col, 4, tex & (TEX_SLOTS - 1));
}
void n64_tri3d(Vec3 a, Vec3 b, Vec3 c, color col) { n64_gtri(a, b, c, col, col, col); }
void n64_quad3d(Vec3 a, Vec3 b, Vec3 c, Vec3 d, color col) { n64_gquad(a, b, c, d, col, col, col, col); }
void n64_tri3d_nc(Vec3 a, Vec3 b, Vec3 c, color col)
{ int k = cull_on; cull_on = 0; n64_gtri(a, b, c, col, col, col); cull_on = k; }
void n64_quad3d_nc(Vec3 a, Vec3 b, Vec3 c, Vec3 d, color col)
{ int k = cull_on; cull_on = 0; n64_gquad(a, b, c, d, col, col, col, col); cull_on = k; }

void n64_box(fix hx, fix hy, fix hz, color c)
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
    int r[8][3], i, f; Vtx *v;
    NEED_FRAME();
    for (i = 0; i < 8; i++) {
        Vec3 p;
        p.x = (i & 1) ? hx : -hx; p.y = (i & 2) ? hy : -hy; p.z = (i & 4) ? hz : -hz;
        if (!to_rel(&p, r[i])) return;
    }
    set_state(ST_3D, -1);
    /* 24 vertices (each face has its own flat colour), loaded in one G_VTX */
    if (!(v = vtx_alloc(24))) return;
    for (f = 0; f < 6; f++) {
        color lc = vcol(n64_lit(c, FIX(NORM[f][0]), FIX(NORM[f][1]), FIX(NORM[f][2])), -1);
        for (i = 0; i < 4; i++) { const int *q = r[FACE[f][i]]; vtx_set(&v[f * 4 + i], q[0], q[1], q[2], 0, 0, lc); }
    }
    dl_w((G_VTX << 24) | (24u << 12) | (24u << 1), PHYS(v));
    for (f = 0; f < 6; f++) {
        unsigned int b = (unsigned)f * 8;                 /* vertex index * 2 */
        dl_w((G_TRI2 << 24) | (b << 16) | ((b + 2) << 8) | (b + 4), (b << 16) | ((b + 4) << 8) | (b + 6));
    }
}

void n64_billboard(int tex, fix x, fix y, fix z, fix w, fix h, color c)
{
    /* the camera's right axis in world space is (cos yaw, 0, -sin yaw) */
    fix rx = FMUL(cam_cy, w >> 1), rz = -FMUL(cam_sy, w >> 1);
    fix sx = mdl_x, sy = mdl_y, sz = mdl_z, scy = mdl_cy, ssy = mdl_sy;
    int k = cull_on, id = mdl_ident;
    Vec3 a, b, cc, d;
    a.x = x - rx; a.y = y + h; a.z = z - rz;
    b.x = x + rx; b.y = y + h; b.z = z + rz;
    cc.x = x + rx; cc.y = y; cc.z = z + rz;
    d.x = x - rx; d.y = y; d.z = z - rz;
    mdl_x = mdl_y = mdl_z = 0; mdl_cy = FIX(1); mdl_sy = 0; mdl_ident = 1; cull_on = 0;
    n64_tquad(tex, a, b, cc, d, c, c, c, c);
    mdl_x = sx; mdl_y = sy; mdl_z = sz; mdl_cy = scy; mdl_sy = ssy; mdl_ident = id; cull_on = k;
}

/* ── textures ── */
void n64_texture(int slot, const texel *px)
{
    texel *d; int i;
    slot &= TEX_SLOTS - 1;
    d = (texel *)UNCACHED(tex_data[slot]);
    for (i = 0; i < TEX_SIZE * TEX_SIZE; i++) d[i] = px[i];
    if (tmem_tex == slot) tmem_tex = -1;
}

/* ── RNG (xorshift) ── */
static unsigned int rng = 0x12345678u;
void n64_srand(unsigned int s) { rng = s ? s : 1; }
unsigned int n64_rand(void) { unsigned int x = rng; x ^= x << 13; x ^= x >> 17; x ^= x << 5; return rng = x; }


/* Lit octagonal frustum about the Y axis. One G_VTX for the whole mesh.
 * Each pair of vertices is a vertical edge. Share the rim with the cap,
 * and omit the underside, intended for objects sitting on the ground. */
void n64_taper(fix rx, fix rz, fix height, fix ratio, color base, color tip)
{
    static const short ring[10] = { 0,181,256,181,0,-181,-256,-181,0,181 };
    int r[16][3], i;
    Vtx *v;
    NEED_FRAME();
    for (i=0; i<8; ++i) {
        Vec3 p = { FMUL(rx, ring[i]*256), 0, FMUL(rz, ring[i+2]*256) };
        if (!to_rel(&p,r[2*i])) return;
        p.x=FMUL(p.x,ratio); p.y=height; p.z=FMUL(p.z,ratio);
        if (!to_rel(&p,r[2*i+1])) return;
    }
    set_state(ST_3D,-1);
    if (!(v=vtx_alloc(16))) return;
    for (i=0; i<16; ++i) {
        int k=i>>1;
        color c=n64_lit((i&1)?tip:base,ring[k]*200,FIXF(0.55f),ring[k+2]*200);
        vtx_set(v+i,r[i][0],r[i][1],r[i][2],0,0,vcol(c,-1));
    }
    dl_w((G_VTX<<24)|(16u<<12)|(16u<<1),PHYS(v));
    for (i=0; i<8; ++i) {
        unsigned a=i*4, b=(a+4)&31;
        dl_w((G_TRI2<<24)|((b+2)<<16)|((a+2)<<8)|a, ((b+2)<<16)|(a<<8)|b);
    }
    if (ratio) for (i=1; i<7; i+=2) {
        unsigned a=i*4+2;
        dl_w((G_TRI2<<24)|(2<<16)|(a<<8)|(a+4), (2<<16)|((a+4)<<8)|(a+8));
    }
}

/* A short display heading. Join adjacent bits of the font into strokes
 * so a long horizontal bar only needs one quad. */
void n64_logo(int y, int scale, const char *text, color top, color bottom)
{
    int pass, i, row, x0 = (SCREEN_W-n64_text_width(text)*scale)/2;
    for (pass=0; pass<2; ++pass) for (row=0; row<7; ++row) {
        color ink=n64_mix(top,bottom,row*42);
        for (i=0; text[i]; ++i) {
            int ch=text[i], col=0, bits;
            if (ch>='a' && ch<='z') ch-=32;
            if (ch<33 || ch>95) continue;
            bits=FONT[ch-32][row];
            while (col<5) {
                int start=col, x, w;
                if (!(bits & (16>>col))) { ++col; continue; }
                while (col<5 && (bits & (16>>col))) ++col;
                x=x0+(i*6+start)*scale+3-row;
                w=(col-start)*scale+1;
                if (!pass) n64_rect(x-1,y+row*scale-1,w+3,scale+5,RGB(17,28,58));
                else n64_rect(x,y+row*scale,w,scale,ink);
            }
        }
    }
}

/* Optional arcade synth. Write through KSEG1 so AI sees the
 * current samples without a cache flush. Two DMA slots, two aligned buffers.
 * Refill by sample count, independent of the game's rendering cadence. */
#define MUSIC_AI ((volatile unsigned *)0xa4500000u)
static unsigned song_fx, song_left;
void n64_cue(unsigned hz) { song_fx = hz; song_left = 1600; }

void n64_music(const unsigned short notes[16], unsigned tempo)
{
    static short buffers[2][544*2] __attribute__((aligned(16)));
    static unsigned ready, slot, sample, step, melody, bass, fx;
    static unsigned beat, kick, hat=0x84b7;
    unsigned fill;
    if (tempo<1) tempo=1;
    if (tempo>10) tempo=10;
    if (!ready) {
        MUSIC_AI[4] = 3042;   /* NTSC, approximately 16 kHz */
        MUSIC_AI[5] = 15;
        MUSIC_AI[2] = 1;
        ready = 1;
    }
    for (fill=0; fill<2 && !(MUSIC_AI[3] & 0x80000000u); fill++) {
        volatile short *out = (volatile short *)(PHYS(buffers[slot]) | 0xa0000000u);
        unsigned i;
        for (i=0; i<544; i++) {
            /* parallel_n64 emits a host frame on swap and on VI.
             * At 30 game frames/sec there are 267 AI samples per
             * rendered tick. Count samples to keep the beat stable. */
            unsigned note = notes[step], period = tempo*267;
            unsigned root = notes[step & 12];
            int wave, lead, low, drums=0, cue=0;
            /* Alternate the last phrase, leaving rests for the percussion. */
            if ((beat&16) && step>=12 && note) note = note*3/2;
            melody += note*268435u;
            bass += root * ((step & 3)==3 ? 100663u : 67109u);
            wave = (int)(melody >> 24)-128;
            if (wave<0) wave=-wave;
            lead = note ? (wave-64)*(int)(period-sample)/51 : 0;
            wave = (int)(bass>>24)-128;
            if (wave<0) wave=-wave;
            low = root ? (wave-64)*(int)(period-sample)/72 : 0;
            /* Kick glides down. Alternate snare and short off-beat hats. */
            if (!(step & 3) && sample<1300) {
                kick += (65+(1300-sample)/9)*268435u;
                wave = (int)(kick>>24)-128;
                if (wave<0) wave=-wave;
                drums=(wave-64)*(1300-(int)sample)/26;
            } else {
                int tail = (step&3)==2 ? 940 : 210;
                if ((int)sample<tail) {
                    hat=hat*1664525u+1013904223u;
                    drums=((int)(hat>>24)-128)*(tail-(int)sample)/42;
                }
            }
            if (song_left) {
                fx += (song_fx + song_left/15)*268435u;
                wave=(int)(fx>>24)-128;
                if (wave<0) wave=-wave;
                cue=(wave-64)*(int)song_left--/16;
            }
            *out++ = low+lead+drums+cue*3/4;
            *out++ = low+lead*3/4+drums*3/4+cue;
            if (++sample>=period) { sample=0; step=(++beat)&15; }
        }
        MUSIC_AI[0] = PHYS(buffers[slot]);
        MUSIC_AI[1] = sizeof buffers[slot];
        slot ^= 1;
    }
}
