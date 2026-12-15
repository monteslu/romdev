/*
 * platformer/main.c - BLOCK HOP: a 3D PlayStation platformer.
 *
 * Hop across a chain of floating islands above the sea, grab the coins and
 * reach the beacon on the last island. Some islands slide from side to side.
 * Fall in the water and you lose a life; clear the course and the next one is
 * longer and faster.
 *
 * What it shows off:
 *   - free 3D movement with gravity, a variable-height jump and landing on
 *     moving platforms (all 16.16 fixed point)
 *   - lit box models with textured tops, a blob shadow that shows where you
 *     will land, spinning coins, cutout tower billboards, depth-cue fog
 *   - a smooth follow camera and a HUD
 *
 * Controls: D-pad moves (left/right and into/out of the screen), CROSS jumps
 * (hold for a higher jump). Hold SQUARE while descending to catch an
 * updraft for up to half a second. Each landing refills the jets.
 * START begins and restarts.
 *
 * How it works: a course is a list of islands made by a seeded random walk, so
 * every course is reachable by construction (each gap is shorter than a jump).
 * Collision is the classic platformer test: while falling, did the feet cross
 * an island's top inside its footprint this frame?
 */
#include "psx.h"

#define MAX_ISLES 14
#define FPS       30
#define GRAVITY   FIXF(0.034f)
#define JUMP_V    FIXF(0.43f)
#define WALK      FIXF(0.17f)
#define WATER_Y   FIX(-5)

enum { TITLE, PLAY, CLEAR, OVER };
enum { TEX_PAD, TEX_STONE, TEX_SPIRE };

typedef struct {
    fix x, y, z;          /* centre of the top surface */
    fix hx, hz;           /* half size */
    fix home_x, swing;    /* sliders move home_x +- swing */
    int phase, coin;      /* coin: 1 = still there */
} Isle;

static const color SKY_TOP = RGB(17, 8, 62), SKY_LOW = RGB(32, 163, 212);

static Isle isle[MAX_ISLES];
static int isles, state, lives, score, coins, coins_total, level, clock, msg_time;
static fix hx, hy, hz, vx, vy, vz, face, cam_x, cam_y, cam_z;
static int on_isle, last_isle, air_time, walk_anim;
static unsigned int prev_pad, seed;
static texel tex[TEX_SIZE * TEX_SIZE];

static Vec3 V(fix x, fix y, fix z) { Vec3 v; v.x = x; v.y = y; v.z = z; return v; }
static unsigned int rnd(void) { seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5; return seed; }
static fix rnd_range(fix lo, fix hi) { return lo + (fix)(rnd() % (unsigned)(hi - lo)); }

/* ── HARDWARE IDIOM: textures are 32x32 texel arrays painted in code at boot and uploaded once ── */
/* needs: a TEX_SIZE*TEX_SIZE texel buffer; TEXEL(r,g,b) for a colour, TEXEL_CLEAR for a hole
   (cutouts); up to TEX_SLOTS textures. Call before the first frame. */
