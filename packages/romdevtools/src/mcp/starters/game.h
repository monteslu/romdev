/* Moon Harvest. Change the rules here. Keep main.c for hardware setup.
   Controls: Start or A (DOS Space), then left/right. Catch gold fruit.
   Dodge the dark meteors. Press Start again after the last heart. */
#define START_LIVES 3
#define MOVE_SPEED 3
#define DROP_TICKS 64
#define CATCH_POINTS 10
#define ROCK_PERCENT 32
#define HIT_RADIUS 12

/* Horizontal targets in eighths of the court. A negative entry is a
   meteor. This short opening teaches the controls and is replayable.
   After it, the seeded generator varies both target and type. */
int opening[8] = {4,-5,0,-1,6,-1,4,-1};
int basket, target, falling, points, hearts, hazard, age, phase;
int seed_value, turn, previous_key, cue_id, combo_count, limit_time;

void next_drop(void) {
    int lane;
    if (turn < 8) {
        lane = opening[turn];
        hazard = lane < 0;
        if (hazard) lane = -lane - 1;
        target = 8 + lane * ((COURT - 16) / 8);
        turn++;
    } else {
        seed_value = (seed_value * 109 + 89) % 251;
        hazard = seed_value * 100 < ROCK_PERCENT * 251;
        seed_value = (seed_value * 109 + 89) % 251;
        target = 8 + seed_value % (COURT - 15);
    }
    age = 0;
    falling = 36;
    limit_time = DROP_TICKS - points / 25;
    if (limit_time < 36) limit_time = 36;
}

void reset_round(void) {
    points = turn = combo_count = 0;
    hearts = START_LIVES;
    basket = COURT / 2;
    seed_value = 113;
    next_drop();
}

void advance_round(int direction, int start_key) {
    int gap;
    cue_id = 0;
    if (phase != 1) {
        if (start_key && !previous_key) {
            reset_round();
            phase = 1;
            cue_id = 1;
        }
        previous_key = start_key;
        return;
    }
    previous_key = start_key;
    basket += direction * MOVE_SPEED;
    if (basket < 8) basket = 8;
    if (basket > COURT - 8) basket = COURT - 8;
    age++;
    falling = 36 + age * (FLOOR_Y - 36) / limit_time;
    if (age < limit_time) return;
    gap = target - basket;
    if (gap < 0) gap = -gap;
    if (gap <= HIT_RADIUS) {
        if (hazard) {
            hearts--;
            cue_id = 2;
            combo_count = 0;
            if (hearts == 0) phase = 2;
        } else {
            points += CATCH_POINTS + combo_count;
            if (combo_count < 9) combo_count++;
            if (points > 999) points = 999;
            cue_id = 1;
        }
    } else if (!hazard) combo_count = 0;
    next_drop();
}

/* Shared sprite layout. Keep the HUD in its own scanline band. */
void draw_round(void) {
    int i;
    put_tile(12,22,6 + points / 100,0);
    put_tile(20,22,6 + (points / 10) % 10,0);
    put_tile(28,22,6 + points % 10,0);
    for (i=0;i<hearts;i++) put_tile(COURT-20-i*10,22,5,1);
    put_tile(basket-8,FLOOR_Y,1,0);
    put_tile(basket,FLOOR_Y,2,0);
    if (phase == 1) {
        put_tile(target-4,falling,hazard ? 4 : 3,hazard ? 2 : 0);
        put_tile(target-4,FLOOR_Y+10,18,2);
    } else {
        put_tile(COURT/2-4,FLOOR_Y/2,phase ? 17 : 16,phase ? 1 : 0);
    }
}
