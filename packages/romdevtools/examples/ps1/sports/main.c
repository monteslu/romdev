/*
 * sports/main.c - SLAM COURT: 3D PlayStation air hockey.
 *
 * You hold the near mallet, the computer the far one. Knock the puck into the
 * goal mouth at the far end and keep it out of yours. The puck keeps the speed
 * you hit it with, bounces off the boards, and gets faster through a rally.
 * First to 7 wins.
 *
 * What it shows off:
 *   - an arena in perspective: a textured table, lit boards and goal frames,
 *     painted lines, sloped stands with a crowd texture, blob shadows
 *   - circle-against-circle collision with the mallet's own velocity added to
 *     the bounce, a computer opponent that tracks and strikes
 *   - a match flow: serve, rally, goal, first to 7
 *
 * Controls: D-pad moves your mallet (all four directions, your half only),
 * CROSS lunges; connect in the first five ticks for a smash. Hold
 * SQUARE to guard, exchanging movement speed for a wider mallet.
 * START begins and restarts.
 *
 * Coordinates: the table is 12 wide (x from -6 to 6) and 24 long (z from -12
 * at your end to 12 at the far end). The goal mouths are 4.4 wide.
 */
#include "psx.h"

#define FPS       30
#define HALF_W    FIX(6)
#define HALF_L    FIX(12)
#define GOAL_HALF FIXF(2.2f)
#define MALLET_R  FIXF(0.95f)
#define PUCK_R    FIXF(0.5f)
#define WIN_SCORE 7

enum { TITLE, SERVE, RALLY, GOAL, OVER };
enum { TEX_TABLE, TEX_CROWD };

static const color DARK = RGB(14, 16, 34), BOARD = RGB(94, 59, 173);

static int dash, guard, rally, flash;
static int state, wait, score_you, score_cpu, last_scorer, clock;
static fix px, pz, pvx, pvz;                 /* puck */
static fix mx, mz, mvx, mvz;                 /* your mallet + its velocity */
static fix cx, cz, cvx, cvz;                 /* computer mallet */
static unsigned int prev_pad;
static texel tex[TEX_SIZE * TEX_SIZE];

static Vec3 V(fix x, fix y, fix z) { Vec3 v; v.x = x; v.y = y; v.z = z; return v; }
static fix fabs_(fix a) { return a < 0 ? -a : a; }
static fix clampf(fix v, fix lo, fix hi) { return v < lo ? lo : v > hi ? hi : v; }
/* integer square root of a 16.16 number, result 16.16 */
static fix fsqrt(fix v)
{
    unsigned int r = 0, b = 1u << 30, n = (unsigned)v;
    while (b > n) b >>= 2;
    while (b) { if (n >= r + b) { n -= r + b; r = (r >> 1) + b; } else r >>= 1; b >>= 2; }
    return (fix)(r << 8);
}

/* ── HARDWARE IDIOM: textures are 32x32 texel arrays painted in code at boot and uploaded once ── */
/* needs: a TEX_SIZE*TEX_SIZE texel buffer; TEXEL(r,g,b) for a colour, TEXEL_CLEAR for a hole
   (cutouts); up to TEX_SLOTS textures. Call before the first frame. */
static void make_textures(void)
{
    int x, y;
    for (y = 0; y < TEX_SIZE; y++) for (x = 0; x < TEX_SIZE; x++) {       /* table: indigo with air holes */
        int n = (int)(psx_rand() & 7), hole = ((x & 7) == 3 && (y & 7) == 3), edge = (x == 0 || y == 0);
        texel t = TEXEL(31+n, 37+n, 83+n);
        if (hole) t = TEXEL(139, 174, 246);
        if (edge) t = TEXEL(58, 79, 141);
        tex[y * TEX_SIZE + x] = t;
    }
    psx_texture(TEX_TABLE, tex);
    for (y = 0; y < TEX_SIZE; y++) for (x = 0; x < TEX_SIZE; x++) {       /* crowd: rows of heads and shirts */
        unsigned int r = psx_rand();
        int row = y & 7, head = row < 3 && ((x + (y >> 3) * 2) & 3) < 2;
        texel t = TEXEL(30, 30, 52);
        if (head) t = TEXEL(68+(r&31),52+(r&31),128);
        else if (row >= 3 && row < 7) {
            static const unsigned char SHIRT[4][3] = { {108,35,124}, {43,39,118}, {26,22,68}, {32,137,184} };
            const unsigned char *s = SHIRT[((x >> 2) + (y >> 3) * 3) & 3];
            t = TEXEL(s[0], s[1], s[2]);
        }
        tex[y * TEX_SIZE + x] = t;
    }
    psx_texture(TEX_CROWD, tex);
}

