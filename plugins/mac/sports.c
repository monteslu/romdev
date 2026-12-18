// Breakwater. Move up/down to return the ball. Fire on contact for a smash.
static const unsigned short palette[] = {
    0x013, 0x035, 0x067, 0x024, 0x148, 0xf82, 0xff7, 0xfff,
    0x123, 0x075, 0x3ed, 0xaff, 0x9ef, 0xf46, 0x853, 0xfca};
#define TITLE "BREAKWATER"
#define HINT "UP DOWN   B TO SMASH"
#define GOAL 5
typedef struct {
  int bx, by, dx, dy, other;
} Round;
#define roundState (*(Round *)0x20200L)
#include "arcade.h"

static void scene(void) {
  sky(95, 235);
  for (int x = 0; x < 320;) {
    int w = 6 + (rnd() >> 12), h = 7 + (rnd() >> 11);
    box(x, 96 - h, w, h, 8);
    for (int j = 99 - h; j < 93; j += 4)
      for (int i = 2; i < w - 2; i += 3)
        if (rnd() & 0x8000)
          line(x + i, j, 2, rnd() & 0x100 ? 5 : 2);
    x += w + 1 + (rnd() >> 14);
  }
  for (int i = 0; i < 72; i++)
    line(22 + (rnd() >> 8), 100 + (rnd() >> 10), 3 + (rnd() >> 12),
         i % 3 ? 1 : 2);
  line(10, 18, 300, 10);
  line(10, 188, 300, 10);
  for (int i = 19; i < 188; i++)
    pixel(160, i, 4);
}
static void serve(void) {
  roundState.bx = 160;
  roundState.by = 103;
  roundState.dx = -3;
  roundState.dy = (game.score + game.lives) & 1 ? 2 : -2;
  note(502);
}
static void reset(void) {
  game.x = 18;
  game.y = roundState.other = 103;
  serve();
}
static void play(void) {
  erase(game.x - 2, game.y - 13, 5, 27);
  erase(298, roundState.other - 12, 5, 25);
  erase(roundState.bx - 3, roundState.by - 3, 7, 7);
  game.y += 4 * (game.down - game.up);
  if (game.y < 33)
    game.y = 33;
  if (game.y > 173)
    game.y = 173;
  if (roundState.dx > 0 && roundState.other < roundState.by &&
      roundState.other < 174)
    roundState.other++;
  if (roundState.dx > 0 && roundState.other > roundState.by &&
      roundState.other > 32)
    roundState.other--;
  roundState.bx += roundState.dx;
  roundState.by += roundState.dy;
  if (roundState.by <= 23 || roundState.by >= 183) {
    roundState.dy = -roundState.dy;
    note(606);
  }
  if (roundState.bx <= 24 && roundState.dx < 0) {
    if (roundState.by >= game.y - 16 && roundState.by <= game.y + 16) {
      roundState.dx = game.fire ? 7 : 4;
      roundState.dy = roundState.by < game.y ? -3 : 3;
      note(335);
    } else {
      game.lives--;
      serve();
      meter();
    }
  }
  if (roundState.bx >= 294 && roundState.dx > 0) {
    if (roundState.by >= roundState.other - 14 &&
        roundState.by <= roundState.other + 14) {
      roundState.dx = -4;
      roundState.dy = roundState.by < roundState.other ? -2 : 2;
      note(453);
    } else {
      game.score++;
      serve();
      meter();
    }
  }
  if (!game.lives || game.score == 5) {
    finish(game.score == 5);
    return;
  }
  box(game.x - 2, game.y - 13, 5, 27, 10);
  box(298, roundState.other - 12, 5, 25, 13);
  line(game.x - 1, game.y - 12, 3, 7);
  disc(roundState.bx, roundState.by, 3, 6);
  pixel(roundState.bx - 1, roundState.by - 1, 7);
}
