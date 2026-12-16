/* Edit here first. Build after each change. Keep the internal coin IDs.
 * Set PICKUP_GOAL to 0 for the scrolling endless game, 1..5 for a
 * single-screen race. Jump right twice, then jump back to the gold marker.
 * A or Start plays solo. B alternates controllers on death. */
#define GAME_TITLE "LEDGE LEAPER"
#define PICKUP_NAME "COINS"  /* up to six uppercase letters */
#define PICKUP_GOAL 5
#define RETURN_HOME 1
#if PICKUP_GOAL < 0 || PICKUP_GOAL > 5
#error PICKUP_GOAL must be between 0 and 5
#endif
typedef char pickup_name_must_fit[(sizeof(PICKUP_NAME) >= 2 && sizeof(PICKUP_NAME) <= 7) ? 1 : -1];

/* Positions follow two full-height jump arcs. */
static const uint8_t route_x[5] = {52, 90, 118, 156, 202};
static const uint8_t route_y[5] = {172, 152, 152, 120, 104};
#define START_LIVES 3

/* ── GAME LOGIC (clay) - physics + tuning ── */
#define GRAVITY_Q44    1    /* +1/16 px per frame per frame                */
#define JUMP_VEL_Q44 (-40)  /* launch vy (Q4.4) → ~50 px / ~6 tile apex    */
#define MAX_VY_Q44    80    /* terminal velocity, 5 px/frame - MUST stay   *
                             * under 6: the landing probe's 6-px window    *
                             * can't catch a faster fall (tunnelling)      */
#define MOVE_SPEED     2    /* px/frame walk + scroll speed                */
