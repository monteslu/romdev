/*
 * racing/main.c - POLE BENDER: a 3D PlayStation checkpoint racer.
 *
 * A road winds over rolling hills toward a mountain horizon. Hold the throttle,
 * steer through the bends, pass the slower traffic and reach each checkpoint
 * arch before the clock runs out. Leaving the tarmac or hitting a car costs speed.
 *
 * What it shows off:
 *   - a real 3D world: textured ground and road built from quads every frame,
 *     Gouraud-shaded by the slope of the hills, fading into depth-cue fog
 *   - lit box models (cars, marker poles, checkpoint arch) with blob shadows
 *   - cutout billboards (trees), a gradient sky and a mountain range
 *   - a chase camera, a HUD with text, a title / race / results flow
 *
 * Controls: LEFT/RIGHT steer, CROSS (or UP) throttle, SQUARE (or DOWN) brake,
 * START begins and restarts.
 *
 * How the world is built: the road centre x and the ground height are pure
 * functions of distance z (sums of sines), so the track is endless and costs no
 * memory. Each frame the 18 ground rows ahead of the camera are rebuilt: near
 * rows are 3 units long, far rows 6 (fewer polygons where fog hides detail).
 */
#include "psx.h"

/* ── tuning ── */
#define ROWS       18            /* ground strips drawn ahead of the camera */
#define NEAR_ROWS  12            /* of those, how many are short (3 units) */
#define ROAD_HALF  FIX(4)        /* half the tarmac width */
#define TOP_SPEED  FIXF(0.95f)   /* world units per frame (30 frames a second) */
#define CHECK_GAP  240           /* units between checkpoint arches */
#define RIVALS     3
#define FPS        30

enum { TITLE, RACE, RESULTS };
enum { TEX_GRASS, TEX_ROAD, TEX_TREE };

static const color SKY_TOP = RGB(40, 96, 200), HAZE = RGB(176, 208, 236);

static int state, timer, blink;
static fix car_x, car_z, speed, cam_yaw, cam_y;
static int steer;                           /* -1, 0, 1: for the car's visual lean */
static int next_check, dist_best, bonus_show;
static fix rival_z[RIVALS], rival_lane[RIVALS], rival_speed[RIVALS];
static unsigned int prev_pad;
static texel tex[TEX_SIZE * TEX_SIZE];

/* ── the track: centre line and height as functions of distance ── */
static fix road_x(fix z)
{ return FMUL(psx_sin(FMUL(z, FIXF(1.3f))), FIX(9)) + FMUL(psx_sin(FMUL(z, FIXF(3.1f)) + FIX(40)), FIX(4)); }
static fix ground_y(fix z)
{ return FMUL(psx_sin(FMUL(z, FIXF(0.9f)) + FIX(90)), FIXF(2.4f)) + FMUL(psx_sin(FMUL(z, FIXF(2.3f))), FIXF(1.1f)); }

static Vec3 V(fix x, fix y, fix z) { Vec3 v; v.x = x; v.y = y; v.z = z; return v; }
static color grey(int g) { if (g < 0) g = 0; if (g > 255) g = 255; return RGB(g, g, g); }

/* ── HARDWARE IDIOM: textures are 32x32 texel arrays painted in code at boot and uploaded once ── */
/* needs: a TEX_SIZE*TEX_SIZE texel buffer; TEXEL(r,g,b) for a colour, TEXEL_CLEAR for a hole
   (cutouts); up to TEX_SLOTS textures. Call before the first frame. */
