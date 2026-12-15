/*
 * shmup/main.c - STARFALL: a 3D PlayStation rail shooter.
 *
 * Skim a dusk-lit planet in a delta-wing fighter. Raiders come in from the
 * horizon and grow as they close: drones fly straight, darts weave, carriers
 * take three hits. Shoot them before they ram you. Every 12 kills the wave
 * number goes up and they arrive faster.
 *
 * What it shows off:
 *   - a ship built from Gouraud triangles that banks as it turns (the roll is
 *     applied to the model's vertices before they are drawn)
 *   - a scrolling textured surface fading into fog, a low moon, lit box and
 *     pyramid enemies, half-transparent bolts, engine glow and explosions
 *   - object pools, box-overlap collision, a wave spawner and a HUD
 *
 * Controls: D-pad flies (left/right/up/down), CROSS fires, START begins.
 *
 * How it works: the ship flies forward along +z at a steady speed and the
 * camera rides behind it, so "scrolling" is just the camera moving. The ground
 * is redrawn each frame as a grid of tiles snapped to the tile size, so it
 * never runs out.
 */
#include "psx.h"

#define FPS      30
#define ENEMIES  10
#define SHOTS    8
#define BOOMS    6
#define CRUISE   FIXF(0.55f)      /* forward speed, units per frame */
#define TILE     6

enum { TITLE, PLAY, OVER };
enum { DRONE, DART, CARRIER };
enum { TEX_PLATE };

typedef struct { int alive, kind, hp, age; fix x, y, z, vx; } Enemy;
typedef struct { int alive; fix x, y, z; } Shot;
typedef struct { int age; fix x, y, z; color c; } Boom;

static const color SKY_TOP = RGB(30, 22, 70), SKY_MID = RGB(150, 70, 120), GLOW = RGB(250, 160, 110);

static Enemy enemy[ENEMIES];
static Shot shot[SHOTS];
static Boom boom[BOOMS];
static int state, score, best, shield, wave, kills, spawn_in, fire_in, hurt, clock;
static fix ship_x, ship_y, ship_z, roll, cam_x, cam_y;
static unsigned int prev_pad;
static texel tex[TEX_SIZE * TEX_SIZE];

static Vec3 V(fix x, fix y, fix z) { Vec3 v; v.x = x; v.y = y; v.z = z; return v; }
static fix fabs_(fix a) { return a < 0 ? -a : a; }

/* ── HARDWARE IDIOM: textures are 32x32 texel arrays painted in code at boot and uploaded once ── */
/* needs: a TEX_SIZE*TEX_SIZE texel buffer; TEXEL(r,g,b) for a colour, TEXEL_CLEAR for a hole
   (cutouts); up to TEX_SLOTS textures. Call before the first frame. */
static void make_textures(void)
{
    int x, y;
    for (y = 0; y < TEX_SIZE; y++) for (x = 0; x < TEX_SIZE; x++) {       /* hull plating with glowing seams */
        int n = (int)(psx_rand() & 15), seam = (x == 0 || y == 0 || x == 16 || (y == 16 && x > 16));
        int rivet = ((x & 15) == 4 && (y & 15) == 4);
        texel t = TEXEL(52 + n, 50 + n, 92 + n);
        if (seam) t = TEXEL(120, 210, 230);
        if (rivet) t = TEXEL(150, 140, 190);
        tex[y * TEX_SIZE + x] = t;
    }
    psx_texture(TEX_PLATE, tex);
}

/* ── GAME LOGIC (clay): rules, physics and tuning - reshape freely ── */

static void new_game(void)
{
    int i;
    for (i = 0; i < ENEMIES; i++) enemy[i].alive = 0;
    for (i = 0; i < SHOTS; i++) shot[i].alive = 0;
    for (i = 0; i < BOOMS; i++) boom[i].age = 0;
    ship_x = 0; ship_y = FIX(3); roll = 0;
    score = 0; shield = 5; wave = 1; kills = 0; spawn_in = FPS; fire_in = 0; hurt = 0;
}

static void add_boom(fix x, fix y, fix z, color c)
{
    int i, pick = 0;
    for (i = 0; i < BOOMS; i++) if (boom[i].age == 0) { pick = i; break; }
    boom[pick].age = 1; boom[pick].x = x; boom[pick].y = y; boom[pick].z = z; boom[pick].c = c;
}

