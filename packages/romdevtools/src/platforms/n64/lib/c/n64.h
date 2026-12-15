/* n64.h - Nintendo 64 (R4300) 3D helper lib for romdev.
 *
 * A small but real N64 renderer, the way the console is actually driven: every
 * frame the CPU builds a DISPLAY LIST (the F3DEX2 command set the console's
 * graphics microcode speaks) and hands it to the RCP as a graphics task. The
 * RCP does the heavy lifting the PlayStation leaves to the CPU:
 *   - hardware transform: vertices go through a projection + modelview matrix
 *   - a Z-BUFFER: draw solid polygons in any order
 *   - perspective-correct, bilinear-filtered textures
 *   - Gouraud shading, per-vertex fog, alpha blending and decal polygons
 * On top of that this lib keeps a 16.16 fixed-point camera/model front end, a
 * directional light, and a HUD layer with a built-in font (textured rectangles).
 * No SDK and no Nintendo code: every command is written out in n64.c.
 *
 * Build: build({ platform:"n64", language:"c" }) -> a bootable .z64.
 *
 * A frame looks like this (keep this order: the Z-buffer sorts solid polygons,
 * but the background, half-transparent polygons and the HUD draw in call order):
 *     n64_clear(RGB(40,80,160));          // start the frame (then n64_backdrop)
 *     n64_camera(...); n64_model(...);    // 3D state
 *     n64_box(...); n64_gquad(...);       // solid 3D primitives, any order
 *     n64_blend(1); ...; n64_blend(0);    // half-transparent ones, after the solid
 *     n64_text(8, 8, "SCORE", RGB(255,255,255));   // HUD last
 *     n64_flip();                         // run the display list, wait, present
 *
 * Coordinates: x right, y up, z into the screen. Angles are binary: FIX(256)
 * is one full turn. A polygon is visible when its vertices run clockwise on
 * screen (n64_cull(0) draws both sides).
 */
#ifndef ROMDEV_N64_H
#define ROMDEV_N64_H

typedef int fix; /* 16.16 */
#define FIX(n)   ((fix)((n) << 16))
#define FIXF(f)  ((fix)((f) * 65536.0f))
#define FMUL(a,b) ((fix)(((long long)(a) * (b)) >> 16))
#define FDIV(a,b) ((fix)(((long long)(a) << 16) / (b)))
#define F2I(a)   ((a) >> 16)

typedef struct { fix x, y, z; } Vec3;

#define SCREEN_W 320
#define SCREEN_H 240

/* ── colour: 32-bit RGBA, the vertex colour format. Always build with RGB(). ── */
typedef unsigned int color;
#define RGB(r,g,b) (((unsigned int)(r)<<24)|((unsigned int)(g)<<16)|((unsigned int)(b)<<8)|0xFFu)
color n64_mix(color a, color b, int t);   /* blend a toward b, t = 0..256 */

/* controller buttons (bit set = pressed). n64_pad() also turns the analog stick
   into the four direction bits, so the stick and the D-pad both steer. */
#define PAD_A      0x8000
#define PAD_B      0x4000
#define PAD_Z      0x2000
#define PAD_START  0x1000
#define PAD_UP     0x0800
#define PAD_DOWN   0x0400
#define PAD_LEFT   0x0200
#define PAD_RIGHT  0x0100
#define PAD_L      0x0020
#define PAD_R      0x0010
/* the two face buttons every example uses, named the same on PS1 and N64 */
#define PAD_ACTION PAD_A
#define PAD_ALT    PAD_B

/* ── frame ── */
void n64_init(void);
void n64_clear(color c);                  /* start a frame: clear colour + Z-buffer */
/* a vertical gradient band behind the 3D scene (sky, floor glow, ...) */
void n64_backdrop(int y0, int y1, color top, color bottom);
int  n64_horizon(void);                   /* screen y of the horizon for the current camera */
void n64_flip(void);                      /* run the display list, wait for vertical blank */
#define n64_vsync n64_flip
extern unsigned int n64_frame;            /* frames presented so far (a free-running clock) */

/* ── HUD / 2D layer (call after the 3D scene; drawn in call order) ── */
void n64_rect(int x, int y, int w, int h, color c);
void n64_grect(int x, int y, int w, int h, color top, color bottom);
void n64_panel(int x, int y, int w, int h, color c);   /* half-transparent rectangle */
void n64_tri2d(int x0,int y0,int x1,int y1,int x2,int y2,color c);
void n64_text(int x, int y, const char *s, color c);           /* 8x8 cells */
void n64_text_big(int x, int y, int scale, const char *s, color c);
void n64_number(int x, int y, unsigned int value, color c);    /* decimal, 8x8 cells */
int  n64_text_width(const char *s);       /* pixels at scale 1 */

