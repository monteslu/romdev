// Lantern Key. Light every lantern. Fire flips a cross. Six moves per board.
static const unsigned short palette[] = {
    0x112, 0x214, 0x436, 0x124, 0x324, 0xe73, 0xff8, 0xfff,
    0x212, 0x286, 0x7fb, 0xcff, 0x6ad, 0xf46, 0x853, 0xfca};
#define TITLE "LANTERN KEY"
#define HINT "PAD TO MOVE   B TO FLIP"
#define GOAL 3
typedef struct {
  int cursor, bits, moves, held;
} Round;
#define roundState (*(Round *)0x20200L)
#include "arcade.h"

static int cross(int n) {
  int mask = 1 << n;
  if (n % 3)
    mask |= 1 << (n - 1);
  if (n % 3 != 2)
    mask |= 1 << (n + 1);
  if (n > 2)
    mask |= 1 << (n - 3);
  if (n < 6)
    mask |= 1 << (n + 3);
  return mask;
}
static void scene(void) {
  sky(142, -258);
  for (int i = 0; i < 28; i++) {
    int w = 3 + (rnd() >> 12);
    line(256 - (w >> 1) + (rnd() >> 13), 144 + i * 2, w, i % 3 ? 12 : 4);
  }
  for (int i = 0; i < 56; i++)
    line(30 + (rnd() >> 8), 145 + (rnd() >> 11), 2 + (rnd() >> 12),
         i & 1 ? 1 : 2);
}
static void tile(int i) {
  int a = 160 + 44 * (i % 3 - 1), b = 100 + 43 * (i / 3 - 1),
      on = roundState.bits & (1 << i);
  int c = i == roundState.cursor ? 10 : 4;
  box(a - 13, b - 14, 27, 29, c);
  box(a - 11, b - 12, 23, 25, 8);
  box(a - 9, b - 9, 19, 19, on ? 5 : 1);
  box(a - 6, b - 8, 13, 16, on ? 6 : 2);
  line(a - 5, b - 6, 8, on ? 7 : 4);
  box(a - 3, b - 12, 7, 3, 5);
  box(a - 1, b + 9, 3, 4, 5);
  if (on) {
    line(a - 8, b, 17, 5);
    box(a - 1, b - 7, 3, 14, 7);
  }
}
static void reset(void) {
  roundState.cursor = 4;
  roundState.moves = 6;
  roundState.held = 0;
  roundState.bits =
      511 ^ (game.score == 0   ? cross(4)
             : game.score == 1 ? cross(0) ^ cross(8)
                               : cross(1) ^ cross(3) ^ cross(5) ^ cross(7));
  for (int i = 0; i < 9; i++)
    tile(i);
  box(130, 174, 60, 3, 7);
}
static void play(void) {
  int old = roundState.cursor,
      dir = game.right - game.left + 3 * (game.down - game.up);
  if (dir && !roundState.held) {
    roundState.cursor = (roundState.cursor + 9 + dir) % 9;
    tile(old);
    tile(roundState.cursor);
    note(574);
  }
  roundState.held = dir;
  game.x = roundState.cursor;
  game.y = roundState.bits;
  if (game.press) {
    roundState.bits ^= cross(roundState.cursor);
    roundState.moves--;
    note(418);
    for (int i = 0; i < 9; i++)
      if (cross(roundState.cursor) & (1 << i))
        tile(i);
    box(130 + roundState.moves * 10, 174, 10, 3, 4);
    if (roundState.bits == 511) {
      game.score++;
      meter();
      note(278);
      if (game.score == 3)
        finish(1);
      else
        reset();
    } else if (!roundState.moves)
      finish(0);
  }
}
