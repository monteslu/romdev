/* psx.h - PlayStation (R3000) 3D helper lib for romdev.
 *
 * A small but real PS1 renderer, the way the console is actually driven:
 *   - a 16.16 fixed-point 3D front end (camera, model transform, frustum clip,
 *     perspective projection, back-face cull, directional light, depth-cue fog)
 *   - a GPU back end that builds PRIMITIVE PACKETS into an ORDERING TABLE (a
 *     depth-bucketed linked list) and sends it to the GPU with a DMA, exactly
 *     like a commercial game: Gouraud triangles/quads, affine textured quads
 *     from VRAM texture pages, semi-transparent polygons, 2D rectangles
 *   - double buffering in VRAM (two 320x240 buffers, swapped on vertical blank)
 *   - a HUD layer with a built-in 8x8 font
 * No BIOS calls, no SDK: every register write is in psx.c for you to read.
 *
 * Build: build({ platform:"ps1", language:"c" }). Output is a PS-EXE loaded at
 * 0x80010000; main() loops forever.
 *
 * A frame looks like this:
 *     psx_clear(RGB(40,80,160));          // start the frame (or psx_backdrop)
 *     psx_camera(...); psx_model(...);    // 3D state
 *     psx_box(...); psx_gquad(...);       // 3D primitives, ANY order (sorted)
 *     psx_blend(1); ...; psx_blend(0);    // half-transparent ones
 *     psx_text(8, 8, "SCORE", RGB(255,255,255));   // HUD, drawn on top
 *     psx_vsync();                        // send to the GPU, wait, swap
 *
 * Coordinates: x right, y up, z into the screen. Angles are binary: FIX(256)
 * is one full turn. A polygon is visible when its vertices run clockwise on
 * screen (psx_cull(0) draws both sides).
 */
#ifndef ROMDEV_PSX_H
#define ROMDEV_PSX_H

/* ── fixed-point (16.16) ── */
typedef int fix; /* 16.16 */
#define FIX(n)   ((fix)((n) << 16))
#define FIXF(f)  ((fix)((f) * 65536.0f))
#define FMUL(a,b) ((fix)(((long long)(a) * (b)) >> 16))
#define FDIV(a,b) ((fix)(((long long)(a) << 16) / (b)))
#define F2I(a)   ((a) >> 16)

typedef struct { fix x, y, z; } Vec3;

/* ── GPU ports ── */
#define GP0 (*(volatile unsigned int*)0x1F801810)
#define GP1 (*(volatile unsigned int*)0x1F801814)

/* ── pad (digital, active-HIGH: bit set = pressed) ── */
#define PAD_SELECT   (1u<<0)
#define PAD_START    (1u<<3)
#define PAD_UP       (1u<<4)
#define PAD_RIGHT    (1u<<5)
#define PAD_DOWN     (1u<<6)
#define PAD_LEFT     (1u<<7)
#define PAD_L1       (1u<<10)
#define PAD_R1       (1u<<11)
#define PAD_TRIANGLE (1u<<12)
#define PAD_CIRCLE   (1u<<13)
#define PAD_CROSS    (1u<<14)
#define PAD_SQUARE   (1u<<15)
/* the two face buttons every example uses, named the same on PS1 and N64 */
#define PAD_ACTION   PAD_CROSS
#define PAD_ALT      PAD_SQUARE

/* ── colour: 24-bit, GPU-native byte order (blue high). Always build with RGB(). ── */
typedef unsigned int color;
#define RGB(r,g,b) (((unsigned int)(b)<<16)|((unsigned int)(g)<<8)|(unsigned int)(r))
color psx_mix(color a, color b, int t);   /* blend a toward b, t = 0..256 */

#define SCREEN_W 320
#define SCREEN_H 240

/* ── frame ── */
void psx_init(void);
void psx_clear(color c);                  /* start a frame, fill the background */
/* a vertical gradient band on the background layer (sky, floor glow, ...) */
void psx_backdrop(int y0, int y1, color top, color bottom);
int  psx_horizon(void);                   /* screen y of the horizon for the current camera */
void psx_vsync(void);                     /* submit the frame, wait for vblank, swap buffers */
extern unsigned int psx_frame;            /* frames presented so far (a free-running clock) */

/* ── HUD / 2D layer (drawn on top of the 3D scene, in call order) ── */
void psx_rect(int x, int y, int w, int h, color c);
void psx_grect(int x, int y, int w, int h, color top, color bottom);
void psx_panel(int x, int y, int w, int h, color c);   /* half-transparent rectangle */
void psx_tri2d(int x0,int y0,int x1,int y1,int x2,int y2,color c);
void psx_text(int x, int y, const char *s, color c);           /* 8x8 cells */
void psx_text_big(int x, int y, int scale, const char *s, color c);
void psx_number(int x, int y, unsigned int value, color c);    /* decimal, 8x8 cells */
int  psx_text_width(const char *s);       /* pixels at scale 1 */