static void make_textures(void)
{
    int x, y;
    for (y = 0; y < TEX_SIZE; y++) for (x = 0; x < TEX_SIZE; x++) {       /* landing deck */
        int n = psx_rand() & 15, dx = x > 15 ? x-16 : 15-x;
        int dy = y > 15 ? y-16 : 15-y;
        texel t = TEXEL(52+n,70+n,119+n);
        if (dx==15 || dy==15) t=TEXEL(76,243,222);
        else if (dx==13 || dy==13 || dx==0) t=TEXEL(35,36,77);
        if (dx <= 6 && ((y-dx)==9 || (y-dx)==10 || (y-dx)==16)) t=TEXEL(94,234,251);
        if (dx>11 && dy>11) t=TEXEL(236,174,55);
        tex[y*TEX_SIZE+x] = t;
    }
    psx_texture(TEX_PAD, tex);
    for (y = 0; y < TEX_SIZE; y++) for (x = 0; x < TEX_SIZE; x++) {       /* goal: pale stone tiles */
        int n = (int)(psx_rand() & 15), joint = ((x & 15) == 0 || (y & 15) == 0) ? 50 : 0;
        int alt = ((x >> 4) ^ (y >> 4)) & 1 ? 24 : 0;
        tex[y * TEX_SIZE + x] = TEXEL(190 + n - joint + alt, 186 + n - joint + alt, 170 + n - joint);
    }
    psx_texture(TEX_STONE, tex);
    for (y = 0; y < TEX_SIZE; y++) for (x = 0; x < TEX_SIZE; x++) {       /* broadcast tower */
        texel t = TEXEL_CLEAR;
        int d = x>15 ? x-16 : 15-x;
        if (d<2 || (y>6 && d<8) || (y>12 && d<13)) {
            t = x<16 ? TEXEL(27,32,85) : TEXEL(52,56,113);
            if ((y&3)==1 && x%3 && (psx_rand()&3)) t=TEXEL(87,197,230);
            if (y==0 || y==14) t=TEXEL(255,89,150);
        }
        tex[y*TEX_SIZE+x]=t;
    }
    psx_texture(TEX_SPIRE, tex);
}

/* ── GAME LOGIC (clay): rules, physics and tuning - reshape freely ── */

static void build_course(void)
{
    int i;
    isles = 8 + level; if (isles > MAX_ISLES) isles = MAX_ISLES;
    seed = 0xC0FFEEu + (unsigned)level * 7919u;
    coins = 0; coins_total = 0;
    for (i = 0; i < isles; i++) {
        Isle *p = &isle[i], *q = &isle[i ? i - 1 : 0];
        p->hx = rnd_range(FIXF(1.5f), FIXF(2.4f)); p->hz = rnd_range(FIXF(1.5f), FIXF(2.3f));
        p->swing = 0; p->phase = (int)(rnd() & 255); p->coin = 0;
        if (i == 0) { p->x = 0; p->y = 0; p->z = 0; p->hx = FIXF(2.4f); p->hz = FIXF(2.4f); }
        else {
            /* next island: far enough to need a jump, near enough to make it */
            p->z = q->z + q->hz + p->hz + rnd_range(FIXF(1.4f), FIXF(2.3f));
            p->x = q->x + rnd_range(FIX(-3), FIX(3));
            p->y = q->y + rnd_range(FIXF(-0.5f), FIXF(1.1f));
            if (p->y < FIX(-1)) p->y = FIX(-1);
            if (i % 3 == 2 && i < isles - 1) p->swing = FIXF(1.6f) + FIXF(0.2f) * level;
            if (i < isles - 1) { p->coin = 1; coins_total++; }
        }
        p->home_x = p->x;
    }
    isle[isles - 1].hx = FIXF(2.6f); isle[isles - 1].hz = FIXF(2.6f);
}

static int jump_buffer, fuel, gliding;

static void spawn(int at)
{
    fuel = 15; gliding = 0;
    jump_buffer=0; hx = isle[at].x; hz = isle[at].z; hy = isle[at].y + FIX(2);
    vx = vy = vz = 0; on_isle = -1; air_time = 0;
}

static void new_game(void) { level = 0; lives = 3; score = 0; build_course(); last_isle = 0; spawn(0); clock = 0; cam_x = hx; cam_y = hy + FIX(4); cam_z = hz - FIX(8); }

/* update */
static void move_isles(void)
{
    int i;
    for (i = 0; i < isles; i++) {
        Isle *p = &isle[i];
        if (p->swing) {
            fix nx = p->home_x + FMUL(psx_sin(FIX(p->phase) + FIX(clock) * (2 + level / 2)), p->swing);
            if (on_isle == i) hx += nx - p->x;          /* a slider carries whoever stands on it */
            p->x = nx;
        }
    }
}

