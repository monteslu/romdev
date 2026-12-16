/* The title screen renders this - examples({op:'fork'}) stamps your game's
 * name here automatically. Keep it ≤16 chars of A-Z 0-9 space dash. */
#define GAME_TITLE "SPECTRA BOUND"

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
static const uint8_t goal_x[5] = { 40, 60, 84, 104, 136 };
static const uint8_t goal_y[5] = { 75, 59, 57, 70, 72 };

/* ── GAME LOGIC (clay) - physics + tuning (Q4.4 fixed point) ── */
#define GRAVITY_Q44    2    /* +1/8 px per frame per frame                 */
#define JUMP_VEL_Q44 (-52)  /* launch vy → ~42 px apex (~5 tile rows)      */
#define MAX_VY_Q44    80    /* terminal velocity, 5 px/frame - MUST stay   *
                             * under 6: the landing probe's 6-px window    *
                             * can't catch a faster fall (tunnelling)      */
#define MOVE_SPEED     2    /* px/frame walk + scroll speed                */
#define SCROLL_WALL   72    /* px: past this the world scrolls, not you    */
#define GROUND_TOP   104    /* GROUND row * 8                              */
#define SPIKE_Y       96    /* spikes stand on the ground                  */
#define NUM_COINS      (PICKUP_GOAL ? PICKUP_GOAL : 3)
#define NUM_SPIKES     2
#define START_LIVES    3
