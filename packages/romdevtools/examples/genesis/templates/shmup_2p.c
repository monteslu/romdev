/* ── shmup_2p.c - Genesis SGDK two-player competitive shooter ───────
 *
 * Same shape as `shmup` but with TWO player ships, one per controller
 * port. Each player has their own bullet pool (4 slots each) and their
 * own score. The first ship to reach 100 wins the round. Press
 * START after the result for a rematch.
 *
 * Designed for the romdev playtest window with two USB
 * controllers plugged in (R23c hot-plug lands a 2nd pad in port 1).
 * When no second pad is connected, port 2's ship just sits idle - the
 * single-player `shmup` template is still the right pick for that case.
 *
 * SAT layout (well under the 80-sprite Genesis cap):
 *   slot 0          → player 1 (port 0)
 *   slot 1          → player 2 (port 1)
 *   slot 2..5       → P1 bullets (4)
 *   slot 6..9       → P2 bullets (4)
 *   slot 10..15     → enemies (6)
 *   total 16 < 80   → zero flicker
 */

#include <genesis.h>
#include "arcade.h"

#define MAX_BULLETS_PP 4
#define MAX_ENEMIES    6

typedef struct { s16 x, y; bool alive; } Obj;

static Obj p1, p2;
static Obj p1_bullets[MAX_BULLETS_PP];
static Obj p2_bullets[MAX_BULLETS_PP];
static Obj enemies[MAX_ENEMIES];
static u16 score_p1, score_p2;
static u16 spawn_timer;

static bool aabb(Obj* a, Obj* b) {
    return (a->x < b->x + 8) && (a->x + 8 > b->x)
        && (a->y < b->y + 8) && (a->y + 8 > b->y);
}

static void fire(Obj* ship, Obj* pool) {
    u16 i;
    for (i = 0; i < MAX_BULLETS_PP; i++) {
        if (!pool[i].alive) {
            pool[i].x = ship->x;
            pool[i].y = ship->y - 8;
            pool[i].alive = TRUE;
            return;
        }
    }
}

/* Galois LFSR (taps $B8), period 255 -- real per-spawn randomness.
 * The old code derived the spawn column from spawn_timer, but the caller
 * resets spawn_timer just before calling here, so it was CONSTANT and
 * every enemy spawned in the same left column/lane. */
static u8 rng_state = 0xA5;
static u8 rand8(void) {
  u8 lsb = (u8)(rng_state & 1);
  rng_state >>= 1;
  if (lsb) rng_state ^= 0xB8;
  return rng_state;
}

static void spawn_enemy(void) {
    u16 i;
    for (i = 0; i < MAX_ENEMIES; i++) {
        if (!enemies[i].alive) {
            enemies[i].x = (s16)((((u16)rand8()) * (320 - 16)) >> 8) + 8;
            enemies[i].y = 20;
            enemies[i].alive = TRUE;
            return;
        }
    }
}

static void render_scores(void) {
    char buf[6];
    u16 v;
    s16 i;
    /* P1 score in top-left. */
    v = score_p1;
    for (i = 4; i >= 0; i--) { buf[i] = '0' + (v % 10); v /= 10; }
    buf[5] = 0;
    VDP_drawText(buf, 4, 1);
    /* P2 score in top-right. */
    v = score_p2;
    for (i = 4; i >= 0; i--) { buf[i] = '0' + (v % 10); v /= 10; }
    VDP_drawText(buf, 33, 1);
}

