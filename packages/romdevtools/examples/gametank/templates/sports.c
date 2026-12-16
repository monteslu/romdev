/* ── sports.c - GameTank 2-player paddle game (complete example) ─────────────
 *
 * A COMPLETE, working game on the bundled GameTank SDK draw-queue runtime - and
 * a genuine 2-PLAYER one (the GameTank has two gamepad ports, unlike the
 * handhelds). Two paddles, a bouncing ball that speeds up on each hit, first to
 * 7 wins. Title → play → match-point → restart. The framebuffer makes a clean
 * paddle game trivial - paddles + ball are just rects redrawn each frame.
 *
 * FORK THIS. Markers:
 *   HARDWARE IDIOM (load-bearing) - paddles/ball/court = rects redrawn each
 *     frame; the ball's sub-pixel motion is integer x/y with a velocity. No
 *     sprites, no flicker.
 *   GAME LOGIC (clay) - paddle speed, ball speed-up, win score: tune freely.
 *
 * SFX (gt_sound.h, ACP synth): a blip on wall bounces, a "pong" on paddle hits,
 * and a ding on each point scored. Box-drawn HUD (gt_hud.h).
 * SCREEN: 128x128. PLAYERS: 2 (P1 left pad = $2008, P2 right pad = $2009).
 */
#include "gametank.h"
#include "draw_queue.h"
#include "input.h"
#include "gt_palette.h"
#include "gt_draw.h"
#include "gt_hud.h"
#define GT_MELODY { 62,66,69,0,67,71,74,71,64,67,71,0,57,61,64,69 }
#define GT_TEMPO 6
#include "gt_sound.h"

#define C_COURT  GT_DKBLUE    /* court: midnight blue */
#define C_P1     GT_CYAN      /* left paddle */
#define C_P2     GT_GOLD      /* right paddle */
#define C_BALL   GT_PINK

#define PAD_H 26
#define PAD_W 5
#define WIN   7

static unsigned char p1y, p2y;       /* paddle tops */
static unsigned char human, ready, reaction;
static signed int bx, by;           /* ball pos (signed for clamp math) */
static signed char vx, vy;           /* ball velocity */
static unsigned char s1, s2;

static void serve(unsigned char toLeft) {
  bx = 62; by = 60; ready = 24; reaction = 0;
  vx = toLeft ? -2 : 2; vy = (rnd8() & 1) ? 1 : -1;
}
static void reset_game(void) { p1y = 51; p2y = 51; s1 = 0; s2 = 0; serve(1); }

static void court(void) {
  unsigned char i;
  gt_clear(C_COURT);
  gt_rect(0,0,127,17,GT_NIGHT);
  gt_rect(5,16,56,2,C_P1);
  gt_rect(66,16,56,2,C_P2);
  gt_rect(5,122,56,2,C_P1);
  gt_rect(66,122,56,2,C_P2);
  gt_rect(10,38,2,62,GT_NAVY);
  gt_rect(115,38,2,62,GT_NAVY);
  for (i=22; i<119; i+=10) gt_rect(63,i,2,4,GT_NAVY);
}
static void paddle(unsigned char x,unsigned char y,unsigned char color) {
  gt_rect(x+1,y+2,PAD_W,PAD_H,GT_NIGHT);
  gt_rect(x,y,PAD_W,PAD_H,color);
  gt_rect(x+1,y+2,1,PAD_H-4,GT_WHITE);
}

static unsigned char title_or_win(unsigned char win) {  /* win: 0 title, 1 P1, 2 P2 */
  gt_start_reset();
  while (1) {
    court();
    if (!win) {
      gt_rect(26,26,76,28,GT_NIGHT);
      hud_text("RALLY",36,34,3,GT_VIOLET);
      hud_text("RALLY",35,32,3,C_BALL);
      gt_rect(30,96,68,16,C_COURT);
      hud_text("PRESS A",37,99,2,GT_GOLD);
      paddle(20,64,C_P1);
      paddle(103,64,C_P2);
      gt_rect(62, 72, 5, 5, C_BALL);
    } else {
      gt_rect(22, 37, 84, 57, GT_NIGHT);
      hud_text("WINNER",41,46,2,GT_WHITE);
      hud_digit(win,58,64,4,win == 1 ? C_P1 : C_P2);
      gt_rect(30,96,68,16,C_COURT);
      hud_text("PRESS A",37,99,2,GT_GOLD);
    }
    gt_present(); gt_music_tick();
    update_inputs();
    if (gt_start_pressed()) return 1;
  }
}