static void update_hero(unsigned int pad)
{
    int i;
    fix old_y = hy;
    vx = 0; vz = 0;
    if (pad & PAD_LEFT) vx = -WALK;
    if (pad & PAD_RIGHT) vx = WALK;
    if (pad & PAD_UP) vz = WALK;
    if (pad & PAD_DOWN) vz = -WALK;
    if (vx || vz) {
        /* face the way we move: one of 8 directions, as a binary angle */
        static const short DIR[3][3] = { {160, 128, 96}, {192, 0, 64}, {224, 0, 32} };
        face = FIX(DIR[vz > 0 ? 2 : vz < 0 ? 0 : 1][vx > 0 ? 2 : vx < 0 ? 0 : 1]);
        walk_anim += 24;
    }
    if (on_isle >= 0) air_time = 0; else air_time++;
    /* jump: allowed on the ground and for a few frames after walking off an edge */
    if ((pad & PAD_ACTION) && !(prev_pad & PAD_ACTION)) jump_buffer=4;
    else if (jump_buffer) jump_buffer--;
    if (jump_buffer && air_time < 5) { jump_buffer=0; psx_cue(440); vy = JUMP_V; on_isle = -1; air_time = 5; }
    if (!(pad & PAD_ACTION) && vy > FIXF(0.12f)) vy = FIXF(0.12f);      /* released early: cut the jump short */

    hx += vx; hz += vz;
    vy -= GRAVITY;
    gliding = (pad & PAD_ALT) && on_isle < 0 && vy < 0 && fuel;
    if (gliding) {
        if (fuel == 15) psx_cue(550);
        fuel--;
        vy = FIXF(-0.058f);
    }
    if (vy < FIXF(-0.6f)) vy = FIXF(-0.6f);
    hy += vy;

    /* land: falling, and the feet crossed an island top inside its footprint */
    on_isle = -1;
    if (vy <= 0)
        for (i = 0; i < isles; i++) {
            Isle *p = &isle[i];
            if (hx > p->x - p->hx - FIXF(0.25f) && hx < p->x + p->hx + FIXF(0.25f) &&
                hz > p->z - p->hz - FIXF(0.25f) && hz < p->z + p->hz + FIXF(0.25f) &&
                old_y >= p->y - FIXF(0.05f) && hy <= p->y) {
                hy = p->y; vy = 0; on_isle = i; last_isle = i; fuel = 15; gliding = 0;
                break;
            }
        }

    for (i = 0; i < isles; i++) {                       /* coins hover above each island */
        Isle *p = &isle[i];
        fix dx = hx - p->x, dz = hz - p->z, dy = hy + FIXF(0.6f) - (p->y + FIXF(1.3f));
        if (p->coin && dx > FIX(-1) && dx < FIX(1) && dz > FIX(-1) && dz < FIX(1) && dy > FIXF(-1.2f) && dy < FIXF(1.2f)) {
            p->coin = 0; coins++; psx_cue(988); score += 100;
        }
    }
    if (hy < WATER_Y) {                                 /* splash */
        psx_cue(120); if (--lives <= 0) { state = OVER; msg_time = 0; }
        else spawn(last_isle);
    }
    if (on_isle == isles - 1) { state = CLEAR; msg_time = 0; score += 500 + coins * 50; }
}

static void update_camera(fix tx, fix ty, fix tz)
{
    cam_x += (tx - cam_x) >> 3;
    cam_y += (ty + FIXF(3.9f) - cam_y) >> 3;
    cam_z += (tz - FIXF(8.0f) - cam_z) >> 2;
}

/* ── HARDWARE IDIOM: frame order and surface layers ── */
/* needs: every frame goes clear -> backdrop -> solid 3D -> half-transparent 3D -> HUD ->
   psx_vsync, and floors / things painted on them / blob shadows are tagged with psx_layer.
   The PS1 sorts polygons by distance (the layer nudges the sort); the N64 has a Z-buffer
   (the layer picks its decal mode). Keep both rules and the same code draws right on both. */
