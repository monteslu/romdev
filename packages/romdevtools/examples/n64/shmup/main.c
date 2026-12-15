/*
 * shmup/main.c - SUN RAPTOR: a 3D Nintendo 64 rail shooter.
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
 * Controls: D-pad flies (left/right/up/down), A fires, B pulses and slows steering.
 *
 * How it works: the ship flies forward along +z at a steady speed and the
 * camera rides behind it, so "scrolling" is just the camera moving. The ground
 * is redrawn each frame as a grid of tiles snapped to the tile size, so it
 * never runs out.
 */
#include "n64.h"

#define FPS      30
#define ENEMIES  10
#define SHOTS    8
#define BOOMS    6
#define CRUISE   FIXF(0.55f)      /* forward speed, units per frame */
#define TILE     6

enum { TITLE, PLAY, OVER };
enum { DRONE, DART, CARRIER };
enum { TEX_WATER };

typedef struct { int alive, kind, hp, age; fix x, y, z, vx; } Enemy;
typedef struct { int alive; fix x, y, z; } Shot;
typedef struct { int age; fix x, y, z; color c; } Boom;

static const color SKY_TOP = RGB(30, 22, 70), SKY_MID = RGB(150, 70, 120), GLOW = RGB(250, 160, 110);

static Enemy enemy[ENEMIES];
static Shot shot[SHOTS];
static Boom boom[BOOMS];
static int pulse, spawned;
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
    for (y = 0; y < TEX_SIZE; y++) for (x = 0; x < TEX_SIZE; x++) {
        /* Fine streaks of reflected sun on the water. */
        int n=(int)(n64_rand()&15), foam=((y*17+(x>>3)*3)&31)==1;
        int s=(y*7+x/7)&15;
        tex[y*TEX_SIZE+x]=foam ? TEXEL(232,185,155) : TEXEL(31+n+s,77+s+n,116+n+s);
    }
    n64_texture(TEX_WATER, tex);
}

/* ── GAME LOGIC (clay): rules, physics and tuning - reshape freely ── */