static void spawn_enemy(void)
{
    int i;
    for (i = 0; i < ENEMIES; i++) if (!enemy[i].alive) {
        Enemy *e = &enemy[i];
        unsigned int r = psx_rand();
        e->alive = 1; e->age = 0;
        e->kind = (r % 10) < 5 ? DRONE : (r % 10) < 8 ? DART : CARRIER;
        e->hp = e->kind == CARRIER ? 3 : 1;
        e->x = FIX((int)((r >> 8) % 13) - 6); e->y = FIX(1 + (int)((r >> 16) % 5));
        e->z = ship_z + FIX(78);
        e->vx = 0;
        return;
    }
}

/* update */
static void update(unsigned int pad, int playing)
{
    int i, j;
    fix want_roll = 0;
    clock++;
    if (playing) {
        if (pad & PAD_LEFT)  { ship_x -= FIXF(0.26f); want_roll = FIX(-22); }
        if (pad & PAD_RIGHT) { ship_x += FIXF(0.26f); want_roll = FIX(22); }
        if (pad & PAD_UP)    ship_y += FIXF(0.18f);
        if (pad & PAD_DOWN)  ship_y -= FIXF(0.18f);
    } else {                                           /* title: lazy figure of eight */
        ship_x = FMUL(psx_sin(FIX(clock) * 2), FIX(4));
        ship_y = FIX(3) + FMUL(psx_sin(FIX(clock) * 4), FIX(1));
        want_roll = FMUL(psx_cos(FIX(clock) * 2), FIX(18));
    }
    if (ship_x < FIX(-7)) ship_x = FIX(-7);
    if (ship_x > FIX(7)) ship_x = FIX(7);
    if (ship_y < FIXF(1.0f)) ship_y = FIXF(1.0f);
    if (ship_y > FIXF(5.5f)) ship_y = FIXF(5.5f);
    roll += (want_roll - roll) >> 2;
    ship_z += CRUISE;
    cam_x += (FMUL(ship_x, FIXF(0.7f)) - cam_x) >> 2;
    cam_y += (ship_y + FIXF(1.9f) - cam_y) >> 2;

    if (fire_in) fire_in--;
    if (playing && (pad & PAD_ACTION) && !fire_in)
        for (i = 0; i < SHOTS; i++) if (!shot[i].alive) {
            shot[i].alive = 1; shot[i].x = ship_x; shot[i].y = ship_y; shot[i].z = ship_z + FIX(1);
            fire_in = 5;
            break;
        }
    for (i = 0; i < SHOTS; i++) if (shot[i].alive) {
        shot[i].z += FIXF(2.2f);
        if (shot[i].z > ship_z + FIX(70)) shot[i].alive = 0;
    }

    if (--spawn_in <= 0) { spawn_enemy(); spawn_in = FPS - wave * 2; if (spawn_in < 9) spawn_in = 9; }
    for (i = 0; i < ENEMIES; i++) if (enemy[i].alive) {
        Enemy *e = &enemy[i];
        fix closing = e->kind == CARRIER ? FIXF(0.25f) : e->kind == DART ? FIXF(0.6f) : FIXF(0.4f);
        e->age++;
        e->z -= closing + FIXF(0.02f) * wave - CRUISE;             /* they close on us; we both drift forward */
        if (e->kind == DART) e->x += FMUL(psx_cos(FIX(e->age * 5)), FIXF(0.22f));
        if (e->z < ship_z - FIX(6)) { e->alive = 0; continue; }
        for (j = 0; j < SHOTS; j++) if (shot[j].alive) {          /* shot vs enemy: overlap of two boxes */
            fix size = e->kind == CARRIER ? FIXF(1.7f) : FIXF(1.1f);
            if (fabs_(shot[j].x - e->x) < size && fabs_(shot[j].y - e->y) < size && fabs_(shot[j].z - e->z) < FIXF(2.4f)) {
                shot[j].alive = 0;
                if (--e->hp <= 0) {
                    e->alive = 0; kills++;
                    score += e->kind == CARRIER ? 400 : e->kind == DART ? 150 : 100;
                    add_boom(e->x, e->y, e->z, RGB(255, 170, 60));
                    if (kills % 12 == 0) wave++;
                } else add_boom(shot[j].x, shot[j].y, e->z - FIX(1), RGB(255, 240, 200));
                break;
            }
        }
        if (playing && e->alive && fabs_(e->x - ship_x) < FIXF(1.5f) && fabs_(e->y - ship_y) < FIXF(1.1f) &&
            fabs_(e->z - ship_z) < FIXF(1.8f)) {                   /* rammed */
            e->alive = 0; shield--; hurt = 12;
            add_boom(e->x, e->y, e->z, RGB(255, 120, 90));
        }
    }
    for (i = 0; i < BOOMS; i++) if (boom[i].age && ++boom[i].age > 14) boom[i].age = 0;
    if (hurt) hurt--;
}

