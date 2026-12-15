/*
 * sports/main.c - FROST CUP: 3D Nintendo 64 air hockey.
 *
 * You hold the near mallet, the computer the far one. Knock the puck into the
 * goal mouth at the far end and keep it out of yours. The puck keeps the speed
 * you hit it with, bounces off the boards, and gets faster through a rally.
 * First to 7 wins.
 *
 * What it shows off:
 *   - an arena in perspective: a textured table, lit boards and goal frames,
 *     painted lines, snow-covered slopes with trees, blob shadows
 *   - circle-against-circle collision with the mallet's own velocity added to
 *     the bounce, a computer opponent that tracks and strikes
 *   - a match flow: serve, rally, goal, first to 7
 *
 * Controls: D-pad moves your mallet (all four directions, your half only),
 * A lunges. Hold B for a wider, slower guard. START begins and restarts.
 *
 * Coordinates: the table is 12 wide (x from -6 to 6) and 24 long (z from -12
 * at your end to 12 at the far end). The goal mouths are 4.4 wide.
 */
#include "n64.h"

#define FPS       30
#define HALF_W    FIX(6)
#define HALF_L    FIX(12)
#define GOAL_HALF FIXF(2.2f)
#define MALLET_R  FIXF(0.95f)
#define PUCK_R    FIXF(0.5f)
#define WIN_SCORE 7

enum { TITLE, SERVE, RALLY, GOAL, OVER };
enum { TEX_TABLE };

static const color DARK = RGB(14, 16, 34), BOARD = RGB(38, 71, 147);

static int guard, dash;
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
    for (y = 0; y < TEX_SIZE; y++) for (x = 0; x < TEX_SIZE; x++) {       /* table: pale blue with air holes */
        int n = (int)(n64_rand() & 7), hole = ((x & 7) == 3 && (y & 7) == 3), edge = (x == 0 || y == 0);
        texel t = TEXEL(174 + n + (x+y)/2, 218 + n, 249);
        if (hole) t = TEXEL(150, 170, 200);
        if (edge) t = TEXEL(169, 207, 236);
        tex[y * TEX_SIZE + x] = t;
    }
    n64_texture(TEX_TABLE, tex);
}

/* ── GAME LOGIC (clay): rules, physics and tuning - reshape freely ── */

static void place_serve(int toward_you)
{
    px = 0; pz = toward_you ? FIX(-3) : FIX(3); pvx = 0; pvz = 0;
    mx = 0; mz = FIX(-9); cx = 0; cz = FIX(9); mvx = mvz = cvx = cvz = 0;
    state = SERVE; wait = FPS;
}

static void new_match(void) { guard=dash=0; score_you = score_cpu = 0; place_serve(1); }