void main(void) {
  title_or_win(0);

  for (;;) {
    reset_game(); human=0;

    for (;;) {
      update_inputs();

      /* P1 (left pad) + P2 (right pad) - update_inputs fills player1/2_buttons */
      if ((player1_buttons & INPUT_MASK_UP)   && p1y > 2)              p1y -= 3;
      if ((player1_buttons & INPUT_MASK_DOWN) && p1y < 127 - PAD_H)    p1y += 3;
      if ((player2_buttons & INPUT_MASK_UP)   && p2y > 2)              p2y -= 3;
      if ((player2_buttons & INPUT_MASK_DOWN) && p2y < 127 - PAD_H)    p2y += 3;

      /* Controller two takes over from the opponent on first movement. */
      if (player2_buttons & (INPUT_MASK_UP|INPUT_MASK_DOWN)) human=1;
      /* Delay the CPU after a return so angled shots can beat it. */
      if (reaction) reaction--;
      if (!human && !reaction && vx>0 && !ready) {
        if (by>p2y+16 && p2y<99) p2y+=2;
        if (by<p2y+9 && p2y>3) p2y-=2;
      }
      if (p1y<18) p1y=18;
      if (p2y<18) p2y=18;
      if (p1y>96) p1y=96;
      if (p2y>96) p2y=96;
      if (ready) { ready--; goto draw; }
      /* ball move */
      bx += vx; by += vy;
      if (by <= 18)  { by = 18;   vy = -vy; gt_sfx(GT_SFX_SHOOT); }   /* wall blip */
      if (by >= 117) { by = 117; vy = -vy; gt_sfx(GT_SFX_SHOOT); }

      /* paddle collisions (speed up on hit) - the satisfying "pong" */
      if (vx < 0 && bx <= 25 && bx >= 18 && by + 5 >= (signed char)p1y && by <= (signed char)(p1y + PAD_H)) {
        reaction = 6;
        bx = 25; vx = (signed char)(-vx + 1); vy += (signed char)((by - (signed char)(p1y + PAD_H / 2)) >> 3);
        gt_sfx(GT_SFX_HIT);
      }
      if (vx > 0 && bx >= 98 && bx <= 105 && by + 5 >= (signed char)p2y && by <= (signed char)(p2y + PAD_H)) {
        bx = 98; vx = (signed char)(-vx - 1); vy += (signed char)((by - (signed char)(p2y + PAD_H / 2)) >> 3);
        gt_sfx(GT_SFX_HIT);
      }
      if (vx > 4) vx = 4; if (vx < -4) vx = -4;

      if (vy>4) vy=4; if (vy< -4) vy=-4;
      /* Keep central returns from locking into a horizontal rally. */
      if (!vy) vy = by < 64 ? 1 : -1;
      /* score - a clear ding for the point */
      if (bx < 0)   { s2++; gt_sfx(GT_SFX_COIN); if (s2 >= WIN) goto win2; serve(0); }
      if (bx > 126) { s1++; gt_sfx(GT_SFX_COIN); if (s1 >= WIN) goto win1; serve(1); }

      /* ── HARDWARE IDIOM: court + net + paddles + ball, all rects ── */
    draw:
      court();
      paddle(20,p1y,C_P1);
      paddle(103,p2y,C_P2);
      if (ready) {
        gt_rect(50,68,ready+2,2,GT_SKY);
      } else if (bx>7 && bx<120) {
        gt_rect((unsigned char)(bx-vx*2+1),(unsigned char)(by-vy*2+1),2,2,GT_VIOLET);
        gt_rect((unsigned char)(bx-vx+1),(unsigned char)(by-vy+1),3,3,GT_PURPLE);
      }
      gt_rect((unsigned char)bx, (unsigned char)by, 5, 5, C_BALL);
      gt_rect((unsigned char)(bx+1),(unsigned char)(by+1),2,2,GT_WHITE);
      hud_number(s1, 44, 4, 2, C_P1);
      hud_number(s2, 84, 4, 2, C_P2);

      gt_present(); gt_music_tick();
    }
  win1: title_or_win(1); continue;
  win2: title_or_win(2); continue;
  }
}
