// Copper Pass. Steer through ten gates. Hold fire to boost. Beat the clock.
static const unsigned short palette[] = {
    0x124, 0x369, 0x8ce, 0x295, 0x257, 0xe83, 0xff8, 0xfff,
    0x223, 0x465, 0x5db, 0xaff, 0x39b, 0xf35, 0x853, 0xfca};
#define TITLE "COPPER PASS"
#define HINT "LEFT RIGHT   HOLD B TO BOOST"
#define GOAL 10
typedef struct {
  int gate, dist, index;
} Round;
#define roundState (*(Round *)0x20200L)
#include "arcade.h"

static const int path[] = {0, -1, 1, 0, 1, -1, 0, -1, 1, 0};
static void scene(void) {
  sky(65, 222);
  for (int x = 0; x < 320; x++) {
    int h = 22 - (x > 68 ? x - 68 : 68 - x) / 3 + (rnd() >> 14);
    if (h > 0) {
      box(x, 66 - h, 1, h, x < 68 ? 1 : 4);
      if (h > 16)
        box(x, 66 - h, 1, h - 16, 7);
    }
  }
  for (int j = 66; j < 200; j++) {
    int w = 12 + (j - 66);
    line(158 - w, j, 2 * w + 5, 7);
    line(160 - w, j, 2 * w + 1, 8);
    if (j > 84) {
      int a = (rnd() >> 9);
      if (a < 145 - w)
        line(160 + (j & 1 ? 1 : -1) * (w + 5 + a), j, 3, 9);
    }
  }
}
static void posts(int clear) {
  int a = 160 + roundState.gate * (roundState.dist / 2),
      b = 68 + roundState.dist, w = 6 + roundState.dist / 5;
  for (int i = -1; i <= 1; i += 2) {
    int p = a + i * w;
    if (clear)
      erase(p - 2, b - 9, 5, 11);
    else {
      box(p - 2, b - 9, 5, 11, 6);
      box(p - 2, b - 6, 5, 4, 13);
    }
  }
}
static void reset(void) {
  game.x = 160;
  game.y = 168;
  roundState.index = roundState.dist = roundState.gate = 0;
}
static void play(void) {
  erase(game.x - 9, game.y - 8, 19, 17);
  posts(1);
  game.x += 3 * (game.right - game.left);
  if (game.x < 75)
    game.x = 75;
  if (game.x > 245)
    game.x = 245;
  roundState.dist += game.fire ? 3 : 1;
  if (roundState.dist >= 100) {
    int delta = game.x - 160 - roundState.gate * 50;
    if (delta >= -22 && delta <= 22) {
      game.score++;
      note(380 - game.score * 10);
    } else {
      game.lives--;
      note(705);
    }
    meter();
    if (!game.lives || game.score == 10) {
      finish(game.score == 10);
      return;
    }
    roundState.index = (roundState.index + 1) % 10;
    roundState.gate = path[roundState.index];
    roundState.dist = 0;
  }
  if (game.tick >= 550) {
    finish(0);
    return;
  }
  posts(0);
  box(game.x - 9, game.y - 4, 19, 12, 0);
  box(game.x - 7, game.y - 6, 15, 13, 13);
  box(game.x - 5, game.y - 8, 11, 6, 11);
  line(game.x - 7, game.y + 2, 15, 6);
  box(game.x - 9, game.y + 2, 3, 6, 8);
  box(game.x + 6, game.y + 2, 3, 6, 8);
  line(game.x - 6, game.y + 3, 4, 7);
  line(game.x + 3, game.y + 3, 4, 7);
  if (game.fire)
    box(game.x - 3, game.y + 5, 7, 3, 5);
  if (!(game.tick % 5))
    box(104 + game.tick / 5, 5, 1, 3, 6);
}