/* push the puck out of a mallet and bounce it, adding the mallet's own motion */
static void hit(fix ax, fix az, fix avx, fix avz)
{
    fix dx = px - ax, dz = pz - az, d2 = FMUL(dx, dx) + FMUL(dz, dz), reach = MALLET_R + PUCK_R, d, nx, nz, rel, sp;
    if (guard && az<0) reach+=FIXF(0.34f);
    if (d2 >= FMUL(reach, reach)) return;
    d = fsqrt(d2);
    if (d < FIXF(0.05f)) { dx = 0; dz = FIX(1); d = FIX(1); }
    nx = FDIV(dx, d); nz = FDIV(dz, d);
    px = ax + FMUL(nx, reach); pz = az + FMUL(nz, reach);             /* separate */
    rel = FMUL(pvx - avx, nx) + FMUL(pvz - avz, nz);                  /* closing speed along the normal */
    if (rel < 0) {
        n64_cue(az < 0 ? 494 : 370);
        pvx -= FMUL(nx, rel) * 2; pvz -= FMUL(nz, rel) * 2;           /* reflect */
        pvx += FMUL(avx, FIXF(0.6f)); pvz += FMUL(avz, FIXF(0.6f));   /* and take some of the swing */
    }
    sp = fsqrt(FMUL(pvx, pvx) + FMUL(pvz, pvz));
    if (sp > FIXF(0.62f)) { pvx = FMUL(pvx, FDIV(FIXF(0.62f), sp)); pvz = FMUL(pvz, FDIV(FIXF(0.62f), sp)); }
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
    /* your mallet (the title screen plays it by itself) */
    if (demo) computer(&mx, &mz, -1, FIXF(0.17f));
    else {
        /* A short lunge has a recovery window. */
        fix pace,radius;
        if (dash) dash--;
        guard = (pad & PAD_ALT) && dash<=25;
        pace = guard ? FIXF(0.14f) : FIXF(0.3f);
        radius = MALLET_R + (guard ? FIXF(0.34f) : 0);
        if (!guard && !dash && (pad & PAD_ACTION) && !(prev_pad & PAD_ACTION)) { dash=30; n64_cue(660); }
        if (pad & PAD_LEFT) mx -= pace;
        if (pad & PAD_RIGHT) mx += pace;
        if (pad & PAD_UP) mz += pace;
        if (pad & PAD_DOWN) mz -= pace;
        if (dash>25) mz+=FIXF(0.38f);
        mx = clampf(mx, -HALF_W+radius, HALF_W-radius);
        mz = clampf(mz, -HALF_L+radius, -radius);
    }
    mvx = mx - ox; mvz = mz - oz;

    /* the computer sharpens up as you score */
    ox = cx; oz = cz;
    computer(&cx, &cz, 1, FIXF(0.15f) + FIXF(0.012f) * score_you);
    cvx = cx - ox; cvz = cz - oz;

    if (state == SERVE) { if (--wait <= 0) { state = RALLY; pvz = pz < 0 ? FIXF(-0.12f) : FIXF(0.12f); pvx = FIXF(0.05f); } return; }
    if (state == GOAL) { if (--wait <= 0) { if (score_you >= WIN_SCORE || score_cpu >= WIN_SCORE) { state = OVER; } else place_serve(last_scorer == 0); } }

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
                    n64_cue(last_scorer == 0 ? 988 : 147); state = GOAL; wait = 2 * FPS;
                }
            } else { pz = pz > 0 ? HALF_L - PUCK_R : -HALF_L + PUCK_R; pvz = -pvz; }
        }
    } else if (fabs_(pz) > HALF_L + FIX(2)) { pvx = pvz = 0; }
}

/* ── HARDWARE IDIOM: frame order and surface layers ── */
/* needs: every frame goes clear -> backdrop -> solid 3D -> half-transparent 3D -> HUD ->
   n64_flip, and floors / things painted on them / blob shadows are tagged with n64_layer.
   The PS1 sorts polygons by distance (the layer nudges the sort); the N64 has a Z-buffer
   (the layer picks its decal mode). Keep both rules and the same code draws right on both. */
static void box_at(fix x, fix y, fix z, fix hx, fix hy, fix hz, color c)
{ n64_model(x, y, z, 0); n64_box(hx, hy, hz, c); }

static void shadow_at(fix x, fix z, fix r)
{
    n64_model(x, FIXF(0.03f), z, 0);
    n64_layer(LAYER_SHADOW); n64_blend(1);
    n64_taper(r,r,0,FIX(1),RGB(12,48,104),RGB(12,48,104));
    n64_blend(0); n64_layer(LAYER_OBJECT);
}

static void draw_mallet(fix x, fix z, color c)
{
    fix radius=MALLET_R+(guard && z<0 ? FIXF(0.34f) : 0);
    color rim=guard && z<0 ? RGB(137,255,111) : RGB(248,251,255);
    shadow_at(x+FIXF(0.12f),z-FIXF(0.11f),radius);
    n64_model(x,FIXF(0.06f),z,0);
    n64_taper(radius,radius,FIXF(0.33f),FIXF(0.92f),RGB(27,39,76),c);
    n64_model(x,FIXF(0.4f),z,0);
    n64_taper(radius*4/5,radius*4/5,FIXF(0.07f),FIX(1),rim,rim);
    n64_model(x,FIXF(0.47f),z,0);
    n64_taper(FIXF(0.49f),FIXF(0.49f),FIXF(0.58f),FIXF(0.72f),c,n64_mix(c,rim,73));
}

