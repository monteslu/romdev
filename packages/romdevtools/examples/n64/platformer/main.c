/*
 * platformer/main.c - CORAL HOP: a 3D Nintendo 64 platformer.
 *
 * Hop across a chain of floating islands above the sea, grab the coins and
 * reach the beacon on the last island. Some islands slide from side to side.
 * Fall in the water and you lose a life; clear the course and the next one is
 * longer and faster.
 *
 * What it shows off:
 *   - free 3D movement with gravity, a variable-height jump and landing on
 *     moving platforms (all 16.16 fixed point)
 *   - layered rock islands with textured tops, a blob shadow that shows where you
 *     will land, spinning coins, cutout cloud billboards, depth-cue fog
 *   - a smooth follow camera and a HUD
 *
 * Controls: D-pad moves (left/right and into/out of the screen), A jumps
 * (hold for a higher jump), B glides while falling, START begins and restarts.
 *
 * How it works: a course is a list of islands made by a seeded random walk, so
 * every course is reachable by construction (each gap is shorter than a jump).
 * Collision is the classic platformer test: while falling, did the feet cross
 * an island's top inside its footprint this frame?
 */
#include "n64.h"

#define MAX_ISLES 14
#define FPS       30
#define GRAVITY   FIXF(0.034f)
#define JUMP_V    FIXF(0.43f)
#define WALK      FIXF(0.17f)
#define WATER_Y   FIX(-5)

enum { TITLE, PLAY, CLEAR, OVER };
enum { TEX_GRASS, TEX_STONE, TEX_CLOUD };

typedef struct {
    fix x, y, z;          /* centre of the top surface */
    fix hx, hz;           /* half size */
    fix home_x, swing;    /* sliders move home_x +- swing */
    int phase, coin;      /* coin: 1 = still there */
} Isle;

static const color SKY_TOP = RGB(23,143,217), SKY_LOW = RGB(255,235,179);
static const color SEA_FAR = RGB(44,202,196), SEA_NEAR = RGB(17,77,147);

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
    for (y = 0; y < TEX_SIZE; y++) for (x = 0; x < TEX_SIZE; x++) {       /* grass with a darker rim */
        int n = (int)(n64_rand() & 31), rim = (x < 2 || y < 2 || x > 29 || y > 29) ? 40 : 0;
        int tuft = (((x * 7) ^ (y * 13)) & 12) == 12 ? 22 : 0;
        tex[y * TEX_SIZE + x] = TEXEL(50 + n + tuft - rim / 2, 150 + n + tuft - rim, 44 + (n >> 1));
    }
    n64_texture(TEX_GRASS, tex);
    for (y = 0; y < TEX_SIZE; y++) for (x = 0; x < TEX_SIZE; x++) {       /* goal: pale stone tiles */
        int n = (int)(n64_rand() & 15), joint = ((x & 15) == 0 || (y & 15) == 0) ? 50 : 0;
        int alt = ((x >> 4) ^ (y >> 4)) & 1 ? 24 : 0;
        tex[y * TEX_SIZE + x] = TEXEL(190 + n - joint + alt, 186 + n - joint + alt, 170 + n - joint);
    }
    n64_texture(TEX_STONE, tex);
    for (y = 0; y < TEX_SIZE; y++) for (x = 0; x < TEX_SIZE; x++) {       /* cloud: three overlapping puffs */
        int a = (x - 10) * (x - 10) + (y - 18) * (y - 18) * 2, b = (x - 17) * (x - 17) + (y - 14) * (y - 14) * 2;
        int c = (x - 23) * (x - 23) + (y - 19) * (y - 19) * 2;
        int in = a < 70 || b < 110 || c < 60;
        tex[y * TEX_SIZE + x] = in ? TEXEL(250 - (y > 19 ? (y - 19) * 6 : 0), 250 - (y > 19 ? (y - 19) * 5 : 0), 255) : TEXEL_CLEAR;
    }
    n64_texture(TEX_CLOUD, tex);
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
            if (!level && i<3) p->x=0;
            p->y = q->y + rnd_range(FIXF(-0.5f), FIXF(1.1f));
            if (p->y < FIX(-1)) p->y = FIX(-1);
            if (i % 3 == 2 && i < isles - 1) p->swing = FIXF(1.2f) + FIXF(0.2f) * (level>5 ? 5 : level);
            if (i < isles - 1) { p->coin = 1; coins_total++; }
        }
        p->home_x = p->x;
    }
    isle[isles - 1].hx = FIXF(2.6f); isle[isles - 1].hz = FIXF(2.6f);
}