static void draw_isle(const Isle *p, int goal)
{
    color g = RGB(128, 128, 128);
    /* deck casing, then the suspended reactor */
    psx_layer(LAYER_GROUND);
    psx_model(p->x, p->y - FIXF(0.45f), p->z, 0);
    psx_box(p->hx, FIXF(0.45f), p->hz, goal ? RGB(170, 168, 160) : RGB(74, 61, 148));
    psx_model(p->x, p->y - FIXF(1.5f), p->z, 0);
    psx_box(p->hx - FIXF(0.5f), FIXF(0.6f), p->hz - FIXF(0.5f), goal ? RGB(120, 118, 112) : RGB(23, 22, 83));
    psx_model(p->x,p->y-FIXF(0.63f),p->z,0);
    psx_box(p->hx+FIXF(0.01f),FIXF(0.08f),p->hz+FIXF(0.02f),
            p->swing ? RGB(255,87,162) : RGB(87,242,255));
    /* textured top, a hair above the box */
    psx_layer(LAYER_DECAL);
    psx_model(p->x, p->y + FIXF(0.02f), p->z, 0);
    psx_tquad(goal ? TEX_STONE : TEX_PAD, V(-p->hx, 0, p->hz), V(p->hx, 0, p->hz), V(p->hx, 0, -p->hz), V(-p->hx, 0, -p->hz), g, g, g, g);
    psx_layer(LAYER_OBJECT);
}

static void draw_hero(void)
{
    fix bob = on_isle >= 0 && (vx || vz) ? FMUL(psx_sin(FIX(walk_anim)), FIXF(0.06f)) : 0;
    fix step = on_isle >= 0 ? FMUL(psx_sin(FIX(walk_anim)), FIXF(0.16f)) : FIXF(0.1f);
    fix s = psx_sin(face), c = psx_cos(face);
    int i;
    /* blob shadow on whatever is below, so you can judge a landing */
    for (i = 0; i < isles; i++) {
        const Isle *p = &isle[i];
        if (hx > p->x - p->hx && hx < p->x + p->hx && hz > p->z - p->hz && hz < p->z + p->hz && hy >= p->y - FIXF(0.1f)) {
            fix r = FIXF(0.42f) - ((hy - p->y) >> 4); if (r < FIXF(0.16f)) r = FIXF(0.16f);
            psx_model(hx, p->y + FIXF(0.05f), hz, 0);
            psx_layer(LAYER_SHADOW); psx_blend(1);
            psx_quad3d(V(-r, 0, r), V(r, 0, r), V(r, 0, -r), V(-r, 0, -r), RGB(0, 0, 0));
            psx_blend(0); psx_layer(LAYER_OBJECT);
            break;
        }
    }
    for (i = -1; i <= 1; i += 2) {                      /* feet swing fore and aft */
        fix fx = i * FIXF(0.17f), fz = i * step;
        psx_model(hx + FMUL(fx, c) + FMUL(fz, s), hy + FIXF(0.1f), hz - FMUL(fx, s) + FMUL(fz, c), face);
        psx_box(FIXF(0.13f), FIXF(0.1f), FIXF(0.2f), RGB(248, 81, 99));
    }
    psx_model(hx, hy + FIXF(0.52f) + bob, hz, face);
    psx_box(FIXF(0.3f), FIXF(0.32f), FIXF(0.24f), RGB(251, 167, 61));      /* body */
    /* Glider pods swing opposite the boots, then extend on descent. */
    for (i=-1; i<=1; i+=2) {
        fix arm = i*(gliding ? FIXF(0.59f) : FIXF(0.39f)), offset = -i*step;
        psx_model(hx+FMUL(c,arm)+FMUL(s,offset),hy+FIXF(0.65f)+bob,hz-FMUL(s,arm)+FMUL(c,offset),face);
        psx_box(gliding ? FIXF(0.35f) : FIXF(0.13f),FIXF(0.16f),FIXF(0.15f),RGB(240,243,255));
        if (gliding) {
            fix plume = FIXF(0.58f) + ((clock&1) ? FIXF(0.13f) : 0);
            psx_cull(0);
            psx_gtri(V(-9000,-7000,0),V(9000,-7000,0),V(0,-plume,0),
                     RGB(239,255,255),RGB(79,248,255),RGB(86,64,253));
            psx_cull(1);
        }
    }
    psx_model(hx-FMUL(s,FIXF(0.29f)),hy+FIXF(0.57f)+bob,hz-FMUL(c,FIXF(0.29f)),face);
    psx_box(FIXF(0.20f),FIXF(0.20f),FIXF(0.1f),RGB(37,61,108));
    /* Scarf and visor follow the head even when walking diagonally. */
    psx_model(hx,hy+FIXF(0.84f)+bob,hz,face);
    psx_box(FIXF(0.31f),FIXF(0.075f),FIXF(0.28f),RGB(255,208,38));
    psx_model(hx+FMUL(s,FIXF(0.25f)),hy+FIXF(1.1f)+bob,hz+FMUL(c,FIXF(0.25f)),face);
    psx_box(FIXF(0.23f),FIXF(0.08f),FIXF(0.05f),RGB(20,48,86));
    psx_model(hx, hy + FIXF(1.06f) + bob, hz, face);
    psx_box(FIXF(0.25f), FIXF(0.22f), FIXF(0.24f), RGB(179, 220, 245));   /* head */
    psx_model(hx + FMUL(FIXF(0.06f), s), hy + FIXF(1.32f) + bob, hz + FMUL(FIXF(0.06f), c), face);
    psx_box(FIXF(0.27f), FIXF(0.07f), FIXF(0.3f), RGB(58, 86, 153));      /* cap with a peak */
}