/* ── GAME LOGIC (clay): rules, physics and tuning - reshape freely ── */

static void place_serve(int toward_you)
{
    dash=guard=rally=flash=0;
    px = 0; pz = toward_you ? FIX(-3) : FIX(3); pvx = 0; pvz = 0;
    mx = 0; mz = FIX(-9); cx = 0; cz = FIX(9); mvx = mvz = cvx = cvz = 0;
    state = SERVE; wait = FPS;
}

static void new_match(void) { score_you = score_cpu = 0; place_serve(1); }

/* push the puck out of a mallet and bounce it, adding the mallet's own motion */
static void hit(fix ax, fix az, fix avx, fix avz)
{
    fix dx = px - ax, dz = pz - az, d2 = FMUL(dx, dx) + FMUL(dz, dz), reach = MALLET_R + PUCK_R, d, nx, nz, rel, sp;
    if (guard && az<0) reach+=FIXF(0.38f);
    if (d2 >= FMUL(reach, reach)) return;
    d = fsqrt(d2);
    if (d < FIXF(0.05f)) { dx = 0; dz = FIX(1); d = FIX(1); }
    nx = FDIV(dx, d); nz = FDIV(dz, d);
    px = ax + FMUL(nx, reach); pz = az + FMUL(nz, reach);             /* separate */
    rel = FMUL(pvx - avx, nx) + FMUL(pvz - avz, nz);                  /* closing speed along the normal */
    if (rel < 0) {
        rally++;
        if (az<0 && dash>25) { flash=12; psx_cue(784); }
        else { flash=0; psx_cue(az < 0 ? 494 : 370); }
        pvx -= FMUL(nx, rel) * 2; pvz -= FMUL(nz, rel) * 2;           /* reflect */
        pvx += FMUL(avx, FIXF(0.6f)); pvz += FMUL(avz, FIXF(0.6f));   /* and take some of the swing */
    }
    sp = fsqrt(FMUL(pvx, pvx) + FMUL(pvz, pvz));
    if (flash) {
        pvx=clampf(pvx,-FIXF(0.54f),FIXF(0.54f));
        pvz=FIXF(0.74f);
    } else if (sp > FIXF(0.62f)) {
        pvx = FMUL(pvx, FDIV(FIXF(0.62f), sp)); pvz = FMUL(pvz, FDIV(FIXF(0.62f), sp));
    }
    if (sp < FIXF(0.12f)) { pvx += FMUL(nx, FIXF(0.14f)); pvz += FMUL(nz, FIXF(0.14f)); }
}

/* a computer player for one end of the table (side = 1 far end, -1 near end):
   stay on the goal line while the puck is away; when it is in our half, get
   behind it, line up, then drive through it toward the other goal */
static void computer(fix *ax, fix *az, int side, fix pace)
{
    fix tx, tz, step = pace;
    fix rel = side * pz, mine = side * *az;              /* distances measured toward our own end */
    if (rel > 0 && state == RALLY) {
        if (mine > rel + FIXF(0.9f) && fabs_(*ax - px) < FIXF(0.7f)) { tx = px; tz = side * (rel - FIX(2)); step = pace + FIXF(0.1f); }
        else { tx = px; tz = side * (rel + FIXF(1.7f)); }
    } else { tx = px >> 1; tz = side * FIX(9); }
    *ax += clampf(tx - *ax, -step, step); *az += clampf(tz - *az, -step, step);
    *ax = clampf(*ax, -HALF_W + MALLET_R, HALF_W - MALLET_R);
    if (side > 0) *az = clampf(*az, MALLET_R, HALF_L - MALLET_R);
    else *az = clampf(*az, -HALF_L + MALLET_R, -MALLET_R);
}

