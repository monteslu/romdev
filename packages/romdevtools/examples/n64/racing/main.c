/*
 * racing/main.c - ALPINE RUSH: a 3D Nintendo 64 checkpoint racer.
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
 * Controls: LEFT/RIGHT steer, A (or UP) throttle, B (or DOWN) brake,
 * Hold Z to spend turbo. Clean passes refill it. START begins and restarts.
 *
 * How the world is built: the road centre x and the ground height are pure
 * functions of distance z (sums of sines), so the track is endless and costs no
 * memory. Each frame the 18 ground rows ahead of the camera are rebuilt: near
 * rows are 3 units long, far rows 6 (fewer polygons where fog hides detail).
 */
#include "n64.h"

/* ── tuning ── */
#define ROWS       18            /* ground strips drawn ahead of the camera */
#define NEAR_ROWS  12            /* of those, how many are short (3 units) */
#define ROAD_HALF  FIX(4)        /* half the tarmac width */
#define TOP_SPEED  FIXF(0.95f)   /* world units per frame (30 frames a second) */
#define CHECK_GAP  240           /* units between checkpoint arches */
#define RIVALS     3
#define FPS        30

enum { TITLE, RACE, RESULTS };
enum { TEX_GRASS, TEX_ROAD, TEX_PINE };

static const color SKY_TOP = RGB(26,103,191), HAZE = RGB(193,233,243);

static int state, timer, blink, fuel, boost;
static fix car_x, car_z, speed, cam_yaw, cam_y;
static int steer;                           /* -1, 0, 1: for the car's visual lean */
static int next_check, dist_best, bonus_show;
static fix rival_z[RIVALS], rival_lane[RIVALS], rival_speed[RIVALS];
static unsigned int prev_pad;
static texel tex[TEX_SIZE * TEX_SIZE];

/* ── the track: centre line and height as functions of distance ── */
static fix road_x(fix z)
{ return FMUL(n64_sin(FMUL(z, FIXF(1.3f))), FIX(9)) + FMUL(n64_sin(FMUL(z, FIXF(3.1f)) + FIX(40)), FIX(4)); }
static fix ground_y(fix z)
{ return FMUL(n64_sin(FMUL(z, FIXF(0.9f)) + FIX(90)), FIXF(2.4f)) + FMUL(n64_sin(FMUL(z, FIXF(2.3f))), FIXF(1.1f)); }

static Vec3 V(fix x, fix y, fix z) { Vec3 v; v.x = x; v.y = y; v.z = z; return v; }
static color grey(int g) { if (g < 0) g = 0; if (g > 255) g = 255; return RGB(g, g, g); }

/* ── HARDWARE IDIOM: textures are 32x32 texel arrays painted in code at boot and uploaded once ── */
/* needs: a TEX_SIZE*TEX_SIZE texel buffer; TEXEL(r,g,b) for a colour, TEXEL_CLEAR for a hole
   (cutouts); up to TEX_SLOTS textures. Call before the first frame. */
static void make_textures(void)
{
    int x, y;
    for (y = 0; y < TEX_SIZE; y++) for (x = 0; x < TEX_SIZE; x++) {       /* grass */
        int n = (int)(n64_rand() & 31), patch = ((x * 3 + y * 5) ^ (x * y)) & 16;
        tex[y * TEX_SIZE + x] = TEXEL(98+n+(patch?13:0), 148+n+(patch?16:0), 42+(n>>1));
    }
    n64_texture(TEX_GRASS, tex);
    for (y = 0; y < TEX_SIZE; y++) for (x = 0; x < TEX_SIZE; x++) {       /* tarmac with painted lines */
        int n = (int)(n64_rand() & 15);
        texel t = TEXEL(74 + n, 74 + n, 82 + n);
        if (x == 2 || x == 3 || x == 28 || x == 29) t = TEXEL(225, 225, 215);          /* edge lines */
        if ((x == 15 || x == 16) && y < 16) t = TEXEL(235, 200, 60);                   /* centre dashes */
        tex[y * TEX_SIZE + x] = t;
    }
    n64_texture(TEX_ROAD, tex);
    for (y=0; y<32; ++y) for (x=0; x<32; ++x) {
        int dx=x-16, n=dx<0?23:0;
        int width=y<17 ? y/2 : 6+(y-17)/2;
        texel t=TEXEL_CLEAR;
        if (y<27 && dx>=-width && dx<=width) t=TEXEL(28+n,140+n-y*2,75);
        else if (y>=27 && dx>=-1 && dx<=1) t=TEXEL(89,58,46);
        tex[32*y+x]=t;
    }
    n64_texture(TEX_PINE,tex);
}