/* ── HARDWARE IDIOM: frame order and surface layers ── */
/* needs: every frame goes clear -> backdrop -> solid 3D -> half-transparent 3D -> HUD ->
   psx_vsync, and floors / things painted on them / blob shadows are tagged with psx_layer.
   The PS1 sorts polygons by distance (the layer nudges the sort); the N64 has a Z-buffer
   (the layer picks its decal mode). Keep both rules and the same code draws right on both. */
/* the fighter, in its own space (nose toward +z), rolled about its long axis */
static void draw_ship(void)
{
    static const signed char P[7][3] = {           /* x, y, z in tenths of a unit */
        { 0, 0, 16 },                              /* 0 nose */
        { -14, -1, -8 }, { 14, -1, -8 },           /* 1,2 wing tips */
        { 0, 4, -6 },                              /* 3 canopy top */
        { 0, -2, -8 },                             /* 4 belly */
        { 0, 9, -10 },                             /* 5 fin top */
        { 0, 1, -11 } };                           /* 6 tail */
    static const unsigned char T[7][3] = {
        { 0, 3, 1 }, { 0, 2, 3 },                  /* upper hull, left and right */
        { 1, 3, 6 }, { 3, 2, 6 },                  /* rear deck */
        { 0, 1, 4 }, { 0, 4, 2 },                  /* underside */
        { 3, 5, 6 } };                             /* fin */
    static const color C[7] = { RGB(210, 214, 226), RGB(170, 176, 196), RGB(150, 156, 178), RGB(130, 136, 160),
                                RGB(90, 96, 120), RGB(80, 84, 110), RGB(226, 70, 60) };
    Vec3 v[7];
    fix s = psx_sin(roll), c = psx_cos(roll), flare;
    int i;
    for (i = 0; i < 7; i++) {
        fix x = FIX(P[i][0]) / 7, y = FIX(P[i][1]) / 7;      /* tenths of a unit, drawn 1.4x */
        v[i].x = FMUL(x, c) + FMUL(y, s); v[i].y = -FMUL(x, s) + FMUL(y, c); v[i].z = FIX(P[i][2]) / 7;
    }
    psx_model(ship_x, ship_y, ship_z, 0);
    psx_cull(0);
    for (i = 0; i < 7; i++) {
        color a = C[i], b = psx_mix(C[i], RGB(40, 40, 70), 90);
        if (hurt) a = psx_mix(a, RGB(255, 120, 90), hurt * 12), b = psx_mix(b, RGB(255, 120, 90), hurt * 12);
        psx_gtri(v[T[i][0]], v[T[i][1]], v[T[i][2]], a, b, b);
    }
    /* engine glow: a half-transparent flare that breathes */
    flare = FIXF(0.28f) + FMUL(psx_sin(FIX(clock * 9)), FIXF(0.05f));
    psx_blend(1);
    psx_gquad(V(-flare, FIXF(0.1f) + flare, FIXF(-1.6f)), V(flare, FIXF(0.1f) + flare, FIXF(-1.6f)),
              V(flare, FIXF(0.1f) - flare, FIXF(-1.6f)), V(-flare, FIXF(0.1f) - flare, FIXF(-1.6f)),
              RGB(120, 200, 255), RGB(120, 200, 255), RGB(40, 80, 255), RGB(40, 80, 255));
    psx_blend(0);
    psx_cull(1);
}

static void draw_enemy(const Enemy *e)
{
    if (e->kind == DRONE) {
        psx_model(e->x, e->y, e->z, FIX(e->age * 7));
        psx_box(FIXF(0.6f), FIXF(0.6f), FIXF(0.6f), RGB(200, 60, 80));
        psx_box(FIXF(1.1f), FIXF(0.16f), FIXF(0.16f), RGB(240, 200, 70));        /* crossbar */
    } else if (e->kind == DART) {
        /* a pyramid with its point toward the player */
        Vec3 tip = V(0, 0, FIXF(-1.4f)), a = V(FIX(-1), FIXF(-0.5f), FIX(1)), b = V(FIX(1), FIXF(-0.5f), FIX(1)), c = V(0, FIXF(0.9f), FIX(1));
        psx_model(e->x, e->y, e->z, 0);
        psx_cull(0);
        psx_gtri(tip, a, c, RGB(120, 240, 160), RGB(30, 120, 90), RGB(60, 180, 120));
        psx_gtri(tip, c, b, RGB(120, 240, 160), RGB(60, 180, 120), RGB(20, 100, 80));
        psx_gtri(tip, b, a, RGB(120, 240, 160), RGB(20, 100, 80), RGB(30, 120, 90));
        psx_cull(1);
    } else {
        psx_model(e->x, e->y, e->z, FMUL(psx_sin(FIX(e->age * 3)), FIX(12)));
        psx_box(FIXF(1.5f), FIXF(0.5f), FIXF(1.5f), RGB(120, 110, 190));
        psx_model(e->x, e->y + FIXF(0.75f), e->z, FIX(e->age * 4));
        psx_box(FIXF(0.6f), FIXF(0.3f), FIXF(0.6f), e->hp > 1 ? RGB(250, 210, 90) : RGB(250, 110, 70));
    }
}