/* ── input ── */
unsigned int n64_pad(void);
int n64_pressed(unsigned int mask);
int n64_stick_x(void);                    /* analog stick, about -80..80 (after n64_pad) */
int n64_stick_y(void);

/* ── 3D state ── */
/* camera: eye position + yaw (around Y) + pitch (around X; negative looks down). */
void n64_camera(fix ex, fix ey, fix ez, fix yaw, fix pitch);
/* model transform applied to every following 3D vertex: yaw then translate. */
void n64_model(fix tx, fix ty, fix tz, fix yaw);
/* one directional light (direction TOWARD the light, any length) + ambient 0..255. */
void n64_light(fix dx, fix dy, fix dz, int ambient);
/* hardware fog: colours fade to `c` between camera distance `near` and `far`.
   far <= near turns fog off. */
void n64_fog(color c, fix near, fix far);
void n64_cull(int on);               /* back-face culling (default on) */
void n64_blend(int on);              /* half-transparent polygons (default off) */
/* what kind of surface the next polygons are. Everything is Z-buffered, so only
   LAYER_DECAL and LAYER_SHADOW matter here: they draw polygons lying exactly ON
   another surface (road markings, a platform top, blob shadows) in the RDP
   decal mode, without Z-fighting. (On PS1 the same call drives the painter
   sort, so examples port unchanged.) */
#define LAYER_OBJECT 0
#define LAYER_DECAL  1
#define LAYER_GROUND 2
#define LAYER_SHADOW 3
void n64_layer(int layer);

/* ── 3D primitives (vertices in model space) ── */
void n64_gtri(Vec3 a, Vec3 b, Vec3 c, color ca, color cb, color cc);              /* Gouraud */
void n64_gquad(Vec3 a, Vec3 b, Vec3 c, Vec3 d, color ca, color cb, color cc, color cd);
/* textured quad: the whole 32x32 texture `tex` mapped a=top-left, b=top-right,
   c=bottom-right, d=bottom-left, multiplied by the Gouraud colours. RGB(128,128,128)
   leaves the texture unchanged (the PS1 convention, so examples port; darker
   values darken it). Transparent texels are skipped: also the cutout primitive. */
void n64_tquad(int tex, Vec3 a, Vec3 b, Vec3 c, Vec3 d, color ca, color cb, color cc, color cd);
/* a lit box centred on the model origin (half extents hx,hy,hz). */
void n64_box(fix hx, fix hy, fix hz, color c);
/* a camera-facing textured quad standing on (x,y,z) in WORLD space, w wide, h tall. */
void n64_billboard(int tex, fix x, fix y, fix z, fix w, fix h, color c);
/* light a colour for a surface with unit normal (nx,ny,nz) in model space. */
color n64_lit(color c, fix nx, fix ny, fix nz);
/* flat single-colour polygons (the simplest call; kept from the first lib) */
void n64_tri3d(Vec3 a, Vec3 b, Vec3 c, color col);
void n64_quad3d(Vec3 a, Vec3 b, Vec3 c, Vec3 d, color col);
void n64_tri3d_nc(Vec3 a, Vec3 b, Vec3 c, color col);    /* no back-face cull */
void n64_quad3d_nc(Vec3 a, Vec3 b, Vec3 c, Vec3 d, color col);

/* ── textures: 32x32 texels, 16-bit RGBA 5551, loaded into TMEM when used ── */
#define TEX_SIZE 32
#define TEX_SLOTS 16
typedef unsigned short texel;
#define TEXEL(r,g,b) ((texel)((((r)>>3)<<11) | (((g)>>3)<<6) | (((b)>>3)<<1) | 1))
#define TEXEL_CLEAR  ((texel)0)
void n64_texture(int slot, const texel *pixels);   /* TEX_SIZE*TEX_SIZE texels, row by row */

/* ── misc ── */
fix n64_sin(fix a);   /* binary angle: FIX(256) = one full turn */
fix n64_cos(fix a);
unsigned int n64_rand(void);
void n64_srand(unsigned int seed);

/* Open-bottom octagonal solid. Radius at the top is ratio times the
 * base radius. Use 0 for a cone, FIX(1) for a cylinder. */
void n64_taper(fix rx, fix rz, fix height, fix ratio, color base, color tip);
/* Slanted gradient lettering centered on the screen. */
void n64_logo(int y, int scale, const char *text, color top, color bottom);

/* Optional music. Supply 16 pitches in Hz (0 = rest), tempo 1..10 ticks.
 * Call once per frame. A cue plays over the song. */
void n64_music(const unsigned short notes[16], unsigned tempo);
void n64_cue(unsigned hz);

#endif