static void update(unsigned int pad, int demo)
{
    fix ox = mx, oz = mz;
    clock++;
    if (flash) flash--;
    /* your mallet (the title screen plays it by itself) */
    if (demo) computer(&mx, &mz, -1, FIXF(0.17f));
    else {
        /* A short lunge has a recovery window. */
        fix step;
        guard = (pad & PAD_ALT) && dash<=25;
        step = guard ? FIXF(0.16f) : FIXF(0.3f);
        if (dash) dash--;
        if (!guard && !dash && (pad & PAD_ACTION) && !(prev_pad & PAD_ACTION)) { dash=30; psx_cue(660); }
        if (pad & PAD_LEFT) mx -= step;
        if (pad & PAD_RIGHT) mx += step;
        if (pad & PAD_UP) mz += step;
        if (pad & PAD_DOWN) mz -= step;
        if (dash>25) mz+=FIXF(0.38f);
        mx = clampf(mx, -HALF_W + MALLET_R, HALF_W - MALLET_R);
        mz = clampf(mz, -HALF_L + MALLET_R, -MALLET_R);
    }
    mvx = mx - ox; mvz = mz - oz;

    /* the computer sharpens up as you score */
    ox = cx; oz = cz;
    computer(&cx, &cz, 1, FIXF(0.15f) + FIXF(0.012f) * score_you);
    cvx = cx - ox; cvz = cz - oz;

    if (state == SERVE) { if (--wait <= 0) { state = RALLY; pvz = pz < 0 ? FIXF(-0.12f) : FIXF(0.12f); pvx = FIXF(0.05f); } return; }
    if (state == GOAL) { if (--wait <= 0) { if (score_you >= WIN_SCORE || score_cpu >= WIN_SCORE) { state = OVER; } else place_serve(last_scorer == 0); } return; }

    /* the puck: glide, bounce off the side boards, score or bounce at the ends */
    px += pvx; pz += pvz;
    if (px > HALF_W - PUCK_R) { px = HALF_W - PUCK_R; pvx = -pvx; }
    if (px < -HALF_W + PUCK_R) { px = -HALF_W + PUCK_R; pvx = -pvx; }
    if (state == RALLY) {
        hit(mx, mz, mvx, mvz);
        hit(cx, cz, cvx, cvz);
        if (fabs_(pz) > HALF_L - PUCK_R) {
            if (fabs_(px) < GOAL_HALF - FIXF(0.2f)) {
                if (fabs_(pz) > HALF_L + FIX(1)) {             /* fully in */
                    last_scorer = pz > 0 ? 0 : 1;
                    if (last_scorer == 0) score_you++; else score_cpu++;
                    psx_cue(last_scorer == 0 ? 988 : 147); state = GOAL; wait = 2 * FPS;
                }
            } else { pz = pz > 0 ? HALF_L - PUCK_R : -HALF_L + PUCK_R; pvz = -pvz; }
        }
    } else if (fabs_(pz) > HALF_L + FIX(2)) { pvx = pvz = 0; }
}

/* ── HARDWARE IDIOM: frame order and surface layers ── */
/* needs: every frame goes clear -> backdrop -> solid 3D -> half-transparent 3D -> HUD ->
   psx_vsync, and floors / things painted on them / blob shadows are tagged with psx_layer.
   The PS1 sorts polygons by distance (the layer nudges the sort); the N64 has a Z-buffer
   (the layer picks its decal mode). Keep both rules and the same code draws right on both. */
static void box_at(fix x, fix y, fix z, fix hx, fix hy, fix hz, color c)
{ psx_model(x, y, z, 0); psx_box(hx, hy, hz, c); }