static void draw_world(void)
{
    int i, hor;
    psx_camera(cam_x, cam_y, cam_z, 0, FIX(-11));
    psx_clear(SKY_LOW);
    hor = psx_horizon();
    psx_skyline(hor+40,-F2I(cam_x*5), SKY_TOP, SKY_LOW, RGB(136,255,235));
    /* Spires flank the course. Their bases disappear below the water. */
    psx_fog(SKY_LOW, FIX(12), FIX(52));
    for (i = 0; i < 12; i++) {
        fix z = FIX(i*6+8);
        fix x = FIX((i&1 ? 1 : -1)*(10+(i*7)%6)) + isle[i<isles ? i : isles-1].home_x;
        if (z > cam_z + FIX(8))
            psx_billboard(TEX_SPIRE, x, FIX(-14), z, FIX(6), FIX(13+(i*3)%7), RGB(128,128,128));
    }
    psx_fog(SKY_LOW, FIX(26), FIX(62));

    for (i = 0; i < isles; i++) {
        const Isle *p = &isle[i];
        if (p->z - cam_z < FIX(-4) || p->z - cam_z > FIX(64)) continue;
        draw_isle(p, i == isles - 1);
        if (p->coin) {
            psx_model(p->x, p->y + FIXF(1.3f) + FMUL(psx_sin(FIX(clock * 5 + i * 40)), FIXF(0.12f)), p->z, FIX(clock * 6 + i * 30));
            psx_box(FIXF(0.34f), FIXF(0.34f), FIXF(0.07f), RGB(250, 208, 50));
        }
    }
    /* the beacon on the last island: a pillar with a slowly turning lamp */
    {
        const Isle *p = &isle[isles - 1];
        if (p->z - cam_z < FIX(64)) {
            psx_model(p->x, p->y + FIXF(1.2f), p->z + FIX(1), 0);
            psx_box(FIXF(0.22f), FIXF(1.2f), FIXF(0.22f), RGB(230, 230, 236));
            psx_model(p->x, p->y + FIXF(2.75f), p->z + FIX(1), FIX(clock * 3));
            psx_box(FIXF(0.42f), FIXF(0.36f), FIXF(0.42f), RGB(255, 120, 60));
        }
    }
    draw_hero();
}