static void draw_world(void)
{
    fix cam_z = ship_z - FIX(7);
    int i, k, hor, row0, col0;

    psx_camera(cam_x, cam_y, cam_z, 0, FIX(-8));
    psx_clear(GLOW);
    hor = psx_horizon();
    psx_backdrop(0, hor - 50, SKY_TOP, SKY_MID);
    psx_backdrop(hor - 50, hor + 2, SKY_MID, GLOW);
    psx_backdrop(hor + 2, SCREEN_H, GLOW, RGB(60, 52, 110));       /* in case a gap opens under the surface */

    /* a low moon, far beyond the fog */
    psx_fog(0, 0, 0); psx_model(cam_x + FIX(30), FIX(22), cam_z + FIX(108), 0); psx_cull(0);
    for (i = 0; i < 10; i++) {
        fix a0 = FIX(i * 256 / 10), a1 = FIX((i + 1) * 256 / 10);
        psx_gtri(V(0, 0, 0), V(FMUL(psx_cos(a0), FIX(11)), FMUL(psx_sin(a0), FIX(11)), 0),
                 V(FMUL(psx_cos(a1), FIX(11)), FMUL(psx_sin(a1), FIX(11)), 0),
                 RGB(255, 244, 220), RGB(250, 200, 170), RGB(250, 200, 170));
    }
    psx_cull(1);
    psx_fog(GLOW, FIX(24), FIX(66));

    /* the surface: tiles snapped to the grid under the camera */
    psx_model(0, 0, 0, 0);
    psx_layer(LAYER_GROUND);
    row0 = F2I(cam_z) / TILE; col0 = (F2I(cam_x) + 4096) / TILE - 4096 / TILE - 4;
    for (i = 0; i < 12; i++)
        for (k = 0; k < 9; k++) {
            fix x = FIX((col0 + k) * TILE), z = FIX((row0 + i) * TILE), z0 = z;
            /* light and dark plates in a checker, a little lift toward the horizon */
            int lit = (((row0 + i) ^ (col0 + k)) & 1) ? 150 : 104;
            color c = RGB(lit, lit, lit);
            /* the row under the camera starts just ahead of it, never behind: a polygon
               crossing the camera plane must be clipped, which is slow on PS1 and smears
               its texture (no perspective correction there) */
            if (z0 < cam_z + FIX(1)) z0 = cam_z + FIX(1);
            psx_tquad(TEX_PLATE, V(x, 0, z + FIX(TILE)), V(x + FIX(TILE), 0, z + FIX(TILE)), V(x + FIX(TILE), 0, z0), V(x, 0, z0), c, c, c, c);
        }
    psx_layer(LAYER_OBJECT);

    /* pylons along both sides give the speed away */
    for (i = 0; i < 6; i++) {
        int row = F2I(cam_z) / 12 + i + 1;
        for (k = -1; k <= 1; k += 2) {
            fix h = FIX(2 + ((row * 7 + (k > 0 ? 3 : 0)) % 5));
            psx_model(FIX(k * 12), h, FIX(row * 12), 0);
            psx_box(FIXF(0.7f), h, FIXF(0.7f), RGB(90, 84, 140));
            psx_model(FIX(k * 12), h * 2 + FIXF(0.3f), FIX(row * 12), 0);
            psx_box(FIXF(0.9f), FIXF(0.3f), FIXF(0.9f), RGB(120, 220, 235));
        }
    }

    for (i = 0; i < ENEMIES; i++) if (enemy[i].alive) draw_enemy(&enemy[i]);
    if (state != OVER) draw_ship();

    /* half-transparent things last: shadow, bolts, explosions */
    psx_model(0, 0, 0, 0);
    psx_blend(1);
    if (state != OVER) {
        fix r = FIXF(1.2f) - (ship_y >> 3);
        psx_layer(LAYER_SHADOW);
        psx_quad3d(V(ship_x - r, FIXF(0.05f), ship_z + r), V(ship_x + r, FIXF(0.05f), ship_z + r),
                   V(ship_x + r, FIXF(0.05f), ship_z - r), V(ship_x - r, FIXF(0.05f), ship_z - r), RGB(0, 0, 0));
        psx_layer(LAYER_OBJECT);
    }
    psx_cull(0);
    for (i = 0; i < SHOTS; i++) if (shot[i].alive)
        for (k = -1; k <= 1; k += 2) {
            fix x = shot[i].x + k * FIXF(0.8f), y = shot[i].y, z = shot[i].z, w = FIXF(0.14f);
            psx_gquad(V(x - w, y, z + FIX(2)), V(x + w, y, z + FIX(2)), V(x + w, y, z), V(x - w, y, z),
                      RGB(255, 255, 200), RGB(255, 255, 200), RGB(255, 160, 40), RGB(255, 160, 40));
        }
    for (i = 0; i < BOOMS; i++) if (boom[i].age) {
        /* swells and fades over 14 frames: bigger and dimmer each frame */
        fix r = FIXF(0.5f) + boom[i].age * FIXF(0.16f);
        color c = psx_mix(boom[i].c, RGB(60, 20, 30), boom[i].age * 17);
        psx_gquad(V(boom[i].x - r, boom[i].y + r, boom[i].z), V(boom[i].x + r, boom[i].y + r, boom[i].z),
                  V(boom[i].x + r, boom[i].y - r, boom[i].z), V(boom[i].x - r, boom[i].y - r, boom[i].z),
                  c, c, psx_mix(c, RGB(0, 0, 0), 120), psx_mix(c, RGB(0, 0, 0), 120));
    }
    psx_cull(1);
    psx_blend(0);
}