int main(bool hard) {
    (void)hard;

    space_init();
    music_start(6, "30201030506050703530201030306050");

    p1.x = 100; p1.y = 180; p1.alive = TRUE;
    p2.x = 220; p2.y = 180; p2.alive = TRUE;
    {
        u16 i;
        for (i = 0; i < MAX_BULLETS_PP; i++) p1_bullets[i].alive = FALSE;
        for (i = 0; i < MAX_BULLETS_PP; i++) p2_bullets[i].alive = FALSE;
        for (i = 0; i < MAX_ENEMIES; i++) enemies[i].alive = FALSE;
    }
    score_p1 = 0;
    score_p2 = 0;
    spawn_timer = 0;

    VDP_drawText("P1",    1, 1);
    VDP_drawText("P2",   30, 1);
    VDP_drawText("D-PAD MOVE  A/C FIRE", 10, 26);

    u16 clock = 0;

    VDP_drawText("FIRST TO 100", 14, 1);
    while (TRUE) {
        VDP_setVerticalScroll(BG_B, -(s16)(++clock & 255));
        u16 pad1 = JOY_readJoypad(JOY_1);
        u16 pad2 = JOY_readJoypad(JOY_2);

        /* P1 movement + fire. */
        if (pad1 & BUTTON_LEFT  && p1.x > 8)          p1.x -= 2;
        if (pad1 & BUTTON_RIGHT && p1.x < 320 - 16)   p1.x += 2;
        if (pad1 & BUTTON_UP    && p1.y > 16)         p1.y -= 2;
        if (pad1 & BUTTON_DOWN  && p1.y < 224 - 16)   p1.y += 2;
        if ((pad1 & (BUTTON_A | BUTTON_C)) && !(clock & 7)) {
            fire(&p1, p1_bullets);
            chime(660, 3);
        }

        /* P2 uses the same controls on the second pad. */
        if (pad2 & BUTTON_LEFT  && p2.x > 8)          p2.x -= 2;
        if (pad2 & BUTTON_RIGHT && p2.x < 320 - 16)   p2.x += 2;
        if (pad2 & BUTTON_UP    && p2.y > 16)         p2.y -= 2;
        if (pad2 & BUTTON_DOWN  && p2.y < 224 - 16)   p2.y += 2;
        if ((pad2 & (BUTTON_A | BUTTON_C)) && !(clock & 7)) {
            fire(&p2, p2_bullets);
            chime(880, 3);
        }

        /* Bullet motion + offscreen cleanup. */
        u16 i, j;
        for (i = 0; i < MAX_BULLETS_PP; i++) {
            if (p1_bullets[i].alive) {
                p1_bullets[i].y -= 4;
                if (p1_bullets[i].y < -8) p1_bullets[i].alive = FALSE;
            }
            if (p2_bullets[i].alive) {
                p2_bullets[i].y -= 4;
                if (p2_bullets[i].y < -8) p2_bullets[i].alive = FALSE;
            }
        }

        if (score_p1 >= 100 || score_p2 >= 100) {
            marquee(BG_A, score_p1 >= 100 ? "P1 WINS" : "P2 WINS", 10, 0xEEE, 0x8EA, 0x282);
            VDP_drawText("START FOR REMATCH", 12, 16);
            do {
                music_frame();
                SYS_doVBlankProcess();
            } while (!(JOY_readJoypad(JOY_1) & BUTTON_START));
            VDP_clearTextArea(0, 10, 40, 7);
            score_p1 = score_p2 = 0;
            for (i = 0; i < MAX_ENEMIES; ++i) enemies[i].alive = FALSE;
            for (i = 0; i < MAX_BULLETS_PP; ++i)
                p1_bullets[i].alive = p2_bullets[i].alive = FALSE;
        }

        /* Enemy motion + cleanup. */
        for (i = 0; i < MAX_ENEMIES; i++) {
            if (!enemies[i].alive) continue;
            enemies[i].y += 1 + (i & 1);
            if (enemies[i].y > 224) enemies[i].alive = FALSE;
        }
        if (++spawn_timer >= 28) {
            spawn_timer = 0;
            spawn_enemy();
        }

        /* Bullet × enemy collisions - whoever hit first scores. */
        for (j = 0; j < MAX_ENEMIES; j++) {
            if (!enemies[j].alive) continue;
            for (i = 0; i < MAX_BULLETS_PP; i++) {
                if (p1_bullets[i].alive && aabb(&p1_bullets[i], &enemies[j])) {
                    p1_bullets[i].alive = FALSE;
                    enemies[j].alive = FALSE;
                    if (score_p1 < 65500u) score_p1 += 10;
                    impact(8);
                    break;
                }
            }
            if (!enemies[j].alive) continue;
            for (i = 0; i < MAX_BULLETS_PP; i++) {
                if (p2_bullets[i].alive && aabb(&p2_bullets[i], &enemies[j])) {
                    p2_bullets[i].alive = FALSE;
                    enemies[j].alive = FALSE;
                    if (score_p2 < 65500u) score_p2 += 10;
                    impact(8);
                    break;
                }
            }
        }

        /* SAT staging - fixed slot layout. */
        VDP_setSprite(0, p1.x-4, p1.y-4, SPRITE_SIZE(2, 2),
                      TILE_ATTR_FULL(PAL0, 1, 0, 0, T_SHIP));
        VDP_setSprite(1, p2.x-4, p2.y-4, SPRITE_SIZE(2, 2),
                      TILE_ATTR_FULL(PAL3, 1, 0, 0, T_SHIP));
        for (i = 0; i < MAX_BULLETS_PP; i++) {
            s16 by = p1_bullets[i].alive ? p1_bullets[i].y : -16;
            VDP_setSprite(2 + i, p1_bullets[i].x, by, SPRITE_SIZE(1, 1),
                          TILE_ATTR_FULL(PAL1, 1, 0, 0, T_BULLET));
        }
        for (i = 0; i < MAX_BULLETS_PP; i++) {
            s16 by = p2_bullets[i].alive ? p2_bullets[i].y : -16;
            VDP_setSprite(6 + i, p2_bullets[i].x, by, SPRITE_SIZE(1, 1),
                          TILE_ATTR_FULL(PAL1, 1, 0, 0, T_BULLET));
        }
        for (i = 0; i < MAX_ENEMIES; i++) {
            s16 ey = enemies[i].alive ? enemies[i].y : -16;
            VDP_setSprite(10 + i, enemies[i].x-4, ey-4, SPRITE_SIZE(2, 2),
                          TILE_ATTR_FULL(PAL2, 1, 0, 0, T_ENEMY));
        }
        VDP_linkSprites(0, 16);
        VDP_updateSprites(16, DMA_QUEUE);

        render_scores();

        music_frame();
        SYS_doVBlankProcess();
    }
    return 0;
}
