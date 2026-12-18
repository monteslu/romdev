// Cloud Courier. Run with left/right, fire to jump. Reach the beacon.
static const unsigned short palette[] = {
    0x124, 0x257, 0x69a, 0x258, 0x347, 0xe94, 0xff9, 0xfff,
    0x223, 0x475, 0x8d6, 0xbfc, 0x5de, 0xf46, 0x853, 0xfca};
#define TITLE "CLOUD COURIER"
#define HINT "LEFT RIGHT   B TO JUMP"
#define GOAL 5
typedef struct {
  int dy, landed;
} Round;
#define roundState (*(Round *)0x20200L)
#include "arcade.h"

static const int top[] = {162, 141, 121, 140, 119, 100};

static void scene(void) {
  sky(132, 105);
  for (int i = 0; i < 6; i++) {
    int a = 7 + 53 * i, b = top[i];
    for (int k = 0; k < 40; k++) {
      int mid = 13 + i * 3;
      int depth = 4 + (rnd() >> 14) + (k < mid ? k : 40 - k) * (i % 3 + 2) / 3;
      for (int j = 0; j < depth; j++)
        pixel(a + k, b + j, j < 3 ? 10 : j < 7 ? 9 : (k < 16 ? 8 : 4));
      if (k == 7 + i * 3 || k == 32 - i)
        box(a + k, b + 6, 1, depth + 3, 9);
    }
    line(a + 2, b, 33, 11);
    for (int j = 0; j < 4; j++)
      box(a + 4 + (rnd() >> 11), b - 1, 2, 2, 10);
  }
  box(296, 72, 2, 28, 7);
  box(298, 72, 12, 8, 13);
}
static void reset(void) {
  game.x = 23;
  game.y = top[0];
  roundState.dy = 0;
  roundState.landed = 1;
}
static void play(void) {
  erase(game.x - 6, game.y - 15, 13, 15);
  if (game.press && roundState.landed) {
    roundState.dy = -10;
    roundState.landed = 0;
    note(410);
  }
  game.x += 3 * (game.right - game.left);
  if (game.x < 7)
    game.x = 7;
  if (game.x > 312)
    game.x = 312;
  int old = game.y;
  game.y += roundState.dy;
  if (roundState.dy < 8)
    roundState.dy++;
  roundState.landed = 0;
  for (int i = 0; i < 6; i++) {
    if (game.x >= 5 + i * 53 && game.x < 49 + i * 53 && old <= top[i] &&
        game.y >= top[i]) {
      game.y = top[i];
      roundState.dy = 0;
      roundState.landed = 1;
      if (game.score < i) {
        game.score = i;
        meter();
        note(490 - 35 * i);
      }
    }
  }
  if (game.y >= 198) {
    game.lives--;
    meter();
    note(732);
    if (!game.lives) {
      finish(0);
      return;
    }
    reset();
  }
  box(game.x - 4, game.y - 13, 9, 8, 7);
  box(game.x - 2, game.y - 11, 7, 4, 1);
  box(game.x - 5, game.y - 6, 10, 4, 13);
  box(game.x - 6, game.y - 15, 11, 3, 6);
  pixel(game.x + 2, game.y - 10, 11);
  box(game.x - 6, game.y - 7, 4, 2, 5);
  box(game.x - 4, game.y - 2, 3, 2, 8);
  box(game.x + 2, game.y - 2, 3, 2, 8);
  if (roundState.landed && game.x > 289)
    finish(1);
}