static void shadow_at(fix x, fix z, fix r)
{
    psx_model(x, FIXF(0.03f), z, 0);
    psx_layer(LAYER_SHADOW); psx_blend(1);
    psx_quad3d(V(-r, 0, r), V(r, 0, r), V(r, 0, -r), V(-r, 0, -r), RGB(0, 0, 40));
    psx_blend(0); psx_layer(LAYER_OBJECT);
}

/* An octagonal rim, a bevel and an inset top. Each wedge has a
   vertex on the same ring as its neighbour, so no light leaks through. */
static void disc(fix x, fix y, fix z, fix radius, fix height, color body, color cap)
{
    int i;
    color shade=psx_mix(body,RGB(20,10,57),146);
    psx_model(x,y,z,0);
    psx_cull(0);
    for (i=0;i<8;i++) {
        fix a=FIX(i*32), b=a+FIX(32);
        fix ax=FMUL(radius,psx_cos(a)), az=FMUL(radius,psx_sin(a));
        fix bx=FMUL(radius,psx_cos(b)), bz=FMUL(radius,psx_sin(b));
        Vec3 p=V(ax*4/5,height,az*4/5), q=V(bx*4/5,height,bz*4/5);
        if (i>=4)
            psx_gquad(V(ax,0,az),V(bx,0,bz),q,p,shade,shade,body,body);
        psx_gtri(p,q,V(0,height,0),body,body,cap);
    }
    psx_cull(1);
}

static void draw_mallet(fix x, fix z, color c, fix radius)
{
    shadow_at(x + FIXF(0.2f), z - FIXF(0.2f), radius);
    disc(x,0,z,radius,FIXF(0.42f),c,RGB(255,255,255));
    disc(x,FIXF(0.44f),z,FIXF(0.44f),FIXF(0.51f),RGB(72,74,143),c);
}

