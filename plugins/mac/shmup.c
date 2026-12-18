// Umbra Patrol. Move horizontally and hold fire. Stop ten raiders.
static const unsigned short palette[] = {
    0x102, 0x214, 0x326, 0x112, 0x439, 0xf93, 0xfd6, 0xfff,
    0x106, 0x25d, 0x5ef, 0xbfd, 0x94e, 0xf47, 0x832, 0xfad};
#define TITLE "UMBRA PATROL"
#define HINT "LEFT RIGHT   HOLD B TO FIRE"
#define GOAL 10
typedef struct {
  int ex, ey, bx, by;
} Round;
#define roundState (*(Round *)0x20200L)
#include "arcade.h"

static void scene(void) {
  sky(168, 0);
  for (int i = 0; i < 21; i++) {
    int x = 10 + (rnd() >> 8), y = 24 + (rnd() >> 9);
    line(x - 2, y, 5, 12);
    box(x, y - 2, 1, 5, 12);
    pixel(x, y, 7);
  }
  disc(250, 75, 31, 4);
  disc(244, 70, 27, 1);
  for (int i = -52; i <= 52; i++)
    line(250 + i, 73 - i / 4, 2, i < -30 ? 9 : 12);
  for (int i = 0; i < 80; i++)
    pixel(32 + (rnd() >> 8), 45 + (rnd() >> 10), i & 1 ? 10 : 15);
}
static void reset(void) {
  game.x = roundState.ex = 160;
  game.y = 178;
  roundState.ey = 22;
  roundState.by = 0;
}
static void play(void) {
  erase(game.x - 10, game.y - 7, 21, 15);
  erase(roundState.ex - 9, roundState.ey - 6, 19, 13);
  if (roundState.by)
    erase(roundState.bx - 1, roundState.by, 3, 6);
  game.x += 4 * (game.right - game.left);
  if (game.x < 12)
    game.x = 12;
  if (game.x > 305)
    game.x = 305;
  if (!roundState.by && game.fire) {
    roundState.bx = game.x;
    roundState.by = 169;
    note(355);
  }
  if (roundState.by)
    roundState.by -= 7;
  if (roundState.by < 10)
    roundState.by = 0;
  roundState.ey += 2;
  int hit = roundState.by && roundState.by <= roundState.ey + 6 &&
            roundState.by >= roundState.ey - 10 &&
            roundState.bx >= roundState.ex - 10 &&
            roundState.bx <= roundState.ex + 10;
  if (hit || roundState.ey >= 174) {
    if (hit) {
      game.score++;
      note(475 - game.score * 21);
    } else {
      game.lives--;
      note(778);
    }
    meter();
    roundState.by = 0;
    roundState.ey = 22;
    roundState.ex = 32 + (rnd() >> 8);
    if (game.score == 10 || !game.lives) {
      finish(game.score == 10);
      return;
    }
  }
  if (roundState.by)
    box(roundState.bx - 1, roundState.by, 3, 6, 6);
  for (int i = 0; i < 10; i++)
    line(game.x - i, game.y - 6 + i, 1 + 2 * i, i < 5 ? 7 : 10);
  box(game.x - 2, game.y + 2, 5, 4 + (game.tick & 1), 5);
  box(roundState.ex - 9, roundState.ey - 1, 19, 4, 13);
  box(roundState.ex - 5, roundState.ey - 5, 11, 4, 12);
  line(roundState.ex - 3, roundState.ey - 4, 7, 7);
  line(roundState.ex - 6, roundState.ey + 4, 13, 5);
}