static void draw_world(void)
{
    int i, k;
    color line = RGB(60, 110, 220), red = RGB(220, 60, 60);
    fix sway = FMUL(n64_sin(FIX(clock)), FIXF(0.6f));          /* the camera breathes a little */

    n64_camera(sway + (px >> 3), FIXF(10.5f), FIX(-21), 0, FIX(-17));
    n64_clear(DARK);
    /* Aurora in narrow gradient bands behind a double row of snowy firs. */
    n64_backdrop(0,92,RGB(15,26,77),RGB(110,207,222));
    for (i=0;i<64;++i) {
        int h=56+F2I(14*n64_sin(FIX(clock+i*5)))+F2I(7*n64_cos(FIX(i*11-clock)));
        n64_grect(i*5,0,5,h,RGB(19,26,88),RGB(61,238,201));
        n64_grect(i*5,h,5,92-h,RGB(61,238,201),RGB(110,134,210));
    }
    n64_backdrop(92,240,RGB(211,238,250),RGB(114,156,213));
    for (i=0;i<76;++i) n64_rect((i*71+i*i*13+clock/3)%320,(i*53+clock)%235,2,2,RGB(250,254,255));
    n64_fog(0,0,0);
    for (k=-1;k<=1;k+=2) for (i=0;i<11;++i) {
        fix x=k*FIX(10+i%3*2),z=FIX(-12+i*4),h=FIX(5+(i*7)%4);
        n64_model(x,FIX(-1),z,0);
        n64_taper(FIX(3),FIX(3),h,0,RGB(26,45,90),RGB(65,169,168));
        n64_model(x,h/3,z,0);
        n64_taper(FIXF(2.1f),FIXF(2.1f),h*2/3,0,RGB(159,203,245),RGB(244,254,255));
    }
    n64_model(0,0,0,0);
    n64_layer(LAYER_GROUND);
    /* the table: 6 x 8 textured tiles, brighter under the centre lights */
    for (i = 0; i < 8; i++)
        for (k = 0; k < 6; k++) {
            fix x = FIX(k * 2 - 6), z = FIX(i * 3 - 12);
            int a = 116 + (i == 3 || i == 4 ? 12 : 0), b = 116 + (i == 2 || i == 3 || i == 4 || i == 5 ? 12 : 0);
            n64_tquad(TEX_TABLE, V(x, 0, z + FIX(3)), V(x + FIX(2), 0, z + FIX(3)), V(x + FIX(2), 0, z), V(x, 0, z),
                      RGB(a, a, a), RGB(a, a, a), RGB(b, b, b), RGB(b, b, b));
        }
    /* painted lines: centre line, two goal creases */
    n64_layer(LAYER_DECAL);
    n64_gquad(V(-HALF_W, FIXF(0.02f), FIXF(0.3f)), V(HALF_W, FIXF(0.02f), FIXF(0.3f)), V(HALF_W, FIXF(0.02f), FIXF(-0.3f)), V(-HALF_W, FIXF(0.02f), FIXF(-0.3f)), red, red, red, red);
    for (k = -1; k <= 1; k += 2) {
        fix z0 = k * FIXF(11.9f), z1 = k * FIXF(9.6f), a = k > 0 ? z0 : z1, b = k > 0 ? z1 : z0;
        n64_gquad(V(-GOAL_HALF, FIXF(0.02f), a), V(GOAL_HALF, FIXF(0.02f), a), V(GOAL_HALF, FIXF(0.02f), b), V(-GOAL_HALF, FIXF(0.02f), b),
                  n64_mix(line, RGB(255, 255, 255), 150), n64_mix(line, RGB(255, 255, 255), 150), line, line);
    }
    n64_layer(LAYER_OBJECT);

    /* Center circle and face-off spots. */
    n64_layer(LAYER_DECAL);
    n64_model(0,FIXF(0.04f),0,0);
    n64_taper(FIX(2),FIX(2),0,FIX(1),line,line);
    n64_model(0,FIXF(0.06f),0,0);
    n64_taper(FIXF(1.83f),FIXF(1.83f),0,FIX(1),RGB(163,206,242),RGB(212,238,255));
    for (i=-1;i<=1;i+=2) for (k=-1;k<=1;k+=2) {
        n64_model(FIX(i*3),FIXF(0.04f),FIX(k*6),0);
        n64_taper(FIXF(0.25f),FIXF(0.25f),0,FIX(1),red,red);
    }
    n64_layer(LAYER_OBJECT);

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

    draw_mallet(cx, cz, RGB(240, 190, 50));
    if (state != GOAL || (wait & 8)) {                     /* the puck fades in and out after a goal */
        shadow_at(px + FIXF(0.12f), pz - FIXF(0.12f), FIXF(0.55f));
        n64_model(px, FIXF(0.14f), pz, FIX(clock * 5));
        n64_taper(PUCK_R,PUCK_R,FIXF(0.17f),FIX(1),RGB(4,10,30),RGB(33,33,55));
        n64_model(px, FIXF(0.28f), pz, FIX(clock * 5));
        n64_taper(FIXF(0.32f),FIXF(0.32f),FIXF(0.05f),FIX(1),red,red);
    }
    draw_mallet(mx, mz, RGB(60, 190, 240));
}