static void make_textures(void)
{
    int x, y;
    for (y = 0; y < TEX_SIZE; y++) for (x = 0; x < TEX_SIZE; x++) {       /* grass */
        int n = (int)(psx_rand() & 31), patch = ((x * 3 + y * 5) ^ (x * y)) & 16;
        tex[y * TEX_SIZE + x] = TEXEL(34 + n + (patch ? 14 : 0), 110 + n * 2 + (patch ? 18 : 0), 30 + (n >> 1));
    }
    psx_texture(TEX_GRASS, tex);
    for (y = 0; y < TEX_SIZE; y++) for (x = 0; x < TEX_SIZE; x++) {       /* tarmac with painted lines */
        int n = (int)(psx_rand() & 15);
        texel t = TEXEL(74 + n, 74 + n, 82 + n);
        if (x == 2 || x == 3 || x == 28 || x == 29) t = TEXEL(225, 225, 215);          /* edge lines */
        if ((x == 15 || x == 16) && y < 16) t = TEXEL(235, 200, 60);                   /* centre dashes */
        tex[y * TEX_SIZE + x] = t;
    }
    psx_texture(TEX_ROAD, tex);
    for (y = 0; y < TEX_SIZE; y++) for (x = 0; x < TEX_SIZE; x++) {       /* tree: round crown on a trunk */
        int dx = x - 16, dy = y - 12, d = dx * dx + dy * dy;
        texel t = TEXEL_CLEAR;
        if (d < 136) {
            int lightside = (dx + dy < -4) ? 34 : 0, n = (int)(psx_rand() & 15);
            t = TEXEL(26 + lightside + n, 96 + lightside + n * 2, 36 + n);
        } else if (dx >= -2 && dx <= 1 && y >= 12 && y < 31) t = TEXEL(104, 70, 40);
        tex[y * TEX_SIZE + x] = t;
    }
    psx_texture(TEX_TREE, tex);
}

/* ── GAME LOGIC (clay): rules, physics and tuning - reshape freely ── */

static void place_rival(int i, fix ahead)
{
    rival_z[i] = car_z + ahead;
    rival_lane[i] = FIX((int)(psx_rand() % 5) - 2) + FIXF(0.5f) * ((int)(psx_rand() & 1) ? 1 : -1);
    rival_speed[i] = FIXF(0.38f) + FIXF(0.04f) * (int)(psx_rand() % 5);
}

static void reset_race(void)
{
    int i;
    car_z = FIX(8); car_x = road_x(car_z); speed = 0; cam_yaw = 0; cam_y = ground_y(car_z) + FIX(3);
    timer = 40 * FPS; next_check = CHECK_GAP; bonus_show = 0;
    for (i = 0; i < RIVALS; i++) place_rival(i, FIX(40 + i * 34));
}

/* update */
static void update(unsigned int pad, int driving)
{
    int i;
    fix off, accel = 0;
    steer = 0;
    if (driving) {
        if (pad & (PAD_ACTION | PAD_UP)) accel = FIXF(0.014f);
        if (pad & (PAD_ALT | PAD_DOWN)) accel = FIXF(-0.035f);
        if (pad & PAD_LEFT) steer = -1;
        if (pad & PAD_RIGHT) steer = 1;
    } else accel = (speed < FIXF(0.5f)) ? FIXF(0.014f) : 0;         /* title screen: cruise */
    speed += accel - FMUL(speed, FIXF(0.008f));                     /* throttle minus drag */
    if (speed < 0) speed = 0;
    if (speed > TOP_SPEED) speed = TOP_SPEED;

    /* steering moves the car sideways, more at speed */
    car_x += steer * (FIXF(0.05f) + FMUL(speed, FIXF(0.22f)));
    car_z += speed;
    if (!driving) car_x = road_x(car_z);                            /* title screen: follow the road */
    off = car_x - road_x(car_z);
    if (off > ROAD_HALF || off < -ROAD_HALF) speed -= FMUL(speed, FIXF(0.035f));   /* grass drags */
    if (off > FIX(11)) car_x = road_x(car_z) + FIX(11);
    if (off < FIX(-11)) car_x = road_x(car_z) - FIX(11);

    for (i = 0; i < RIVALS; i++) {
        fix dz, dx;
        rival_z[i] += rival_speed[i];
        dz = rival_z[i] - car_z;
        dx = road_x(rival_z[i]) + rival_lane[i] - car_x;
        if (dx < 0) dx = -dx;
        if (driving && dz > FIX(-3) && dz < FIX(3) && dx < FIXF(1.9f)) {       /* bump */
            speed = FMUL(speed, FIXF(0.45f));
            rival_z[i] += FIX(4);
        }
        if (dz < FIX(-12)) place_rival(i, FIX(70 + (int)(psx_rand() % 40)));    /* passed: recycle ahead */
        if (dz > FIX(130)) place_rival(i, FIX(60));
    }

    if (driving) {
        if (F2I(car_z) >= next_check) { next_check += CHECK_GAP; timer += 14 * FPS; bonus_show = 2 * FPS; }
        if (bonus_show) bonus_show--;
        if (timer > 0) timer--;
    }

    /* chase camera: eases toward looking at the road a little way ahead */
    {
        fix look = road_x(car_z + FIX(14)) - car_x;
        if (look > FIX(9)) look = FIX(9);
        if (look < FIX(-9)) look = FIX(-9);
        cam_yaw += (FMUL(look, FIXF(1.3f)) - cam_yaw) >> 3;
        cam_y += (ground_y(car_z - FIX(6)) + FIXF(3.2f) - cam_y) >> 2;
    }
}