static int jump_buffer, gliding;

static void spawn(int at)
{
    gliding=jump_buffer=0; hx = isle[at].x; hz = isle[at].z; hy = isle[at].y + FIX(2);
    vx = vy = vz = 0; on_isle = -1; air_time = 0;
}

static void new_game(void) { level = 0; lives = 3; score = 0; build_course(); last_isle = 0; spawn(0); clock = 0; }

/* update */
static void move_isles(void)
{
    int i;
    for (i = 0; i < isles; i++) {
        Isle *p = &isle[i];
        if (p->swing) {
            fix nx = p->home_x + FMUL(n64_sin(FIX(p->phase) + FIX(clock) * (2 + level / 2)), p->swing);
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
    if (jump_buffer && air_time < 5) { jump_buffer=0; n64_cue(440); vy = JUMP_V; on_isle = -1; air_time = 5; }
    if (!(pad & PAD_ACTION) && vy > FIXF(0.12f)) vy = FIXF(0.12f);      /* released early: cut the jump short */

    hx += vx; hz += vz;
    vy -= GRAVITY;
    if (vy < FIXF(-0.6f)) vy = FIXF(-0.6f);
    /* Hold B while descending to unfurl the glider and extend a jump. */
    gliding = (pad & PAD_ALT) && vy < FIXF(-0.08f) && hy > FIX(-2);
    if (gliding) vy = FIXF(-0.08f);
    hy += vy;

    /* land: falling, and the feet crossed an island top inside its footprint */
    on_isle = -1;
    if (vy <= 0)
        for (i = 0; i < isles; i++) {
            Isle *p = &isle[i];
            if (hx > p->x - p->hx - FIXF(0.25f) && hx < p->x + p->hx + FIXF(0.25f) &&
                hz > p->z - p->hz - FIXF(0.25f) && hz < p->z + p->hz + FIXF(0.25f) &&
                old_y >= p->y - FIXF(0.05f) && hy <= p->y) {
                hy = p->y; vy = 0; on_isle = i; last_isle = i;
                break;
            }
        }

    for (i = 0; i < isles; i++) {                       /* coins hover above each island */
        Isle *p = &isle[i];
        fix dx = hx - p->x, dz = hz - p->z, dy = hy + FIXF(0.6f) - (p->y + FIXF(1.3f));
        if (p->coin && dx > FIX(-1) && dx < FIX(1) && dz > FIX(-1) && dz < FIX(1) && dy > FIXF(-1.2f) && dy < FIXF(1.2f)) {
            p->coin = 0; coins++; n64_cue(988); score += 100;
        }
    }
    if (hy < WATER_Y) {                                 /* splash */
        n64_cue(120); if (--lives <= 0) { state = OVER; msg_time = 0; }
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
   n64_flip, and floors / things painted on them / blob shadows are tagged with n64_layer.
   The PS1 sorts polygons by distance (the layer nudges the sort); the N64 has a Z-buffer
   (the layer picks its decal mode). Keep both rules and the same code draws right on both. */
static void draw_isle(const Isle *p, int goal)
{
    color g = RGB(128, 128, 128);
    /* earth body, then a darker rock hanging underneath */
    n64_layer(LAYER_GROUND);
    n64_model(p->x, p->y - FIXF(0.45f), p->z, 0);
    n64_box(p->hx, FIXF(0.45f), p->hz, goal ? RGB(170, 168, 160) : RGB(205,112,58));
    n64_model(p->x,p->y-FIXF(2.65f),p->z,0);
    n64_taper(p->hx/3,p->hz/3,FIXF(1.8f),FIX(3),RGB(88,52,86),RGB(214,116,58));
    n64_model(p->x,p->y-FIXF(0.12f),p->z,0);
    n64_box(p->hx+800,FIXF(0.12f),p->hz+800,p->swing ? RGB(255,187,31) : RGB(129,224,57));
    /* textured top, a hair above the box */
    n64_layer(LAYER_DECAL);
    n64_model(p->x, p->y + FIXF(0.02f), p->z, 0);
    n64_tquad(goal ? TEX_STONE : TEX_GRASS, V(-p->hx, 0, p->hz), V(p->hx, 0, p->hz), V(p->hx, 0, -p->hz), V(-p->hx, 0, -p->hz), g, g, g, g);
    n64_layer(LAYER_OBJECT);
    /* A tuft of flowers by the back corner leaves the landing area open. */
    if (!goal && p->z-cam_z<FIX(28)) {
        int i;
        for (i=0;i<3;++i) {
            fix x=p->x+(p->phase&1?1:-1)*(p->hx-FIXF(0.35f)-i*FIXF(0.24f));
            fix z=p->z+p->hz-FIXF(0.27f)-(i&1)*FIXF(0.18f);
            n64_model(x,p->y,z,0);
            n64_taper(FIXF(0.16f),FIXF(0.14f),FIXF(0.27f),0,RGB(25,122,61),RGB(193,249,66));
            n64_model(x,p->y+FIXF(0.23f),z,0);
            n64_taper(FIXF(0.08f),FIXF(0.08f),FIXF(0.12f),FIXF(1.5f),RGB(255,65,93),i&1?RGB(255,225,57):RGB(255,196,194));
        }
    }
}

static void draw_hero(void)
{
    fix bob = on_isle >= 0 && (vx || vz) ? FMUL(n64_sin(FIX(walk_anim)), FIXF(0.06f)) : 0;
    fix step = on_isle >= 0 ? FMUL(n64_sin(FIX(walk_anim)), FIXF(0.16f)) : FIXF(0.1f);
    fix s = n64_sin(face), c = n64_cos(face);
    int i;
    /* blob shadow on whatever is below, so you can judge a landing */
    for (i = 0; i < isles; i++) {
        const Isle *p = &isle[i];
        if (hx > p->x - p->hx && hx < p->x + p->hx && hz > p->z - p->hz && hz < p->z + p->hz && hy >= p->y - FIXF(0.1f)) {
            fix r = FIXF(0.42f) - ((hy - p->y) >> 4); if (r < FIXF(0.16f)) r = FIXF(0.16f);
            n64_model(hx, p->y + FIXF(0.05f), hz, 0);
            n64_layer(LAYER_SHADOW); n64_blend(1);
            n64_quad3d(V(-r, 0, r), V(r, 0, r), V(r, 0, -r), V(-r, 0, -r), RGB(0, 0, 0));
            n64_blend(0); n64_layer(LAYER_OBJECT);
            break;
        }
    }
    for (i = -1; i <= 1; i += 2) {                      /* feet swing fore and aft */
        fix fx = i * FIXF(0.17f), fz = i * step;
        n64_model(hx + FMUL(fx, c) + FMUL(fz, s), hy + FIXF(0.1f), hz - FMUL(fx, s) + FMUL(fz, c), face);
        n64_box(FIXF(0.13f), FIXF(0.1f), FIXF(0.2f), RGB(70, 50, 40));
    }
    /* Fox courier. Rotate the ears, eyes and wagging tail with the body. */
    n64_model(hx,hy+FIXF(0.18f)+bob,hz,face);
    n64_taper(FIXF(0.38f),FIXF(0.3f),FIXF(0.61f),FIXF(0.75f),RGB(23,66,142),RGB(52,184,239));
    n64_model(hx,hy+FIXF(0.76f)+bob,hz,face);
    n64_taper(FIXF(0.38f),FIXF(0.32f),FIXF(0.16f),FIX(1),RGB(207,34,51),RGB(255,73,78));
    n64_model(hx,hy+FIXF(0.91f)+bob,hz,face);
    n64_taper(FIXF(0.46f),FIXF(0.35f),FIXF(0.57f),FIXF(0.88f),RGB(255,198,106),RGB(252,105,19));
    for (i=-1;i<=1;i+=2) {
        fix dx=i*FIXF(0.27f), dz=FIXF(0.32f);
        n64_model(hx+FMUL(dx,c),hy+FIXF(1.4f)+bob,hz-FMUL(dx,s),face);
        n64_taper(FIXF(0.18f),FIXF(0.16f),FIXF(0.39f),0,RGB(255,128,28),RGB(64,31,37));
        dx=i*FIXF(0.14f);
        n64_model(hx+FMUL(dx,c)+FMUL(dz,s),hy+FIXF(1.25f)+bob,hz-FMUL(dx,s)+FMUL(dz,c),face);
        n64_box(FIXF(0.045f),FIXF(0.067f),FIXF(0.04f),RGB(26,24,49));
        n64_model(hx,hy+FIXF(0.85f)+bob,hz,face);
        if (gliding) n64_tri3d_nc(V(0,0,FIXF(0.24f)),V(i*FIXF(1.5f),FIXF(0.23f),FIXF(-0.45f)),V(0,0,FIXF(-0.72f)),RGB(252,75,53));
    }
    {
        fix wag=n64_sin(FIX(clock*5))>>3;
        n64_model(hx+FMUL(wag,c)-s/2,hy+FIXF(0.23f)+bob,hz-FMUL(wag,s)-c/2,face);
        n64_taper(FIXF(0.14f),FIXF(0.15f),FIXF(0.35f),FIXF(1.5f),RGB(179,62,30),RGB(255,142,24));
        n64_model(hx+FMUL(wag,c)-s/2,hy+FIXF(0.58f)+bob,hz-FMUL(wag,s)-c/2,face);
        n64_taper(FIXF(0.21f),FIXF(0.22f),FIXF(0.24f),0,RGB(255,220,166),RGB(255,255,255));
    }
}

static void draw_world(void)
{
    int i, hor;
    n64_camera(cam_x, cam_y, cam_z, 0, FIX(-11));
    n64_clear(SKY_LOW);
    hor = n64_horizon();
    n64_backdrop(0, hor, SKY_TOP, SKY_LOW);
    n64_backdrop(hor, hor + 40, SEA_FAR, n64_mix(SEA_FAR, SEA_NEAR, 150));
    n64_backdrop(hor + 40, SCREEN_H, n64_mix(SEA_FAR, SEA_NEAR, 150), SEA_NEAR);

    /* Wind ripples slide past the islands. A second layer of tall
     * sea stacks provides parallax even during a vertical jump. */
    for (i=0;i<68;++i) {
        int y=hor+3+(i*37)%175;
        int x=(i*89+(clock>>1)-F2I(cam_x*6)+720)%360;
        n64_rect(x-20,y,4+(i*23)%24,1+(i&1),n64_mix(SEA_FAR,RGB(208,255,238),i%4*40));
    }
    n64_fog(0,0,0);
    for (i=-1;i<=1;i+=2) {
        int k;
        for (k=0;k<6;++k) {
            fix z=FIX(13+k*14), x=i*FIX(14+(k*11)%8), tall=FIX(7+(k*17+i*3+14)%12);
            n64_model(x,FIX(-6),z,0);
            n64_taper(FIX(6),FIX(6),tall,FIXF(0.6f),RGB(42,138,166),RGB(56,100,122));
            n64_model(x,tall-FIX(6),z,0);
            n64_taper(FIX(4),FIX(4),FIXF(1.5f),FIXF(0.7f),RGB(25,157,107),RGB(153,220,79));
        }
    }

    /* clouds: far away, no fog, drifting slowly past */
    n64_fog(0, 0, 0);
    for (i = 0; i < 6; i++) {
        fix x = cam_x + FIX(((i * 37 + (clock >> 4)) % 150) - 75), z = cam_z + FIX(70 + (i * 13) % 34);
        n64_billboard(TEX_CLOUD, x, FIX(9 + (i * 5) % 12), z, FIX(22 + (i * 3) % 8), FIX(11), RGB(128, 128, 128));
    }
    n64_fog(SKY_LOW, FIX(26), FIX(62));

    for (i = 0; i < isles; i++) {
        const Isle *p = &isle[i];
        if (p->z - cam_z < FIX(-4) || p->z - cam_z > FIX(64)) continue;
        draw_isle(p, i == isles - 1);
        if (p->coin) {
            n64_model(p->x, p->y + FIXF(1.3f) + FMUL(n64_sin(FIX(clock * 5 + i * 40)), FIXF(0.12f)), p->z, FIX(clock * 6 + i * 30));
            n64_cull(0);
            n64_taper(FIXF(0.39f),FIXF(0.13f),FIXF(0.42f),0,RGB(255,187,9),RGB(255,255,187));
            n64_taper(FIXF(0.39f),FIXF(0.13f),FIXF(-0.42f),0,RGB(255,226,38),RGB(243,98,8));
            n64_cull(1);
        }
    }
    /* the beacon on the last island: a pillar with a slowly turning lamp */
    {
        const Isle *p = &isle[isles - 1];
        if (p->z - cam_z < FIX(64)) {
            n64_model(p->x, p->y + FIXF(1.2f), p->z + FIX(1), 0);
            n64_box(FIXF(0.22f), FIXF(1.2f), FIXF(0.22f), RGB(230, 230, 236));
            n64_model(p->x, p->y + FIXF(2.75f), p->z + FIX(1), FIX(clock * 3));
            n64_box(FIXF(0.42f), FIXF(0.36f), FIXF(0.42f), RGB(255, 120, 60));
        }
    }
    draw_hero();
}

static void draw_hud(void)
{
    int i;
    n64_panel(6, 6, 104, 30, RGB(8, 24, 60));
    n64_text(12, 10, "COINS", RGB(255, 220, 90));
    n64_number(54, 10, (unsigned)coins, RGB(255, 255, 255));
    n64_text(66, 10, "/", RGB(200, 200, 200));
    n64_number(76, 10, (unsigned)coins_total, RGB(255, 255, 255));
    n64_text(12, 22, "SCORE", RGB(180, 200, 255));
    n64_number(54, 22, (unsigned)score, RGB(255, 255, 255));
    n64_panel(236, 6, 78, 18, RGB(8, 24, 60));
    n64_text(242, 10, "LIVES", RGB(180, 200, 255));
    for (i = 0; i < lives; i++) n64_rect(282 + i * 10, 10, 7, 7, RGB(230, 96, 40));
}

/* ── GAME LOGIC (clay): the title / play / game-over state machine ── */
int main(void)
{
    n64_init();
    n64_srand(0xB10C);
    make_textures();
    n64_light(FIXF(-0.5f), FIX(1), FIXF(-0.7f), 105);
    new_game();
    cam_x = hx; cam_y = hy + FIX(5); cam_z = hz - FIX(10);
    state = TITLE; prev_pad = 0;

    for (;;) {
        unsigned int pad = n64_pad();
        int start = (pad & PAD_START) && !(prev_pad & PAD_START);
        clock++;
        move_isles();
        if (state == TITLE) {
            /* the camera tours the course while the title shows */
            fix tz = FMUL(n64_sin(FIX(clock) / 2) + FIX(1), (isle[isles - 1].z >> 1));
            int k = 0, i;
            for (i = 0; i < isles; i++) if (isle[i].z <= tz) k = i;
            if (on_isle < 0 && hy < isle[0].y) { hy = isle[0].y; on_isle = 0; }
            update_camera(isle[k].x, isle[k].y, tz);
            draw_world();
            n64_logo(21,4,"CORAL HOP",RGB(255,255,233),RGB(255,141,47));
            n64_panel(54,192,212,34,RGB(10,28,54));
            n64_text(109,199,"A JUMP    B GLIDE",RGB(255,255,255));
            n64_text(127,213,"PRESS START",n64_mix(RGB(255,255,255),RGB(255,141,47),128+(n64_sin(FIX(n64_frame*4))>>9)));
            if (start) { n64_cue(880); new_game(); cam_x=0; cam_y=FIX(5); cam_z=FIX(-8); state = PLAY; }
        } else if (state == PLAY) {
            update_hero(pad);
            update_camera(hx, hy, hz);
            draw_world();
            draw_hud();
        } else if (state == CLEAR) {
            update_camera(hx, hy, hz);
            draw_world();
            draw_hud();
            n64_text_big(58, 84, 2, "COURSE CLEAR!", RGB(255, 230, 90));
            if (++msg_time > 3 * FPS) { level++; build_course(); last_isle = 0; spawn(0); state = PLAY; }
        } else {
            update_camera(hx, isle[last_isle].y, hz);
            draw_world();
            n64_panel(70, 76, 180, 80, RGB(8, 24, 60));
            n64_text_big(98, 88, 2, "GAME OVER", RGB(255, 120, 90));
            n64_text(118, 118, "SCORE", RGB(180, 200, 255)); n64_number(160, 118, (unsigned)score, RGB(255, 255, 255));
            n64_text(110, 136, "PRESS START", RGB(255, 255, 255));
            if (start) { n64_cue(880); new_game(); cam_x=0; cam_y=FIX(5); cam_z=FIX(-8); state = PLAY; }
        }
        /* Lead in Hz. The bass follows the first note of each bar. */
        {
            static const unsigned short song[16] = { 523, 659, 784, 0, 880, 784, 659, 587, 523, 0, 392, 440, 494, 587, 494, 392 };
            n64_music(song, 5);
        }
        prev_pad = pad;
        n64_flip();
    }
    return 0;
}