static void draw_hud(void)
{
    int i;
    psx_panel(6, 6, 104, 30, RGB(8, 24, 60));
    psx_text(12, 10, "COINS", RGB(255, 220, 90));
    psx_number(54, 10, (unsigned)coins, RGB(255, 255, 255));
    psx_text(66, 10, "/", RGB(200, 200, 200));
    psx_number(76, 10, (unsigned)coins_total, RGB(255, 255, 255));
    psx_text(12, 22, "SCORE", RGB(180, 200, 255));
    psx_number(54, 22, (unsigned)score, RGB(255, 255, 255));
    psx_panel(236,27,78,14,RGB(8,24,60));
    psx_text(241,30,"JET",RGB(213,234,255));
    psx_rect(263,32,3*fuel,4,RGB(59,251,230));
    psx_panel(236, 6, 78, 18, RGB(8, 24, 60));
    psx_text(242, 10, "LIVES", RGB(180, 200, 255));
    for (i = 0; i < lives; i++) psx_rect(282 + i * 10, 10, 7, 7, RGB(251, 167, 61));
}

/* ── GAME LOGIC (clay): the title / play / game-over state machine ── */
int main(void)
{
    psx_init();
    psx_srand(0xB10C);
    make_textures();
    psx_light(FIXF(-0.5f), FIX(1), FIXF(-0.7f), 105);
    new_game();
    cam_x = hx; cam_y = hy + FIX(5); cam_z = hz - FIX(10);
    state = TITLE; prev_pad = 0;

    for (;;) {
        unsigned int pad = psx_pad();
        int start = (pad & PAD_START) && !(prev_pad & PAD_START);
        clock++;
        move_isles();
        if (state == TITLE) {
            /* the camera tours the course while the title shows */
            fix tz = FMUL(psx_sin(FIX(clock) / 2) + FIX(1), (isle[isles - 1].z >> 1));
            int k = 0, i;
            for (i = 0; i < isles; i++) if (isle[i].z <= tz) k = i;
            if (on_isle < 0 && hy < isle[0].y) { hy = isle[0].y; on_isle = 0; }
            update_camera(isle[k].x, isle[k].y, tz);
            draw_world();
            psx_marquee("BLOCK HOP", "CROSS JUMP   HOLD SQUARE TO GLIDE", RGB(42,241,225));
            if (start) { psx_cue(880); new_game(); state = PLAY; }
        } else if (state == PLAY) {
            update_hero(pad);
            update_camera(hx, hy, hz);
            draw_world();
            draw_hud();
        } else if (state == CLEAR) {
            update_camera(hx, hy, hz);
            draw_world();
            draw_hud();
            psx_text_big(58, 84, 2, "COURSE CLEAR!", RGB(255, 230, 90));
            if (++msg_time > 3 * FPS) { level++; build_course(); last_isle = 0; spawn(0); state = PLAY; }
        } else {
            update_camera(hx, isle[last_isle].y, hz);
            draw_world();
            psx_panel(70, 76, 180, 80, RGB(8, 24, 60));
            psx_text_big(98, 88, 2, "GAME OVER", RGB(255, 120, 90));
            psx_text(118, 118, "SCORE", RGB(180, 200, 255)); psx_number(160, 118, (unsigned)score, RGB(255, 255, 255));
            psx_text(110, 136, "PRESS START", RGB(255, 255, 255));
            if (start) { psx_cue(880); new_game(); state = PLAY; }
        }
        /* Lead in Hz. The bass follows the first note of each bar. */
        {
            static const unsigned short song[16] = { 523, 659, 784, 0, 880, 784, 659, 587, 523, 0, 392, 440, 494, 587, 494, 392 };
            psx_music(song, 5);
        }
        prev_pad = pad;
        psx_vsync();
    }
    return 0;
}