/* ── input ── */
unsigned int psx_pad(void);          /* current buttons (active-high) */
int psx_pressed(unsigned int mask);  /* 1 if any of mask is held */

/* ── 3D state ── */
/* camera: eye position + yaw (around Y) + pitch (around X; negative looks down). */
void psx_camera(fix ex, fix ey, fix ez, fix yaw, fix pitch);
/* model transform applied to every following 3D vertex: yaw then translate. */
void psx_model(fix tx, fix ty, fix tz, fix yaw);
/* one directional light (direction TOWARD the light, any length) + ambient 0..255. */
void psx_light(fix dx, fix dy, fix dz, int ambient);
/* depth-cue fog: colours fade to `c` between camera distance `near` and `far`;
   polygons wholly beyond `far` are skipped. far <= near turns fog off. */
void psx_fog(color c, fix near, fix far);
void psx_cull(int on);               /* back-face culling (default on) */
void psx_blend(int on);              /* half-transparent polygons (default off) */
/* what kind of surface the next polygons are. There is no Z-buffer: polygons are
   painter-sorted by distance, and a big floor polygon can sort in front of a
   small thing standing on it. LAYER_GROUND pushes floors back in the sort,
   LAYER_DECAL is for things painted on the floor (road markings, a platform
   top), LAYER_SHADOW for blob shadows on top of those, LAYER_OBJECT (the
   default) is everything else. Keep one floor piece under about 5 units deep
   so the pushes stay larger than the piece. (On N64 the same call picks the
   Z-buffer mode, so examples port unchanged.) */
#define LAYER_OBJECT 0
#define LAYER_DECAL  1
#define LAYER_GROUND 2
#define LAYER_SHADOW 3
void psx_layer(int layer);

/* ── 3D primitives (vertices in model space) ── */
void psx_gtri(Vec3 a, Vec3 b, Vec3 c, color ca, color cb, color cc);              /* Gouraud */
void psx_gquad(Vec3 a, Vec3 b, Vec3 c, Vec3 d, color ca, color cb, color cc, color cd);
/* textured quad: the whole 32x32 texture `tex` mapped a=top-left, b=top-right,
   c=bottom-right, d=bottom-left, multiplied by the Gouraud colours (RGB(128,128,128)
   leaves the texture unchanged, brighter values brighten it). Transparent texels
   are skipped, so this is also the cutout/sprite primitive. */
void psx_tquad(int tex, Vec3 a, Vec3 b, Vec3 c, Vec3 d, color ca, color cb, color cc, color cd);
/* a lit box centred on the model origin (half extents hx,hy,hz): 6 flat faces
   shaded by psx_light. */
void psx_box(fix hx, fix hy, fix hz, color c);
/* a camera-facing textured quad standing on (x,y,z) in WORLD space, w wide, h tall. */
void psx_billboard(int tex, fix x, fix y, fix z, fix w, fix h, color c);
/* light a colour for a surface with unit normal (nx,ny,nz) in model space. */
color psx_lit(color c, fix nx, fix ny, fix nz);
/* flat single-colour polygons (the simplest call; kept from the first lib) */
void psx_tri3d(Vec3 a, Vec3 b, Vec3 c, color col);
void psx_quad3d(Vec3 a, Vec3 b, Vec3 c, Vec3 d, color col);
void psx_tri3d_nc(Vec3 a, Vec3 b, Vec3 c, color col);    /* no back-face cull */
void psx_quad3d_nc(Vec3 a, Vec3 b, Vec3 c, Vec3 d, color col);

/* ── textures: 32x32 texels, 15-bit colour, uploaded to a VRAM texture page ── */
#define TEX_SIZE 32
#define TEX_SLOTS 16
typedef unsigned short texel;
/* opaque texel (bit 15 set so pure black stays opaque) and the transparent texel */
#define TEXEL(r,g,b) ((texel)(0x8000u | (((b)>>3)<<10) | (((g)>>3)<<5) | ((r)>>3)))
#define TEXEL_CLEAR  ((texel)0)
void psx_texture(int slot, const texel *pixels);   /* TEX_SIZE*TEX_SIZE texels, row by row */

/* ── misc ── */
fix psx_sin(fix a);   /* binary angle: FIX(256) = one full turn */
fix psx_cos(fix a);
unsigned int psx_rand(void);
void psx_srand(unsigned int seed);

/* Optional scene helpers. Draw the skyline after clear, before 3D.
 * Pan is a pixel offset. Marquee fits up to 12 uppercase characters. */
void psx_skyline(int horizon, int pan, color sky, color haze, color lamps);
void psx_marquee(const char *title, const char *tip, color accent);

/* Optional music. Supply 16 pitches in Hz (0 = rest), tempo 1..10 ticks.
 * Call once per frame. A cue plays over the song. */
void psx_music(const unsigned short notes[16], unsigned tempo);
void psx_cue(unsigned hz);

#endif