static void draw_hud(void)
{
    int i;
    psx_panel(6, 6, 100, 30, RGB(20, 10, 50));
    psx_text(12, 10, "SCORE", RGB(255, 200, 170));
    psx_number(54, 10, (unsigned)score, RGB(255, 255, 255));
    psx_text(12, 22, "WAVE", RGB(255, 200, 170));
    psx_number(54, 22, (unsigned)wave, RGB(255, 255, 255));
    psx_panel(214, 6, 100, 18, RGB(20, 10, 50));
    psx_text(220, 10, "SHIELD", RGB(170, 220, 255));
    for (i = 0; i < 5; i++) psx_rect(264 + i * 9, 10, 7, 7, i < shield ? RGB(110, 220, 250) : RGB(40, 40, 80));
}

/* ── GAME LOGIC (clay): the title / play / game-over state machine ── */
int main(void)
{
    psx_init();
    psx_srand(0x57A2);
    make_textures();
    psx_light(FIXF(0.5f), FIX(1), FIXF(0.9f), 90);     /* low sun ahead and to the right */
    new_game();
    cam_y = FIX(4);
    state = TITLE; prev_pad = 0;

    for (;;) {
        unsigned int pad = psx_pad();
        int start = (pad & PAD_START) && !(prev_pad & PAD_START);
        if (state == TITLE) {
            update(0, 0);
            draw_world();
            psx_text_big(88, 40, 3, "STARFALL", RGB(255, 226, 120));
            psx_text(76, 72, "HOLD THE LINE OVER THE PLAIN", RGB(255, 255, 255));
            psx_text(110, 200, "PRESS START", psx_mix(RGB(255, 255, 255), RGB(160, 110, 170), (psx_sin(FIX(clock * 4)) >> 9) + 128));
            if (start) { new_game(); state = PLAY; }
        } else if (state == PLAY) {
            update(pad, 1);
            draw_world();
            draw_hud();
            if (shield <= 0) { if (score > best) best = score; add_boom(ship_x, ship_y, ship_z, RGB(255, 200, 120)); state = OVER; }
        } else {
            update(0, 0);
            draw_world();
            psx_panel(70, 70, 180, 96, RGB(20, 10, 50));
            psx_text_big(98, 82, 2, "SHOT DOWN", RGB(255, 130, 100));
            psx_text(110, 112, "SCORE", RGB(255, 200, 170)); psx_number(160, 112, (unsigned)score, RGB(255, 255, 255));
            psx_text(110, 126, "BEST", RGB(255, 200, 170));  psx_number(160, 126, (unsigned)best, RGB(255, 230, 90));
            psx_text(110, 146, "PRESS START", RGB(255, 255, 255));
            if (start) { new_game(); state = PLAY; }
        }
        prev_pad = pad;
        psx_vsync();
    }
    return 0;
}