static void draw_world(void)
{
    int i, k;
    color line = RGB(55, 95, 217), red = RGB(249, 64, 158);
    fix sway = FMUL(psx_sin(FIX(clock)), FIXF(0.6f));          /* the camera breathes a little */

    psx_camera(sway + (px >> 3), FIXF(10.5f), FIX(-21), 0, FIX(-17));
    psx_clear(DARK);
    psx_skyline(80, F2I(sway*6), DARK, RGB(94,53,180), RGB(99,184,244));
    psx_fog(0, 0, 0);
    psx_model(0, 0, 0, 0);

    /* stands: two sloped banks of crowd either side, one behind the far goal */
    psx_layer(LAYER_GROUND);
    for (i = -3; i < 3; i++)
        for (k = 0; k < 2; k++) {
            fix z0 = FIX(i * 5), z1 = z0 + FIX(5), y0 = FIX(k * 3), y1 = y0 + FIX(3), x0 = FIX(9 + k * 3), x1 = x0 + FIX(3);
            color lo = RGB(110 - k * 20, 110 - k * 20, 120), hi = RGB(84 - k * 20, 84 - k * 20, 100);
            psx_tquad(TEX_CROWD, V(x1, y1, z1), V(x1, y1, z0), V(x0, y0, z0), V(x0, y0, z1), hi, hi, lo, lo);
            psx_tquad(TEX_CROWD, V(-x1, y1, z0), V(-x1, y1, z1), V(-x0, y0, z1), V(-x0, y0, z0), hi, hi, lo, lo);
        }
    for (i = -3; i < 3; i++) {
        fix x0 = FIX(i * 4), x1 = x0 + FIX(4);
        psx_tquad(TEX_CROWD, V(x0, FIX(6), FIX(22)), V(x1, FIX(6), FIX(22)), V(x1, 0, FIX(16)), V(x0, 0, FIX(16)),
                  RGB(70, 70, 90), RGB(70, 70, 90), RGB(100, 100, 112), RGB(100, 100, 112));
    }
    /* the table: 6 x 8 textured tiles, brighter under the centre lights */
    for (i = 0; i < 8; i++)
        for (k = 0; k < 6; k++) {
            fix x = FIX(k * 2 - 6), z = FIX(i * 3 - 12);
            int a = 116 + (i == 3 || i == 4 ? 12 : 0), b = 116 + (i == 2 || i == 3 || i == 4 || i == 5 ? 12 : 0);
            psx_tquad(TEX_TABLE, V(x, 0, z + FIX(3)), V(x + FIX(2), 0, z + FIX(3)), V(x + FIX(2), 0, z), V(x, 0, z),
                      RGB(a, a, a), RGB(a, a, a), RGB(b, b, b), RGB(b, b, b));
        }
    /* painted lines: centre line, two goal creases */
    psx_layer(LAYER_DECAL);
    psx_gquad(V(-HALF_W, FIXF(0.02f), FIXF(0.3f)), V(HALF_W, FIXF(0.02f), FIXF(0.3f)), V(HALF_W, FIXF(0.02f), FIXF(-0.3f)), V(-HALF_W, FIXF(0.02f), FIXF(-0.3f)), red, red, red, red);
    for (k = -1; k <= 1; k += 2) {
        fix z0 = k * FIXF(11.9f), z1 = k * FIXF(9.6f), a = k > 0 ? z0 : z1, b = k > 0 ? z1 : z0;
        psx_gquad(V(-GOAL_HALF, FIXF(0.02f), a), V(GOAL_HALF, FIXF(0.02f), a), V(GOAL_HALF, FIXF(0.02f), b), V(-GOAL_HALF, FIXF(0.02f), b),
                  psx_mix(line, RGB(255, 255, 255), 150), psx_mix(line, RGB(255, 255, 255), 150), line, line);
    }
    psx_layer(LAYER_OBJECT);

    /* LEDs chase along the rails. Cool blue is the player's end. */
    for (k=-1; k<=1; k+=2) for (i=0; i<12; i++) {
        color lamp = i<6 ? RGB(44,218,255) : RGB(252,119,47);
        if ((clock/3+i)%12 == 0) lamp=RGB(255,255,255);
        box_at(k*FIXF(6.34f),FIXF(0.78f),FIX(i*2-11),FIXF(0.21f),FIXF(0.06f),FIXF(0.90f),lamp);
    }

    /* boards: long side rails in three pieces each, end rails either side of the goal mouths */
    for (i = -1; i <= 1; i++) {
        box_at(-HALF_W - FIXF(0.3f), FIXF(0.3f), FIX(i * 8), FIXF(0.3f), FIXF(0.4f), FIX(4), BOARD);
        box_at(HALF_W + FIXF(0.3f), FIXF(0.3f), FIX(i * 8), FIXF(0.3f), FIXF(0.4f), FIX(4), BOARD);
    }
    for (k = -1; k <= 1; k += 2) {
        fix z = k * (HALF_L + FIXF(0.3f)), w = (HALF_W - GOAL_HALF) / 2 + FIXF(0.3f);
        color goalc = k > 0 ? RGB(240, 200, 60) : RGB(70, 200, 240);
        box_at(-GOAL_HALF - w + FIXF(0.0f), FIXF(0.3f), z, w, FIXF(0.4f), FIXF(0.3f), BOARD);
        box_at(GOAL_HALF + w, FIXF(0.3f), z, w, FIXF(0.4f), FIXF(0.3f), BOARD);
        box_at(0, FIXF(0.95f), z + k * FIXF(0.9f), GOAL_HALF, FIXF(0.12f), FIXF(0.12f), goalc);       /* goal back bar */
        box_at(-GOAL_HALF, FIXF(0.5f), z + k * FIXF(0.45f), FIXF(0.12f), FIXF(0.5f), FIXF(0.5f), goalc);
        box_at(GOAL_HALF, FIXF(0.5f), z + k * FIXF(0.45f), FIXF(0.12f), FIXF(0.5f), FIXF(0.5f), goalc);
    }

    draw_mallet(cx, cz, RGB(255,145,46), MALLET_R);
    if (state != GOAL || (wait & 8)) {                     /* the puck fades in and out after a goal */
        shadow_at(px + FIXF(0.12f), pz - FIXF(0.12f), FIXF(0.55f));
        if (state==RALLY) {
            psx_model(0,0,0,0);
            psx_blend(1);
            psx_layer(LAYER_DECAL);
            for (k=1;k<5;k++) {
                fix x=px-k*pvx,z=pz-k*pvz,r=(6-k)*FIXF(0.09f);
                color glow=flash ? RGB(95,238,255) : RGB(215,74,104);
                psx_quad3d(V(x-r,1000,z+r),V(x+r,1000,z+r),V(x+r,1000,z-r),V(x-r,1000,z-r),glow);
            }
            psx_layer(LAYER_OBJECT);
            psx_blend(0);
        }
        disc(px,0,pz,PUCK_R,FIXF(0.28f),RGB(255,89,103),RGB(255,248,165));
    }
    draw_mallet(mx, mz, guard ? RGB(168,252,198) : RGB(57,216,255),
                MALLET_R+(guard ? FIXF(0.38f) : 0));
}