/* ── GAME LOGIC (clay): rules, physics and tuning - reshape freely ── */

static void place_rival(int i, fix ahead)
{
    rival_z[i] = car_z + ahead;
    rival_lane[i] = FIX((int)(n64_rand() % 5) - 2) + FIXF(0.5f) * ((int)(n64_rand() & 1) ? 1 : -1);
    rival_speed[i] = FIXF(0.38f) + FIXF(0.04f) * (int)(n64_rand() % 5);
}

static void reset_race(void)
{
    int i;
    car_z = FIX(8); car_x = road_x(car_z); speed = 0; cam_yaw = 0; cam_y = ground_y(car_z) + FIX(3);
    fuel = 90; boost = 0;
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
    /* Z spends a short turbo reserve. Clean passes replenish it. */
    boost = driving && fuel && (pad & PAD_Z) && accel>0;
    if (boost) {
        if (!(prev_pad & PAD_Z)) n64_cue(784);
        --fuel;
        accel += FIXF(0.023f);
    }
    speed += accel - FMUL(speed, FIXF(0.008f));                     /* throttle minus drag */
    if (speed < 0) speed = 0;
    if (speed>TOP_SPEED && !boost) speed-=(speed-TOP_SPEED)>>2;
    if (speed>FIXF(1.22f)) speed=FIXF(1.22f);

    /* steering moves the car sideways, more at speed */
    car_x += steer * (FIXF(0.05f) + FMUL(speed, FIXF(0.22f)));
    /* Track part of the changing tangent so the stick adjusts the lane. */
    if (driving) car_x += FMUL(road_x(car_z + speed) - road_x(car_z), FIXF(0.84f));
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
            n64_cue(98); speed = FMUL(speed, FIXF(0.45f));
            rival_z[i] += FIX(4);
        }
        /* Reward a clean pass without changing the checkpoint spacing. */
        if (driving && dz < FIX(-12) && dx < ROAD_HALF) { timer += FPS; fuel += 30; if (fuel>90) fuel=90; n64_cue(660); }
        if (dz < FIX(-12)) place_rival(i, FIX(70 + (int)(n64_rand() % 40)));    /* passed: recycle ahead */
        if (dz > FIX(130)) place_rival(i, FIX(60));
    }

    if (driving) {
        if (F2I(car_z) >= next_check) { n64_cue(988); fuel=90; next_check += CHECK_GAP; timer += 14 * FPS; bonus_show = 2 * FPS; }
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
   n64_flip, and floors / things painted on them / blob shadows are tagged with n64_layer.
   The PS1 sorts polygons by distance (the layer nudges the sort); the N64 has a Z-buffer
   (the layer picks its decal mode). Keep both rules and the same code draws right on both. */
static void draw_shadow(fix x, fix y, fix z, fix hx, fix hz, fix yaw)
{
    n64_model(x, y + FIXF(0.06f), z, yaw);
    n64_layer(LAYER_SHADOW); n64_blend(1);
    n64_quad3d(V(-hx, 0, hz), V(hx, 0, hz), V(hx, 0, -hz), V(-hx, 0, -hz), RGB(0, 0, 0));
    n64_blend(0); n64_layer(LAYER_OBJECT);
}

static void draw_car(fix x, fix z, fix yaw, color body, int detailed)
{
    fix y = ground_y(z);
    fix s = n64_sin(yaw), c = n64_cos(yaw);
    int i;
    n64_model(x, y + FIXF(0.62f), z, yaw);
    n64_box(FIXF(0.85f), FIXF(0.32f), FIXF(1.7f), body);
    /* Sloping blue glass, with the lower edge stretching over the rear deck. */
    n64_model(x,y,z,yaw);
    n64_cull(0);
    for (i=-1; i<=1; i+=2) {
        fix side=i*FIXF(0.66f), sill=i*FIXF(0.82f);
        n64_gquad(V(side,FIXF(1.44f),FIXF(-0.85f)),V(side,FIXF(1.44f),FIXF(0.35f)),
                  V(sill,FIXF(0.91f),FIXF(1.1f)),V(sill,FIXF(0.91f),FIXF(-1.43f)),
                  RGB(60,141,185),RGB(92,182,211),RGB(20,37,60),RGB(18,42,67));
        n64_gquad(V(FIXF(-0.66f),FIXF(1.44f),i*FIXF(0.60f)-FIXF(0.25f)),V(FIXF(0.66f),FIXF(1.44f),i*FIXF(0.60f)-FIXF(0.25f)),
                  V(FIXF(0.82f),FIXF(0.91f),i*FIXF(1.25f)-FIXF(0.18f)),V(FIXF(-0.82f),FIXF(0.91f),i*FIXF(1.25f)-FIXF(0.18f)),
                  RGB(147,207,230),RGB(61,136,170),RGB(13,33,58),RGB(19,52,76));
    }
    n64_cull(1);
    n64_model(x-FMUL(s,FIXF(0.25f)),y+FIXF(1.46f),z-FMUL(c,FIXF(0.25f)),yaw);
    n64_box(FIXF(0.65f),FIXF(0.04f),FIXF(0.60f),body);
    if (detailed) {
        /* Rear wing, registration plate, split tail lamps and roof panel.
         * Rotate local offsets by the same yaw as the chassis. */
        n64_model(x - FMUL(s,FIXF(1.48f)), y+FIXF(1.08f), z-FMUL(c,FIXF(1.48f)), yaw);
        n64_box(FIXF(0.91f), FIXF(0.06f), FIXF(0.21f), RGB(24,34,50));
        n64_model(x-FMUL(s,FIXF(1.73f)), y+FIXF(0.53f), z-FMUL(c,FIXF(1.73f)), yaw);
        n64_box(FIXF(0.25f), FIXF(0.10f), FIXF(0.04f), RGB(245,214,108));
        n64_model(x,y,z,yaw);
        for (i=-1; i<=1; i+=2) {
            fix a=i*FIXF(0.17f), b=a+FIXF(0.14f), roof=FIXF(1.51f);
            n64_quad3d_nc(V(a,roof,FIXF(0.32f)),V(b,roof,FIXF(0.32f)),V(b,roof,FIXF(-0.83f)),V(a,roof,FIXF(-0.83f)),RGB(255,244,211));
            if (boost) {
                fix jet=i*FIXF(0.55f), length=FIXF(2.45f)+(n64_sin(FIX(blink*33))>>2);
                n64_tri3d_nc(V(jet-FIXF(0.16f),FIXF(0.39f),FIXF(-1.75f)),V(jet+FIXF(0.16f),FIXF(0.39f),FIXF(-1.75f)),V(jet,FIXF(0.21f),-length),RGB(75,248,255));
            }
        }
        n64_model(x-FMUL(s,FIXF(1.73f)),y+FIXF(0.33f),z-FMUL(c,FIXF(1.73f)),yaw);
        n64_box(FIXF(0.84f),FIXF(0.09f),FIXF(0.05f),RGB(24,32,45));
        for (i=-1; i<=1; i+=2) {
            fix dx=i*FIXF(0.58f), dz=FIXF(1.74f);
            n64_model(x+FMUL(dx,c)-FMUL(dz,s),y+FIXF(0.76f),z-FMUL(dx,s)-FMUL(dz,c),yaw);
            n64_box(FIXF(0.21f), FIXF(0.08f), FIXF(0.05f), RGB(255,210,113));
        }
    }
    if (detailed)
        for (i = 0; i < 4; i++) {            /* wheels */
            fix wx = (i & 1) ? FIXF(0.9f) : FIXF(-0.9f), wz = (i & 2) ? FIXF(1.1f) : FIXF(-1.1f);
            n64_model(x + FMUL(wx, c) + FMUL(wz, s), y + FIXF(0.34f), z - FMUL(wx, s) + FMUL(wz, c), yaw);
            n64_box(FIXF(0.16f), FIXF(0.34f), FIXF(0.38f), RGB(24, 24, 28));
        }
}

static void draw_world(void)
{
    static fix rz[ROWS + 1], rx[ROWS + 1], ry[ROWS + 1];
    static int shade[ROWS + 1];
    /* column edges, measured from the road centre: two verges and the road */
    static const signed char EDGE[6] = { -34, -11, -4, 4, 11, 34 };
    fix cam_z = car_z - FIX(7), cam_x = car_x, base;
    int i, k, base_row, hor;

    n64_camera(cam_x, cam_y, cam_z, cam_yaw, FIX(-7));
    n64_clear(HAZE);
    hor = n64_horizon();
    n64_backdrop(0, hor - 30, SKY_TOP, RGB(120, 170, 228));
    n64_backdrop(hor - 30, hor + 4, RGB(120, 170, 228), HAZE);
    n64_backdrop(hor + 4, SCREEN_H, HAZE, RGB(52, 124, 44));     /* in case a gap opens under the ground */
    n64_model(0, 0, 0, 0);

    /* mountains: far beyond the fog, so drawn with fog off; they follow the camera */
    n64_fog(0, 0, 0); n64_layer(LAYER_GROUND); n64_cull(0);
    for (i = 0; i < 9; i++) {
        fix mx = cam_x + FIX(i * 28 - 112), mz = cam_z + FIX(100 + (i % 3) * 3), w = FIX(22 + (i * 7) % 12);
        fix top = FIX(22 + (i * 11) % 16);
        Vec3 peak=V(mx,top,mz), ridge=V(mx+w/5,FIX(-4),mz-FIX(9));
        Vec3 left=V(mx-w,FIX(-4),mz), right=V(mx+w,FIX(-4),mz);
        Vec3 ice=V(mx+w/14,top*2/3,mz-FIX(3));
        n64_gtri(left,peak,ridge,HAZE,RGB(81,116,150),RGB(62,101,128));
        n64_gtri(ridge,peak,right,RGB(55,92,124),RGB(39,70,124),HAZE);
        n64_gtri(peak,V(mx-w/3,top*2/3,mz-FIX(1)),ice,RGB(255,255,255),RGB(243,242,224),RGB(229,236,254));
        n64_tri3d(peak,ice,V(mx+w/4,top*3/4,mz-FIX(1)),RGB(183,204,237));
    }
    n64_cull(1);
    n64_fog(HAZE, FIX(30), FIX(74));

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
    n64_layer(LAYER_GROUND);
    for (i = 0; i < ROWS; i++) {
        color c0 = grey(shade[i]), c1 = grey(shade[i + 1]);
        for (k = 0; k < 5; k++) {
            fix l = FIX(EDGE[k]), r = FIX(EDGE[k + 1]);
            n64_tquad(k == 2 ? TEX_ROAD : TEX_GRASS,
                      V(rx[i + 1] + l, ry[i + 1], rz[i + 1]), V(rx[i + 1] + r, ry[i + 1], rz[i + 1]),
                      V(rx[i] + r, ry[i], rz[i]), V(rx[i] + l, ry[i], rz[i]), c1, c1, c0, c0);
        }
    }
    /* red and white kerbs along the near rows */
    n64_layer(LAYER_DECAL);
    for (i = 0; i < NEAR_ROWS; i++) {
        color kc = ((base_row + i) & 1) ? RGB(214, 52, 44) : RGB(232, 232, 226);
        for (k = -1; k <= 1; k += 2) {
            fix a = k * ROAD_HALF, b = k * (ROAD_HALF + FIXF(0.7f)), lift = FIXF(0.04f);
            fix l = k < 0 ? b : a, r = k < 0 ? a : b;
            n64_gquad(V(rx[i + 1] + l, ry[i + 1] + lift, rz[i + 1]), V(rx[i + 1] + r, ry[i + 1] + lift, rz[i + 1]),
                      V(rx[i] + r, ry[i] + lift, rz[i]), V(rx[i] + l, ry[i] + lift, rz[i]), kc, kc, kc, kc);
        }
    }
    n64_layer(LAYER_OBJECT);

    /* roadside: trees and striped marker poles, placed by a hash of the row number */
    for (i = 1; i < 24; i++) {
        int row = base_row + i;
        unsigned int h = (unsigned)row * 2654435761u;
        fix z = FIX(row * 3), x = road_x(z), y = ground_y(z);
        /* Offset successive rows to break up the roadside silhouette. */
        for (k=-1; k<=1; k+=2) {
            int lane=(h >> (k<0 ? 5 : 13)) & 7;
            fix tx=x+k*FIX(8+lane), height=FIX(3+(lane&3));
            if (lane==1 || lane==6) continue;
            if (i>6) {
                n64_billboard(TEX_PINE,tx,y-FIXF(0.15f),z,FIX(6),height+FIX(3),RGB(128,128,128));
                continue;
            }
            n64_model(tx,y-FIX(1),z,0);
            n64_taper(FIXF(0.23f),FIXF(0.23f),FIX(3),FIX(1),RGB(50,33,31),RGB(142,99,54));
            n64_model(tx,y+FIX(1),z,0);
            n64_taper(FIX(2),FIX(2),height,0,RGB(15,77,77),RGB(127,204,92));
            n64_model(tx,y+FIX(1)+height/3,z,0);
            n64_taper(FIXF(1.45f),FIXF(1.45f),height,0,RGB(21,111,85),RGB(177,219,92));
        }
        if (row % 4 == 0 && i < 14) {
            for (k = -1; k <= 1; k += 2) {
                n64_model(x + k * FIXF(5.4f), y + FIXF(0.9f), z, 0);
                n64_box(FIXF(0.14f), FIXF(0.9f), FIXF(0.14f), (row & 4) ? RGB(230, 70, 40) : RGB(240, 240, 240));
            }
        }
    }

    /* the checkpoint arch */
    {
        fix z = FIX(next_check), x = road_x(z), y = ground_y(z);
        if (z - cam_z < FIX(74)) {
            n64_model(x - FIXF(5.6f), y + FIX(3), z, 0); n64_box(FIXF(0.4f), FIX(3), FIXF(0.4f), RGB(240, 200, 40));
            n64_model(x + FIXF(5.6f), y + FIX(3), z, 0); n64_box(FIXF(0.4f), FIX(3), FIXF(0.4f), RGB(240, 200, 40));
            n64_model(x, y + FIXF(6.4f), z, 0);          n64_box(FIX(6), FIXF(0.6f), FIXF(0.3f), RGB(40, 60, 150));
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
        draw_car(car_x, car_z, yaw, RGB(255,70,21), 1);
    }
}

static void draw_hud(void)
{
    int kmh = (speed * 250) >> 16, bar = (speed * 90) / TOP_SPEED, secs = (timer + FPS - 1) / FPS;
    if (bar>90) bar=90;
    n64_panel(111,6,98,30,RGB(8,16,48));
    n64_text(142,10,"TURBO",RGB(132,255,246));
    n64_rect(115,24,90,6,RGB(30,40,70));
    if (fuel) n64_grect(115,24,fuel,6,RGB(203,252,255),RGB(19,192,225));
    n64_panel(6, 6, 96, 30, RGB(8, 16, 48));
    n64_text(12, 10, "TIME", RGB(180, 200, 255));
    n64_number(48, 10, (unsigned)secs, secs <= 8 ? RGB(255, 110, 90) : RGB(255, 255, 255));
    n64_text(12, 22, "DIST", RGB(180, 200, 255));
    n64_number(48, 22, (unsigned)F2I(car_z), RGB(255, 255, 255));
    n64_panel(212, 6, 102, 30, RGB(8, 16, 48));
    n64_number(218, 10, (unsigned)kmh, RGB(255, 255, 255));
    n64_text(248, 10, "KM/H", RGB(180, 200, 255));
    n64_rect(218, 24, 90, 6, RGB(30, 40, 70));
    n64_grect(218, 24, bar, 6, RGB(250, 220, 80), RGB(230, 90, 40));
    if (bonus_show) n64_text_big(64, 60, 2, "CHECKPOINT +14", RGB(255, 230, 90));
}

/* ── GAME LOGIC (clay): the title / play / game-over state machine ── */
int main(void)
{
    n64_init();
    n64_srand(0x1337);
    make_textures();
    n64_light(FIXF(-0.5f), FIX(1), FIXF(-0.6f), 120);
    reset_race();
    state = TITLE; prev_pad = 0;

    for (;;) {
        unsigned int pad = n64_pad();
        int start = (pad & PAD_START) && !(prev_pad & PAD_START);
        blink++;
        if (state == TITLE) {
            update(0, 0);
            draw_world();
            n64_logo(21,4,"ALPINE RUSH",RGB(255,255,233),RGB(255,92,34));
            n64_panel(54,192,212,34,RGB(10,28,54));
            n64_text(79,199,"A GAS    B BRAKE    Z TURBO",RGB(255,255,255));
            n64_text(127,213,"PRESS START",n64_mix(RGB(255,255,255),RGB(255,92,34),128+(n64_sin(FIX(n64_frame*4))>>9)));
            if (start) { n64_cue(880); reset_race(); state = RACE; }
        } else if (state == RACE) {
            update(pad, 1);
            draw_world();
            draw_hud();
            if (timer == 0) { if (F2I(car_z) > dist_best) dist_best = F2I(car_z); state = RESULTS; }
        } else {
            update(0, 0);
            draw_world();
            n64_panel(60, 60, 200, 110, RGB(8, 16, 48));
            n64_text_big(94, 72, 2, "TIME UP", RGB(255, 120, 90));
            n64_text(84, 106, "DISTANCE", RGB(180, 200, 255));  n64_number(160, 106, (unsigned)F2I(car_z), RGB(255, 255, 255));
            n64_text(84, 122, "BEST", RGB(180, 200, 255));      n64_number(160, 122, (unsigned)dist_best, RGB(255, 230, 90));
            n64_text(92, 148, "START TO RACE AGAIN", RGB(255, 255, 255));
            if (start) { n64_cue(880); reset_race(); state = RACE; }
        }
        /* Lead in Hz. The bass follows the first note of each bar. */
        {
            static const unsigned short song[16] = { 294, 0, 440, 587, 523, 440, 349, 392, 294, 349, 440, 0, 523, 494, 440, 330 };
            n64_music(song, 3);
        }
        prev_pad = pad;
        n64_flip();
    }
    return 0;
}