/* ── HARDWARE IDIOM: frame order and surface layers ── */
/* needs: every frame goes clear -> backdrop -> solid 3D -> half-transparent 3D -> HUD ->
   psx_vsync, and floors / things painted on them / blob shadows are tagged with psx_layer.
   The PS1 sorts polygons by distance (the layer nudges the sort); the N64 has a Z-buffer
   (the layer picks its decal mode). Keep both rules and the same code draws right on both. */
static void draw_shadow(fix x, fix y, fix z, fix hx, fix hz, fix yaw)
{
    psx_model(x, y + FIXF(0.06f), z, yaw);
    psx_layer(LAYER_SHADOW); psx_blend(1);
    psx_quad3d(V(-hx, 0, hz), V(hx, 0, hz), V(hx, 0, -hz), V(-hx, 0, -hz), RGB(0, 0, 0));
    psx_blend(0); psx_layer(LAYER_OBJECT);
}

static void draw_car(fix x, fix z, fix yaw, color body, int detailed)
{
    fix y = ground_y(z);
    fix s = psx_sin(yaw), c = psx_cos(yaw);
    int i;
    psx_model(x, y + FIXF(0.62f), z, yaw);
    psx_box(FIXF(0.85f), FIXF(0.32f), FIXF(1.7f), body);
    /* cabin sits a little behind the middle: offset along the car's own forward axis */
    psx_model(x - FMUL(s, FIXF(0.25f)), y + FIXF(1.18f), z - FMUL(c, FIXF(0.25f)), yaw);
    psx_box(FIXF(0.66f), FIXF(0.26f), FIXF(0.8f), RGB(40, 52, 70));
    if (detailed)
        for (i = 0; i < 4; i++) {            /* wheels */
            fix wx = (i & 1) ? FIXF(0.9f) : FIXF(-0.9f), wz = (i & 2) ? FIXF(1.1f) : FIXF(-1.1f);
            psx_model(x + FMUL(wx, c) + FMUL(wz, s), y + FIXF(0.34f), z - FMUL(wx, s) + FMUL(wz, c), yaw);
            psx_box(FIXF(0.16f), FIXF(0.34f), FIXF(0.38f), RGB(24, 24, 28));
        }
}