static void draw_hud(void)
{
    n64_panel(8,209,64,21,RGB(18,31,64));
    n64_text(14,213,guard?"GUARD":"DASH",RGB(240,250,255));
    n64_rect(14,223,52*(30-dash)/30,3,guard?RGB(137,255,111):RGB(59,239,229));
    n64_panel(100, 6, 120, 26, RGB(10, 14, 40));
    n64_text(106, 9, "YOU", RGB(110, 210, 250));
    n64_text(190, 9, "CPU", RGB(250, 200, 80));
    { char a[2], b[2]; a[0] = (char)('0' + score_you); a[1] = 0; b[0] = (char)('0' + score_cpu); b[1] = 0;
      n64_text_big(132, 11, 2, a, RGB(255, 255, 255)); n64_text(157, 15, "-", RGB(200, 200, 220)); n64_text_big(170, 11, 2, b, RGB(255, 255, 255)); }
    if (state == GOAL) n64_text_big(118, 60, 3, "GOAL", last_scorer == 0 ? RGB(110, 210, 250) : RGB(250, 200, 80));
    if (state == SERVE) n64_text(136, 44, "READY", RGB(255, 255, 255));
}

/* ── GAME LOGIC (clay): the title / play / game-over state machine ── */
int main(void)
{
    n64_init();
    n64_srand(0x51A9);
    make_textures();
    n64_light(FIXF(-0.3f), FIX(1), FIXF(-0.6f), 120);
    new_match();
    state = RALLY; pvz = FIXF(0.2f); pvx = FIXF(0.1f);
    { int title = 1; prev_pad = 0;
    for (;;) {
        unsigned int pad = n64_pad();
        int start = (pad & PAD_START) && !(prev_pad & PAD_START);
        if (title) {
            /* attract mode: the match plays itself behind the title */
            update(0, 1);
            if (state == OVER) new_match();
            draw_world();
            n64_logo(21,4,"FROST CUP",RGB(255,255,233),RGB(46,209,250));
            n64_panel(54,192,212,34,RGB(10,28,54));
            n64_text(67,199,"A DASH    B GUARD    FIRST TO 7",RGB(255,255,255));
            n64_text(127,213,"PRESS START",n64_mix(RGB(255,255,255),RGB(46,209,250),128+(n64_sin(FIX(n64_frame*4))>>9)));
            if (start) { n64_cue(880); title = 0; new_match(); }
        } else {
            if (state != OVER) update(pad, 0); else clock++;
            draw_world();
            draw_hud();
            if (state == OVER) {
                n64_panel(60, 84, 200, 70, RGB(10, 14, 40));
                n64_text_big(score_you > score_cpu ? 98 : 92, 94, 2, score_you > score_cpu ? "YOU WIN!" : "CPU WINS", score_you > score_cpu ? RGB(110, 230, 160) : RGB(255, 130, 100));
                n64_text(92, 130, "START FOR A REMATCH", RGB(255, 255, 255));
                if (start) new_match();
            }
        }
        /* Lead in Hz. The bass follows the first note of each bar. */
        {
            static const unsigned short song[16] = { 440, 0, 554, 659, 740, 659, 554, 0, 494, 554, 440, 0, 330, 440, 370, 415 };
            n64_music(song, 4);
        }
        prev_pad = pad;
        n64_flip();
    } }
    return 0;
}