static void new_game(void)
{
    int i;
    for (i = 0; i < ENEMIES; i++) enemy[i].alive = 0;
    for (i = 0; i < SHOTS; i++) shot[i].alive = 0;
    for (i = 0; i < BOOMS; i++) boom[i].age = 0;
    ship_x = 0; ship_y = FIX(3); roll = 0;
    pulse=spawned=0;
    score = 0; shield = 5; wave = 1; kills = 0; spawn_in = 3; fire_in = 0; hurt = 0;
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
        unsigned int r = n64_rand();
        e->alive = 1; e->age = 0;
        e->kind = (r % 10) < 5 ? DRONE : (r % 10) < 8 ? DART : CARRIER;
        e->hp = e->kind == CARRIER ? 3 : 1;
        e->x = FIX((int)((r >> 8) % 13) - 6); e->y = FIX(1 + (int)((r >> 16) % 5));
        /* Give the first few seconds a readable, straight target. */
        if (!spawned++) {
            e->kind=DRONE; e->hp=1;
            e->x=0; e->y=FIX(3); e->z=ship_z+FIX(32);
        } else e->z=ship_z+FIX(55);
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
        /* Hold the secondary button for precise aiming. */
        fix step = (pad & PAD_ALT) ? FIXF(0.11f) : FIXF(0.26f);
        if (pad & PAD_LEFT)  { ship_x -= step; want_roll = FIX(-22); }
        if (pad & PAD_RIGHT) { ship_x += step; want_roll = FIX(22); }
        if (pad & PAD_UP)    ship_y += FIXF(0.18f);
        if (pad & PAD_DOWN)  ship_y -= FIXF(0.18f);
    } else {                                           /* title: lazy figure of eight */
        ship_x = FMUL(n64_sin(FIX(clock) * 2), FIX(4));
        ship_y = FIX(3) + FMUL(n64_sin(FIX(clock) * 4), FIX(1));
        want_roll = FMUL(n64_cos(FIX(clock) * 2), FIX(18));
    }
    if (ship_x < FIX(-7)) ship_x = FIX(-7);
    if (ship_x > FIX(7)) ship_x = FIX(7);
    if (ship_y < FIXF(1.0f)) ship_y = FIXF(1.0f);
    if (ship_y > FIXF(5.5f)) ship_y = FIXF(5.5f);
    roll += (want_roll - roll) >> 2;
    ship_z += CRUISE;
    cam_x += (FMUL(ship_x, FIXF(0.7f)) - cam_x) >> 2;
    cam_y += (ship_y + FIXF(1.9f) - cam_y) >> 2;

    /* The pulse clears close contacts. Holding B also fine-tunes aim. */
    if (pulse) --pulse;
    if (playing && (pad & PAD_ALT) && !(prev_pad & PAD_ALT) && !pulse) {
        pulse=120;
        n64_cue(157);
        for (i=0;i<ENEMIES;++i) {
            Enemy *e=&enemy[i];
            if (!e->alive || fabs_(e->z-ship_z)>FIX(26)) continue;
            add_boom(e->x,e->y,e->z,RGB(117,245,251));
            e->alive=0;
            score+=50;
        }
    }
    if (fire_in) fire_in--;
    if (playing && (pad & PAD_ACTION) && !fire_in)
        for (i = 0; i < SHOTS; i++) if (!shot[i].alive) {
            shot[i].alive = 1; shot[i].x = ship_x; shot[i].y = ship_y; shot[i].z = ship_z + FIX(1);
            fire_in = 5; n64_cue(740);
            break;
        }
    for (i = 0; i < SHOTS; i++) if (shot[i].alive) {
        shot[i].z += FIXF(2.2f);
        if (shot[i].z > ship_z + FIX(70)) shot[i].alive = 0;
    }

    if (--spawn_in <= 0) { spawn_enemy(); spawn_in = FPS - 7 - wave * 2; if (spawn_in < 9) spawn_in = 9; }
    for (i = 0; i < ENEMIES; i++) if (enemy[i].alive) {
        Enemy *e = &enemy[i];
        fix closing = e->kind == CARRIER ? FIXF(0.25f) : e->kind == DART ? FIXF(0.6f) : FIXF(0.4f);
        e->age++;
        e->z -= closing + FIXF(0.02f) * wave - CRUISE;             /* they close on us; we both drift forward */
        if (e->kind == DART) e->x += FMUL(n64_cos(FIX(e->age * 5)), FIXF(0.22f));
        if (e->z < ship_z - FIX(6)) { e->alive = 0; continue; }
        for (j = 0; j < SHOTS; j++) if (shot[j].alive) {          /* shot vs enemy: overlap of two boxes */
            fix size = e->kind == CARRIER ? FIXF(1.7f) : FIXF(1.1f);
            if (fabs_(shot[j].x - e->x) < size && fabs_(shot[j].y - e->y) < size && fabs_(shot[j].z - e->z) < FIXF(2.4f)) {
                shot[j].alive = 0;
                if (--e->hp <= 0) {
                    e->alive = 0; kills++;
                    n64_cue(220); score += e->kind == CARRIER ? 400 : e->kind == DART ? 150 : 100;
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
   n64_flip, and floors / things painted on them / blob shadows are tagged with n64_layer.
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
    static const color C[7] = { RGB(230, 250, 255), RGB(156, 217, 246), RGB(59, 134, 204), RGB(45, 78, 158),
                                RGB(90, 96, 120), RGB(80, 84, 110), RGB(226, 70, 60) };
    Vec3 v[7];
    fix s = n64_sin(roll), c = n64_cos(roll), flare;
    int i;
    for (i = 0; i < 7; i++) {
        fix x = FIX(P[i][0]) / 7, y = FIX(P[i][1]) / 7;      /* tenths of a unit, drawn 1.4x */
        v[i].x = FMUL(x, c) + FMUL(y, s); v[i].y = -FMUL(x, s) + FMUL(y, c); v[i].z = FIX(P[i][2]) / 7;
    }
    n64_model(ship_x, ship_y, ship_z, 0);
    n64_cull(0);
    for (i = 0; i < 7; i++) {
        color a = C[i], b = n64_mix(C[i], RGB(40, 40, 70), 90);
        if (hurt) a = n64_mix(a, RGB(255, 120, 90), hurt * 12), b = n64_mix(b, RGB(255, 120, 90), hurt * 12);
        n64_gtri(v[T[i][0]], v[T[i][1]], v[T[i][2]], a, b, b);
    }
    /* Winglets and engine sockets rotate in the same roll plane. */
    for (i=-1;i<=1;i+=2) {
        fix x=i*FIXF(0.89f);
        Vec3 root=V(FMUL(x,c),-FMUL(x,s),FIXF(-1.27f));
        Vec3 tip=V(root.x+i*c/3+s/2,root.y-i*s/3+c/2,FIXF(-1.72f));
        Vec3 rear=V(root.x,root.y,FIXF(-1.73f));
        Vec3 outer=V(root.x+i*c,root.y-i*s,FIXF(-1.21f));
        fix nozzle=FIXF(0.22f);
        n64_gtri(root,tip,rear,RGB(255,249,137),RGB(255,109,34),RGB(191,44,43));
        n64_gtri(root,outer,v[0],RGB(237,68,39),RGB(255,133,41),RGB(255,209,75));
        n64_gquad(V(root.x-nozzle,root.y+nozzle,rear.z),V(root.x+nozzle,root.y+nozzle,rear.z),
                  V(root.x+nozzle,root.y-nozzle,rear.z),V(root.x-nozzle,root.y-nozzle,rear.z),
                  RGB(84,145,188),RGB(36,76,101),RGB(24,41,68),RGB(32,51,81));
        n64_gtri(V(root.x-nozzle,root.y,rear.z-1000),V(root.x+nozzle,root.y,rear.z-1000),
                 V(root.x,root.y,FIXF(-2.52f)+(n64_cos(FIX(clock*27))>>3)),RGB(247,254,255),RGB(173,255,255),RGB(21,181,255));
    }
    /* engine glow: a half-transparent flare that breathes */
    flare = FIXF(0.28f) + FMUL(n64_sin(FIX(clock * 9)), FIXF(0.05f));
    n64_blend(1);
    n64_gquad(V(-flare, FIXF(0.1f) + flare, FIXF(-1.6f)), V(flare, FIXF(0.1f) + flare, FIXF(-1.6f)),
              V(flare, FIXF(0.1f) - flare, FIXF(-1.6f)), V(-flare, FIXF(0.1f) - flare, FIXF(-1.6f)),
              RGB(120, 200, 255), RGB(120, 200, 255), RGB(40, 80, 255), RGB(40, 80, 255));
    n64_blend(0);
    n64_cull(1);
}

static void draw_enemy(const Enemy *e)
{
    if (e->kind == DRONE) {
        n64_model(e->x, e->y, e->z, FIX(e->age * 7));
        n64_taper(FIXF(0.86f),FIXF(0.86f),FIXF(0.7f),FIXF(0.42f),RGB(164,21,45),RGB(255,89,65));
        n64_cull(0);
        n64_taper(FIXF(0.86f),FIXF(0.86f),FIXF(-0.7f),0,RGB(255,139,64),RGB(84,35,78));
        n64_cull(1);
        n64_box(FIXF(1.1f), FIXF(0.16f), FIXF(0.16f), RGB(240, 200, 70));        /* crossbar */
    } else if (e->kind == DART) {
        /* a pyramid with its point toward the player */
        Vec3 tip = V(0, 0, FIXF(-1.4f)), a = V(FIX(-1), FIXF(-0.5f), FIX(1)), b = V(FIX(1), FIXF(-0.5f), FIX(1)), c = V(0, FIXF(0.9f), FIX(1));
        n64_model(e->x, e->y, e->z, 0);
        n64_cull(0);
        n64_gtri(tip, a, c, RGB(120, 240, 160), RGB(30, 120, 90), RGB(60, 180, 120));
        n64_gtri(tip, c, b, RGB(120, 240, 160), RGB(60, 180, 120), RGB(20, 100, 80));
        n64_gtri(tip, b, a, RGB(120, 240, 160), RGB(20, 100, 80), RGB(30, 120, 90));
        n64_cull(1);
    } else {
        n64_model(e->x, e->y, e->z, FMUL(n64_sin(FIX(e->age * 3)), FIX(12)));
        n64_box(FIXF(1.5f), FIXF(0.5f), FIXF(1.5f), RGB(120, 110, 190));
        n64_model(e->x, e->y + FIXF(0.75f), e->z, FIX(e->age * 4));
        n64_box(FIXF(0.6f), FIXF(0.3f), FIXF(0.6f), e->hp > 1 ? RGB(250, 210, 90) : RGB(250, 110, 70));
    }
}

static void draw_world(void)
{
    fix cam_z = ship_z - FIX(7);
    int i, k, hor, row0, col0;

    n64_camera(cam_x, cam_y, cam_z, 0, FIX(-8));
    n64_clear(GLOW);
    hor = n64_horizon();
    n64_backdrop(0, hor - 50, SKY_TOP, SKY_MID);
    n64_backdrop(hor - 50, hor + 2, SKY_MID, GLOW);
    n64_backdrop(hor + 2, SCREEN_H, GLOW, RGB(60, 52, 110));       /* in case a gap opens under the surface */

    /* a low moon, far beyond the fog */
    n64_fog(0, 0, 0); n64_model(cam_x + FIX(30), FIX(22), cam_z + FIX(108), 0); n64_cull(0);
    for (i = 0; i < 10; i++) {
        fix a0 = FIX(i * 256 / 10), a1 = FIX((i + 1) * 256 / 10);
        n64_gtri(V(0, 0, 0), V(FMUL(n64_cos(a0), FIX(11)), FMUL(n64_sin(a0), FIX(11)), 0),
                 V(FMUL(n64_cos(a1), FIX(11)), FMUL(n64_sin(a1), FIX(11)), 0),
                 RGB(255, 244, 220), RGB(250, 200, 170), RGB(250, 200, 170));
    }
    n64_cull(1);
    n64_fog(GLOW, FIX(24), FIX(66));

    /* the surface: tiles snapped to the grid under the camera */
    n64_model(0, 0, 0, 0);
    n64_layer(LAYER_GROUND);
    row0 = F2I(cam_z) / TILE; col0 = (F2I(cam_x) + 4096) / TILE - 4096 / TILE - 4;
    for (i = 0; i < 12; i++)
        for (k = 0; k < 9; k++) {
            fix x = FIX((col0 + k) * TILE), z = FIX((row0 + i) * TILE), z0 = z;
            int lit = 95 + F2I(13*n64_sin(FIX(17*i+clock*2+k*7)));
            color c = k==5 ? RGB(128,lit,79) : RGB(lit, lit, 118);
            /* the row under the camera starts just ahead of it, never behind: a polygon
               crossing the camera plane must be clipped, which is slow on PS1 and smears
               its texture (no perspective correction there) */
            if (z0 < cam_z + FIX(1)) z0 = cam_z + FIX(1);
            n64_tquad(TEX_WATER, V(x, 0, z + FIX(TILE)), V(x + FIX(TILE), 0, z + FIX(TILE)), V(x + FIX(TILE), 0, z0), V(x, 0, z0), c, c, c, c);
        }
    n64_layer(LAYER_OBJECT);

    /* Sunlit mesas. The cap and eroded band share the same footprint. */
    for (i=0;i<9;++i) {
        int row=F2I(cam_z)/8+i+1;
        for (k=-1;k<=1;k+=2) {
            fix h=FIX(6+((row*7+k*3+13)%12));
            fix x=k*FIX(16+((row*3+k*2+8)%6)), z=FIX(row*8);
            fix yaw=FIX((row*19)&31);
            n64_model(x,FIX(-1),z,yaw);
            n64_taper(FIX(7),FIX(7),h,FIXF(0.66f),RGB(63,42,84),RGB(236,91,60));
            n64_model(x,h-FIX(1),z,yaw);
            n64_taper(FIXF(4.75f),FIXF(4.75f),FIXF(0.78f),FIXF(0.94f),RGB(236,111,53),RGB(255,206,115));
            if (row&1) {
                n64_model(x,h-FIXF(0.22f),z,yaw);
                n64_taper(FIXF(4.12f),FIXF(4.12f),FIX(3),FIXF(0.7f),RGB(180,58,49),RGB(248,157,80));
            }
        }
    }

    for (i = 0; i < ENEMIES; i++) if (enemy[i].alive) draw_enemy(&enemy[i]);
    if (state != OVER) {
        draw_ship();

    }

    /* half-transparent things last: shadow, bolts, explosions */
    n64_model(0, 0, 0, 0);
    n64_blend(1);
    if (state != OVER) {
        fix r = FIXF(1.2f) - (ship_y >> 3);
        n64_layer(LAYER_SHADOW);
        n64_quad3d(V(ship_x - r, FIXF(0.05f), ship_z + r), V(ship_x + r, FIXF(0.05f), ship_z + r),
                   V(ship_x + r, FIXF(0.05f), ship_z - r), V(ship_x - r, FIXF(0.05f), ship_z - r), RGB(0, 0, 0));
        n64_layer(LAYER_OBJECT);
    }
    n64_cull(0);
    if (pulse>108) {
        fix r=FIX(121-pulse);
        n64_model(ship_x,ship_y,ship_z,0);
        n64_taper(r,r,FIXF(0.12f),FIXF(1.02f),RGB(68,178,255),RGB(171,255,240));
        n64_model(0,0,0,0);
    }
    for (i = 0; i < SHOTS; i++) if (shot[i].alive)
        for (k = -1; k <= 1; k += 2) {
            fix x = shot[i].x + k * FIXF(0.8f), y = shot[i].y, z = shot[i].z, w = FIXF(0.14f);
            n64_gquad(V(x - w, y, z + FIX(2)), V(x + w, y, z + FIX(2)), V(x + w, y, z), V(x - w, y, z),
                      RGB(255, 255, 200), RGB(255, 255, 200), RGB(255, 160, 40), RGB(255, 160, 40));
        }
    for (i = 0; i < BOOMS; i++) if (boom[i].age) {
        /* swells and fades over 14 frames: bigger and dimmer each frame */
        fix r = FIXF(0.5f) + boom[i].age * FIXF(0.16f);
        color c = n64_mix(boom[i].c, RGB(60, 20, 30), boom[i].age * 17);
        n64_gquad(V(boom[i].x - r, boom[i].y + r, boom[i].z), V(boom[i].x + r, boom[i].y + r, boom[i].z),
                  V(boom[i].x + r, boom[i].y - r, boom[i].z), V(boom[i].x - r, boom[i].y - r, boom[i].z),
                  c, c, n64_mix(c, RGB(0, 0, 0), 120), n64_mix(c, RGB(0, 0, 0), 120));
    }
    n64_cull(1);
    n64_blend(0);
}

static void draw_hud(void)
{
    int i;
    int cross=160+F2I((ship_x-cam_x)*8);
    n64_rect(cross-10,96,5,2,RGB(80,255,240));
    n64_rect(cross+5,96,5,2,RGB(80,255,240));
    n64_panel(112,6,96,27,RGB(20,10,50));
    n64_text(144,10,"PULSE",RGB(151,254,243));
    if (pulse<120) n64_rect(120,22,80*(120-pulse)/120,5,RGB(74,241,225));
    n64_panel(6, 6, 100, 30, RGB(20, 10, 50));
    n64_text(12, 10, "SCORE", RGB(255, 200, 170));
    n64_number(54, 10, (unsigned)score, RGB(255, 255, 255));
    n64_text(12, 22, "WAVE", RGB(255, 200, 170));
    n64_number(54, 22, (unsigned)wave, RGB(255, 255, 255));
    n64_panel(214, 6, 100, 18, RGB(20, 10, 50));
    n64_text(220, 10, "SHIELD", RGB(170, 220, 255));
    for (i = 0; i < 5; i++) n64_rect(264 + i * 9, 10, 7, 7, i < shield ? RGB(110, 220, 250) : RGB(40, 40, 80));
}

/* ── GAME LOGIC (clay): the title / play / game-over state machine ── */
int main(void)
{
    n64_init();
    n64_srand(0x57A2);
    make_textures();
    n64_light(FIXF(0.5f), FIX(1), FIXF(0.9f), 90);     /* low sun ahead and to the right */
    new_game();
    cam_y = FIX(4);
    state = TITLE; prev_pad = 0;

    for (;;) {
        unsigned int pad = n64_pad();
        int start = (pad & PAD_START) && !(prev_pad & PAD_START);
        if (state == TITLE) {
            update(0, 0);
            draw_world();
            n64_logo(21,4,"SUN RAPTOR",RGB(255,255,233),RGB(251,88,80));
            n64_panel(54,192,212,34,RGB(10,28,54));
            n64_text(109,199,"A FIRE    B PULSE",RGB(255,255,255));
            n64_text(127,213,"PRESS START",n64_mix(RGB(255,255,255),RGB(251,88,80),128+(n64_sin(FIX(n64_frame*4))>>9)));
            if (start) { n64_cue(880); new_game(); state = PLAY; }
        } else if (state == PLAY) {
            update(pad, 1);
            draw_world();
            draw_hud();
            if (shield <= 0) { if (score > best) best = score; add_boom(ship_x, ship_y, ship_z, RGB(255, 200, 120)); state = OVER; }
        } else {
            update(0, 0);
            draw_world();
            n64_panel(70, 70, 180, 96, RGB(20, 10, 50));
            n64_text_big(98, 82, 2, "SHOT DOWN", RGB(255, 130, 100));
            n64_text(110, 112, "SCORE", RGB(255, 200, 170)); n64_number(160, 112, (unsigned)score, RGB(255, 255, 255));
            n64_text(110, 126, "BEST", RGB(255, 200, 170));  n64_number(160, 126, (unsigned)best, RGB(255, 230, 90));
            n64_text(110, 146, "PRESS START", RGB(255, 255, 255));
            if (start) { n64_cue(880); new_game(); state = PLAY; }
        }
        /* Lead in Hz. The bass follows the first note of each bar. */
        {
            static const unsigned short song[16] = { 330, 494, 659, 0, 784, 740, 494, 392, 330, 587, 0, 440, 392, 370, 294, 247 };
            n64_music(song, 3);
        }
        prev_pad = pad;
        n64_flip();
    }
    return 0;
}