static void draw_hud(void)
{
    psx_panel(100, 6, 120, 26, RGB(10, 14, 40));
    psx_text(106, 9, "YOU", RGB(110, 210, 250));
    psx_text(190, 9, "CPU", RGB(250, 200, 80));
    { char a[2], b[2]; a[0] = (char)('0' + score_you); a[1] = 0; b[0] = (char)('0' + score_cpu); b[1] = 0;
      psx_text_big(132, 11, 2, a, RGB(255, 255, 255)); psx_text(157, 15, "-", RGB(200, 200, 220)); psx_text_big(170, 11, 2, b, RGB(255, 255, 255)); }
    if (state == GOAL) psx_text_big(118, 60, 3, "GOAL", last_scorer == 0 ? RGB(110, 210, 250) : RGB(250, 200, 80));
    psx_panel(6,6,76,26,DARK);
    psx_text(12,10,guard ? "GUARD" : "SMASH",RGB(163,241,255));
    psx_rect(12,22,60-2*dash,4,RGB(60,236,255));
    if (rally) {
        psx_panel(243,6,72,21,DARK);
        psx_text(250,12,"RALLY",RGB(233,209,255));
        psx_number(288,12,rally,RGB(255,241,155));
    }
    if (flash) psx_text(144,44,"SMASH",RGB(137,255,254));
    if (state == SERVE) psx_text(136, 44, "READY", RGB(255, 255, 255));
}

/* ── GAME LOGIC (clay): the title / play / game-over state machine ── */
int main(void)
{
    psx_init();
    psx_srand(0x51A9);
    make_textures();
    psx_light(FIXF(-0.3f), FIX(1), FIXF(-0.6f), 120);
    new_match();
    state = RALLY; pvz = FIXF(0.2f); pvx = FIXF(0.1f);
    { int title = 1; prev_pad = 0;
    for (;;) {
        unsigned int pad = psx_pad();
        int start = (pad & PAD_START) && !(prev_pad & PAD_START);
        if (title) {
            /* attract mode: the match plays itself behind the title */
            update(0, 1);
            if (state == OVER) new_match();
            draw_world();
            psx_marquee("SLAM COURT", "CROSS SMASH   SQUARE GUARD   FIRST TO 7", RGB(67,214,255));
            if (start) { psx_cue(880); title = 0; new_match(); }
        } else {
            if (state != OVER) update(pad, 0); else clock++;
            draw_world();
            draw_hud();
            if (state == OVER) {
                psx_panel(60, 84, 200, 70, RGB(10, 14, 40));
                psx_text_big(score_you > score_cpu ? 98 : 92, 94, 2, score_you > score_cpu ? "YOU WIN!" : "CPU WINS", score_you > score_cpu ? RGB(110, 230, 160) : RGB(255, 130, 100));
                psx_text(92, 130, "START FOR A REMATCH", RGB(255, 255, 255));
                if (start) new_match();
            }
        }
        /* Lead in Hz. The bass follows the first note of each bar. */
        {
            static const unsigned short song[16] = { 440, 0, 554, 659, 740, 659, 554, 0, 494, 554, 440, 0, 330, 440, 370, 415 };
            psx_music(song, 4);
        }
        prev_pad = pad;
        psx_vsync();
    } }
    return 0;
}