static void draw_world(void)
{
    static fix rz[ROWS + 1], rx[ROWS + 1], ry[ROWS + 1];
    static int shade[ROWS + 1];
    /* column edges, measured from the road centre: 4 grass tiles, the road, 4 more */
    static const signed char EDGE[10] = { -34, -26, -18, -10, -4, 4, 10, 18, 26, 34 };
    fix cam_z = car_z - FIX(7), cam_x = car_x, base;
    int i, k, base_row, hor;

    psx_camera(cam_x, cam_y, cam_z, cam_yaw, FIX(-7));
    psx_clear(HAZE);
    hor = psx_horizon();
    psx_backdrop(0, hor - 30, SKY_TOP, RGB(120, 170, 228));
    psx_backdrop(hor - 30, hor + 4, RGB(120, 170, 228), HAZE);
    psx_backdrop(hor + 4, SCREEN_H, HAZE, RGB(52, 124, 44));     /* in case a gap opens under the ground */
    psx_model(0, 0, 0, 0);

    /* mountains: far beyond the fog, so drawn with fog off; they follow the camera */
    psx_fog(0, 0, 0); psx_layer(LAYER_GROUND); psx_cull(0);
    for (i = 0; i < 9; i++) {
        fix mx = cam_x + FIX(i * 28 - 112), mz = cam_z + FIX(100 + (i % 3) * 3), w = FIX(22 + (i * 7) % 12);
        fix top = FIX(13 + (i * 11) % 14);
        color rock = RGB(96, 118, 160), snow = RGB(236, 242, 250);
        psx_gtri(V(mx - w, FIX(-4), mz), V(mx, top, mz), V(mx + w, FIX(-4), mz),
                 psx_mix(rock, HAZE, 120), (i & 1) ? snow : psx_mix(rock, snow, 110), psx_mix(rock, HAZE, 170));
    }
    psx_cull(1);
    psx_fog(HAZE, FIX(30), FIX(74));

    /* row boundaries: z, road centre, height, and a light level from the slope */
    base_row = F2I(cam_z) / 3;
    base = FIX(base_row * 3);
    for (i = 0; i <= ROWS; i++) {
        rz[i] = base + FIX(i <= NEAR_ROWS ? i * 3 : NEAR_ROWS * 3 + (i - NEAR_ROWS) * 6);
        /* the first row starts just ahead of the camera, never behind it: a polygon
           that crosses the camera plane has to be clipped, which is slow on PS1 and
           smears its texture (no perspective correction there) */
        if (i == 0 && rz[0] < cam_z + FIX(1)) rz[0] = cam_z + FIX(1);
        rx[i] = road_x(rz[i]); ry[i] = ground_y(rz[i]);
    }
    for (i = 0; i <= ROWS; i++) {
        int j = i < ROWS ? i : i - 1;
        fix slope = FDIV(ry[j + 1] - ry[j], rz[j + 1] - rz[j]);      /* rise over run */
        shade[i] = 122 + ((slope * 190) >> 16);                      /* uphill faces the sun */
    }

    /* ground + road, far rows first is not needed: the lib sorts */
    psx_layer(LAYER_GROUND);
    for (i = 0; i < ROWS; i++) {
        color c0 = grey(shade[i]), c1 = grey(shade[i + 1]);
        for (k = 0; k < 9; k++) {
            fix l = FIX(EDGE[k]), r = FIX(EDGE[k + 1]);
            psx_tquad(k == 4 ? TEX_ROAD : TEX_GRASS,
                      V(rx[i + 1] + l, ry[i + 1], rz[i + 1]), V(rx[i + 1] + r, ry[i + 1], rz[i + 1]),
                      V(rx[i] + r, ry[i], rz[i]), V(rx[i] + l, ry[i], rz[i]), c1, c1, c0, c0);
        }
    }
    /* red and white kerbs along the near rows */
    psx_layer(LAYER_DECAL);
    for (i = 0; i < NEAR_ROWS; i++) {
        color kc = ((base_row + i) & 1) ? RGB(214, 52, 44) : RGB(232, 232, 226);
        for (k = -1; k <= 1; k += 2) {
            fix a = k * ROAD_HALF, b = k * (ROAD_HALF + FIXF(0.7f)), lift = FIXF(0.04f);
            fix l = k < 0 ? b : a, r = k < 0 ? a : b;
            psx_gquad(V(rx[i + 1] + l, ry[i + 1] + lift, rz[i + 1]), V(rx[i + 1] + r, ry[i + 1] + lift, rz[i + 1]),
                      V(rx[i] + r, ry[i] + lift, rz[i]), V(rx[i] + l, ry[i] + lift, rz[i]), kc, kc, kc, kc);
        }
    }
    psx_layer(LAYER_OBJECT);

    /* roadside: trees and striped marker poles, placed by a hash of the row number */
    for (i = 1; i < 24; i++) {
        int row = base_row + i;
        unsigned int h = (unsigned)row * 2654435761u;
        fix z = FIX(row * 3), x = road_x(z), y = ground_y(z);
        if ((h >> 28) < 6) {
            fix side = (h & 0x100) ? FIX(1) : FIX(-1);
            fix d = FIX(8 + (int)((h >> 12) % 16));
            int big = (int)((h >> 20) & 3);
            psx_billboard(TEX_TREE, x + FMUL(side, d), y - FIXF(0.2f), z, FIX(5 + big), FIX(7 + big * 2), RGB(128, 128, 128));
        }
        if (row % 4 == 0 && i < 14) {
            for (k = -1; k <= 1; k += 2) {
                psx_model(x + k * FIXF(5.4f), y + FIXF(0.9f), z, 0);
                psx_box(FIXF(0.14f), FIXF(0.9f), FIXF(0.14f), (row & 4) ? RGB(230, 70, 40) : RGB(240, 240, 240));
            }
        }
    }

    /* the checkpoint arch */
    {
        fix z = FIX(next_check), x = road_x(z), y = ground_y(z);
        if (z - cam_z < FIX(74)) {
            psx_model(x - FIXF(5.6f), y + FIX(3), z, 0); psx_box(FIXF(0.4f), FIX(3), FIXF(0.4f), RGB(240, 200, 40));
            psx_model(x + FIXF(5.6f), y + FIX(3), z, 0); psx_box(FIXF(0.4f), FIX(3), FIXF(0.4f), RGB(240, 200, 40));
            psx_model(x, y + FIXF(6.4f), z, 0);          psx_box(FIX(6), FIXF(0.6f), FIXF(0.3f), RGB(40, 60, 150));
        }
    }

    /* traffic, then the player's car */
    for (i = 0; i < RIVALS; i++) {
        static const color PAINT[RIVALS] = { RGB(240, 196, 40), RGB(60, 150, 230), RGB(70, 190, 100) };
        fix z = rival_z[i], x = road_x(z) + rival_lane[i];
        fix yaw = FMUL(road_x(z + FIX(2)) - road_x(z), FIX(20));
        if (z - cam_z < FIX(2) || z - cam_z > FIX(74)) continue;
        draw_shadow(x, ground_y(z), z, FIXF(1.0f), FIXF(1.9f), yaw);
        draw_car(x, z, yaw, PAINT[i], 0);
    }
    {
        fix yaw = FMUL(road_x(car_z + FIX(2)) - road_x(car_z), FIX(20)) + steer * FIX(5);
        draw_shadow(car_x, ground_y(car_z), car_z, FIXF(1.0f), FIXF(1.9f), yaw);
        draw_car(car_x, car_z, yaw, RGB(226, 44, 40), 1);
    }
}

