/* The title screen renders this - examples({op:'fork'}) stamps your game's
 * name here automatically. Keep it ≤16 chars of A-Z 0-9 space dash. */
#define GAME_TITLE "CINDER SPRINT"

/* Edit these values, then build and run. Keep the coin identifiers in the
 * engine and art even when your pickups represent lights, keys or fruit.
 * Zero switches back to the endless scrolling runner with spikes. */
#define PICKUP_NAME "COINS"   /* 1 to 6 letters, uppercase */
#define PICKUP_GOAL 5         /* 1 to 5, or 0 for endless */
#define RETURN_HOME 1         /* 0 wins immediately after the last pickup */
#if PICKUP_GOAL < 0 || PICKUP_GOAL > 5
#error PICKUP_GOAL must be between 0 and 5
#endif
typedef char pickup_name_must_fit[(sizeof(PICKUP_NAME) >= 2 && sizeof(PICKUP_NAME) <= 7) ? 1 : -1];

/* Screen coordinates in goal mode. Smaller goals use the first N pairs. */
static const u16 goal_x[5] = { 56, 96, 128, 152, 210 };
static const u16 goal_y[5] = { 152, 136, 140, 144, 160 };

#define MELODY "10302050300020506050503020102030"

/* ── GAME LOGIC (clay) - physics + tuning (Q4.4 fixed point: 16 = 1 px) ── */
#define GRAVITY_Q44    1     /* +1/16 px per frame per frame               */
#define JUMP_VEL_Q44 (-40)   /* launch vy → ~50 px apex (~6 tile rows)     */
#define MAX_VY_Q44    80     /* terminal 5 px/frame - MUST stay under 6:   *
                              * the landing probe's 6-px window can't      *
                              * catch a faster fall (tunnelling)           */
#define MOVE_SPEED     2     /* px/frame walk + scroll speed               */
#define SCROLL_WALL  144     /* px: past this the world scrolls, not you   */
#define GROUND_TOP   192     /* GROUND_R * 8                               */
#define SPIKE_Y      184     /* spikes stand on the ground                 */
#define SCREEN_W     320     /* H40 mode                                   */
#define NUM_COINS      (PICKUP_GOAL ? PICKUP_GOAL : 3)
#define NUM_SPIKES     2
#define START_LIVES    3
#define HUD_ROWS       2     /* window rows reserved for the HUD          */