static void draw_hud(void)
{
    int kmh = (speed * 250) >> 16, bar = (speed * 90) / TOP_SPEED, secs = (timer + FPS - 1) / FPS;
    psx_panel(6, 6, 96, 30, RGB(8, 16, 48));
    psx_text(12, 10, "TIME", RGB(180, 200, 255));
    psx_number(48, 10, (unsigned)secs, secs <= 8 ? RGB(255, 110, 90) : RGB(255, 255, 255));
    psx_text(12, 22, "DIST", RGB(180, 200, 255));
    psx_number(48, 22, (unsigned)F2I(car_z), RGB(255, 255, 255));
    psx_panel(212, 6, 102, 30, RGB(8, 16, 48));
    psx_number(218, 10, (unsigned)kmh, RGB(255, 255, 255));
    psx_text(248, 10, "KM/H", RGB(180, 200, 255));
    psx_rect(218, 24, 90, 6, RGB(30, 40, 70));
    psx_grect(218, 24, bar, 6, RGB(250, 220, 80), RGB(230, 90, 40));
    if (bonus_show) psx_text_big(64, 60, 2, "CHECKPOINT +14", RGB(255, 230, 90));
}

/* ── GAME LOGIC (clay): the title / play / game-over state machine ── */
int main(void)
{
    psx_init();
    psx_srand(0x1337);
    make_textures();
    psx_light(FIXF(-0.5f), FIX(1), FIXF(-0.6f), 120);
    reset_race();
    state = TITLE; prev_pad = 0;

    for (;;) {
        unsigned int pad = psx_pad();
        int start = (pad & PAD_START) && !(prev_pad & PAD_START);
        blink++;
        if (state == TITLE) {
            update(0, 0);
            draw_world();
            psx_text_big(46, 40, 3, "POLE BENDER", RGB(255, 226, 80));
            psx_text(88, 72, "A CHECKPOINT ROAD RACE", RGB(255, 255, 255));
            /* a slow pulse, not a blink */
            psx_text(110, 196, "PRESS START", psx_mix(RGB(255, 255, 255), RGB(110, 140, 200), (psx_sin(FIX(blink * 4)) >> 9) + 128));
            if (start) { reset_race(); state = RACE; }
        } else if (state == RACE) {
            update(pad, 1);
            draw_world();
            draw_hud();
            if (timer == 0) { if (F2I(car_z) > dist_best) dist_best = F2I(car_z); state = RESULTS; }
        } else {
            update(0, 0);
            draw_world();
            psx_panel(60, 60, 200, 110, RGB(8, 16, 48));
            psx_text_big(94, 72, 2, "TIME UP", RGB(255, 120, 90));
            psx_text(84, 106, "DISTANCE", RGB(180, 200, 255));  psx_number(160, 106, (unsigned)F2I(car_z), RGB(255, 255, 255));
            psx_text(84, 122, "BEST", RGB(180, 200, 255));      psx_number(160, 122, (unsigned)dist_best, RGB(255, 230, 90));
            psx_text(92, 148, "START TO RACE AGAIN", RGB(255, 255, 255));
            if (start) { reset_race(); state = RACE; }
        }
        prev_pad = pad;
        psx_vsync();
    }
    return 0;
}
