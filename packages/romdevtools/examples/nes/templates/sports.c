/* ── sports.c - NES versus sports game (complete example game) ───────────────
 *
 * A COMPLETE, working game - COURT CLASH, a head-to-head court game (paddle-and-ball
 * lineage): title screen, 1P vs CPU and 2P simultaneous versus, first-to-5
 * match flow with a result screen, queued-text HUD, music + SFX, and a
 * battery-backed record (longest win streak vs the CPU).
 *
 * THIS FILE IS MEANT TO BE FORKED AND MODIFIED into your own game - even a
 * very different one. The markers tell you what's what:
 *   HARDWARE IDIOM (load-bearing) - dodges a documented NES footgun; reshape
 *     your gameplay around it (see TROUBLESHOOTING before changing).
 *   GAME LOGIC (clay) - court art, ball physics, CPU skill, scoring rules:
 *     reshape freely.
 *
 * What depends on what:
 *   nes_runtime.{h,c} - rendering/input/sound/text/hi-score library.
 *   chr-ram-runtime.crt0.s - boot + NMI + iNES header (BATTERY bit feeds
 *     hiscore_load/save). Load-bearing; edit with TROUBLESHOOTING open.
 *
 * Frame budget (NTSC, 60fps): 2 paddles + 1 ball + 2 paddle collision tests
 * + a handful of queued HUD writes - a fraction of one frame even on the
 * 1.79MHz 6502. Plenty of headroom for fancier ball physics.
 */

#include "nes_runtime.h"

/* The title screen renders this - examples({op:'fork'}) stamps your game's
 * name here automatically. Keep it ≤16 chars of A-Z 0-9 space dash. */
#define GAME_TITLE "COURT CLASH"

/* ── GAME LOGIC (clay - reshape freely) ──────────────────────────────────────
 * Tile art. Each 8x8 tile = 16 bytes: 8 plane-0 rows then 8 plane-1 rows
 * (2bpp - plane0-only pixels use colour 1, both planes = colour 3). */

/* Two phrases of eighth notes. NTSC timer periods, 0 = rest.
 * Pulse 2 plays a short plucked lead over a triangle bass. Pulse 1
 * and noise are reserved for effects. The runtime sets length-halt,
 * so count frames here and silence each channel explicitly. */
static const uint8_t lead[32] = {
  106,134,0,159,134,0,106,0,94,0,119,142,119,142,0,0,
  106,134,159,0,134,0,106,89,94,0,119,142,179,0,159,0
};
static const uint16_t bass[8] = { 426, 285, 478, 319, 426, 285, 478, 319 };
static uint8_t beat, phase, tone_left, noise_left;
static void cue(uint16_t period, uint8_t volume, uint8_t frames) {
  sound_play_tone(0, period, volume, frames);
  tone_left = frames;
}
static void impact(uint8_t period, uint8_t volume, uint8_t frames) {
  sound_play_noise(period, volume, frames);
  noise_left = frames;
}
static void audio_tick(void) {
  if (tone_left && !--tone_left) *(volatile uint8_t*)0x4000 = 0xB0;
  if (noise_left && !--noise_left) *(volatile uint8_t*)0x400C = 0x30;
  if (!phase) {
    if (lead[beat]) sound_play_tone(1, lead[beat], 5, 4);
    if (!(beat & 3)) sound_play_tone(2, bass[beat >> 2], 0, 12);
    if ((beat & 1) && !noise_left) impact((beat & 2) ? 4 : 1, 2, 2);
    beat = (beat + 1) & 31;
  }
  if (phase == 3) *(volatile uint8_t*)0x4004 = 0x72;
  if (phase == 7) *(volatile uint8_t*)0x4004 = 0x70;
  if (++phase == 12) phase = 0;
}

static const uint8_t tile_blank[16]  = { 0 };
/* Paddle = solid 4px-wide column; players stack 3 of these (24px tall). */
static const uint8_t tile_paddle[] = {
  0x7E,0xFE,0xF8,0xDC,0xDC,0xF8,0x78,0x00,0x7C,0x81,0x87,0xA3,0xA3,0x87,0x87,0x7E,
};
static const uint8_t tile_ball[] = {
  0x3C,0x7E,0xFE,0xFE,0xFC,0xF8,0x40,0x00,0x00,0x0C,0x0F,0x1F,0x7F,0x7F,0x7E,0x3C,
};
/* Court BG tiles (BACKGROUND pattern table $1000 - separate from the sprite
 * table at $0000; the runtime's PPUCTRL setup makes that split):
 *   BG_WALL  - solid rail (colour 1): the top/bottom court boundaries.
 *   BG_NET   - dashed vertical bar (colour 1): the centre net.
 *   BG_FLOOR - faint hatch (colour 2): the court surface, so the arena
 *              reads as a court instead of sprites on flat black. */
static const uint8_t tile_wall[] = {
  0x00,0xFF,0xFF,0xFF,0x00,0x00,0x00,0x00,0xFF,0xFF,0x00,0xFF,0xFF,0xFF,0xFF,0xFF,
};
static const uint8_t tile_net[] = {
  0x03,0x03,0x03,0x03,0x00,0x00,0x00,0x00,0x03,0x03,0x03,0x03,0x00,0x00,0x00,0x00,
};
static const uint8_t tile_floor[] = {
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0xFF,0x80,0x80,0x80,0x80,0x80,0x80,0x80,
};
#define BG_WALL  1   /* BG slot 1 → CHR $1010 */
#define BG_NET   2   /* BG slot 2 → CHR $1020 */
#define BG_FLOOR 3   /* BG slot 3 → CHR $1030 */

/* Sprite pattern-table slots ($0000). The font lives at BG $40+ - uploaded
 * by font_upload(), used by all the text_draw* calls. */
#define T_PADDLE 1
#define T_BALL   2

static const uint8_t palette[32] = {
  0x0F, 0x30, 0x01, 0x21, 0x0F, 0x30, 0x03, 0x25,
  0x0F, 0x30, 0x01, 0x21, 0x0F, 0x30, 0x03, 0x25,
  0x0F, 0x2C, 0x11, 0x30, 0x0F, 0x25, 0x15, 0x30,
  0x0F, 0x30, 0x17, 0x28, 0x0F, 0x28, 0x17, 0x30,
};

/* ── GAME LOGIC (clay - reshape freely) ──────────────────────────────────────
 * Court geometry + match rules. The court is framed by BG rails on
 * nametable rows 2 and 27; COURT_TOP/BOT keep the ball between them. */
#define PADDLE_H   24            /* 3 stacked 8px sprites */
#define PADDLE_X1  16            /* P1 - left side */
#define PADDLE_X2  232           /* P2/CPU - right side */
#define COURT_TOP  24            /* first pixel row below the top rail */
#define COURT_BOT  216           /* first pixel row of the bottom rail */
#define BALL_W     8
#define BALL_H     8
#define WIN_SCORE  5             /* first to 5 takes the match */
#define P1_PAL     0
#define P2_PAL     1
#define BALL_PAL   2

static int16_t p1y, p2y;         /* paddle top Y (int16: collision math) */
static int16_t bx, by;           /* ball position */
static int8_t  bdx, bdy;         /* ball velocity (px/frame) */
static uint8_t score_p1, score_p2;
static uint8_t serve_timer;      /* freeze frames between points */
static uint8_t two_player;       /* title pick: 0 = vs CPU, 1 = 2P versus */
static uint8_t streak;           /* current 1P-vs-CPU win streak (RAM) */
static uint16_t best_streak;     /* battery-backed record - see end_match */
static uint8_t new_record;       /* result screen shows NEW RECORD */

/* Game states - the shell every example shares: title → play → game over. */
#define ST_TITLE 0
#define ST_PLAY  1
#define ST_OVER  2
static uint8_t state;

/* ── GAME LOGIC (clay) - xorshift16 PRNG (~tens of cycles per call).
 * A versus game NEEDS this: the NES is fully deterministic, so without a
 * noise source two fixed strategies lock into an infinite rally loop (the
 * exact same 600-frame cycle, forever). random8() is ticked once per play
 * frame so identical game states a few seconds apart still diverge. */
static uint16_t rng = 0xC0A7;
static uint8_t random8(void) {
  uint16_t r = rng;
  r ^= r << 7;
  r ^= r >> 9;
  r ^= r << 8;
  rng = r;
  return (uint8_t)r;
}

/* ── GAME LOGIC (clay) - serve: ball to centre, toward the chosen side ── */
static uint8_t smash, smash2;
static void serve_ball(uint8_t to_left) {
  bx = 124;
  by = 116;
  bdx = to_left ? -2 : 2;
  bdy = ((score_p1 + score_p2) & 1) ? -1 : 1;  /* alternate the angle */
  serve_timer = 30;                            /* half-second breather */
}

/* ── GAME LOGIC (clay) - HUD (queued writes; the NMI commits ≤16/vblank) ──
 * OVERSCAN RULE: most NTSC displays/cores crop the top 8 scanlines, so
 * nametable row 0 is invisible - HUD text lives on row 1, never row 0. */
static void draw_hud(void) {
  text_draw_u16(0, 4, 1, score_p1);
  text_draw_u16(0, 23, 1, score_p2);
}

static void draw_hud_labels(void) {
  text_draw(0, 1, 1, "P1");
  text_draw(0, 29, 1, two_player ? "P2" : "CPU");
}

/* ── GAME LOGIC (clay) - the title screen ──────────────────────────────────
 * Painted with the PPU OFF (text_draw_unsafe = raw VRAM writes; the queued
 * variant would deadlock with rendering disabled - see TROUBLESHOOTING). */

/* The title reserves BG slots 16-31 for a 4x4 emblem, 32-33 for trim. */
static const uint8_t emblem[] = {
  0x00,0x00,0x00,0x00,0x0F,0x0F,0x0F,0x0F,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
  0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
  0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0x00,0x00,0x00,0x00,0xFF,0xFF,0xFF,0xFF,
  0x00,0x00,0x00,0x00,0xF0,0xF0,0xF0,0xF0,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
  0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
  0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0x00,0x00,0x00,0x00,0x0F,0x0F,0x0F,0x0F,
  0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,
  0xF0,0xF0,0xF0,0xF0,0xF0,0xF0,0xF0,0xF0,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,
  0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0x0F,0x0F,0x0F,0x0F,0x0F,0x0F,0x0F,0x0F,
  0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,
  0xFF,0xFF,0xFF,0xFF,0xF0,0xF0,0xF0,0xF0,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,
  0x0F,0x0F,0x0F,0x0F,0x00,0x00,0x00,0x00,0x0F,0x0F,0x0F,0x0F,0x00,0x00,0x00,0x00,
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,0xFF,
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0xF0,0xF0,0xF0,0xF0,0x00,0x00,0x00,0x00,
  0,0,255,0,0,0,0,0, 0,255,0,255,255,0,0,0,
  0,0,0,0,0,0,0,0, 17,34,68,136,17,34,68,136
};
static const uint8_t menu_colors[32] = {
  0x0F,0x30,0x01,0x27, 0x0F,0x27,0x01,0x30,
  0x0F,0x30,0x01,0x27, 0x0F,0x30,0x01,0x27,
  0x0F,0x30,0x01,0x27, 0x0F,0x30,0x01,0x27,
  0x0F,0x30,0x01,0x27, 0x0F,0x30,0x01,0x27
};
static void paint_title(void) {
  uint8_t x, y, t;
  uint16_t addr = 0x2000;
  uint16_t record = best_streak;
  ppu_off();
  palette_load(menu_colors);
  chr_ram_upload(0x1100, emblem, sizeof(emblem));
  for (y = 0; y < 30; ++y) {
    for (x = 0; x < 32; ++x) {
      t = 0;
      if (x < 3 || x > 28 || y < 3 || y > 26) t = 33;
      else if (y == 11 || y == 19) t = 32;
      else if (x >= 14 && x < 18 && y >= 4 && y < 8)
        t = 16 + (y - 4) * 4 + x - 14;
      vram_unsafe_set(addr++, t);
    }
  }
  for (x = 0; x < 64; ++x)
    vram_unsafe_set(addr++, (x / 8 == 2 || x / 8 == 5) ? 0x55 : 0);
  text_draw_unsafe(0x2000 + 9 * 32 + ((33 - sizeof(GAME_TITLE)) / 2), GAME_TITLE);
  text_draw_unsafe(0x2000 + 14 * 32 + 9, "A  1P VS CPU");
  text_draw_unsafe(0x2000 + 16 * 32 + 9, "B  2P VERSUS");
  text_draw_unsafe(0x2000 + 21 * 32 + 10, "BEST");
  for (x = 0; x < 5; ++x) {
    vram_unsafe_set(0x2000 + 21 * 32 + 20 - x, 0x40 + record % 10);
    record /= 10;
  }
  text_draw_unsafe(0x2000 + 24 * 32 + 8, "HOLD A TO SMASH");
  ppu_scroll(0, 0);
  oam_clear();
  ppu_on_all();
}

/* ── GAME LOGIC (clay) - paint the court, PPU off (match start only).
 * Once rendering is back on, ALL background changes must go through the
 * QUEUED path (tile_set / text_draw / text_draw_u16) - a raw $2007 write
 * mid-frame corrupts the PPU address latch and shears the screen. */
static void paint_court(void) {
  uint8_t r, c;
  ppu_off();
  palette_load(palette);
  /* Four columns of attributes per team, cyan left and magenta right. */
  for (c = 0; c < 64; c++)
    vram_unsafe_set(0x23C0 + c, (c & 4) ? 0x55 : 0);
  for (c = 0; c < 32; c++) {
    vram_unsafe_set((uint16_t)(0x2000 + 0 * 32 + c), 0);        /* row 0: overscan-cropped */
    vram_unsafe_set((uint16_t)(0x2000 + 1 * 32 + c), 0);        /* row 1: HUD (queued draws fill it) */
    vram_unsafe_set((uint16_t)(0x2000 + 2 * 32 + c), BG_WALL);  /* top rail */
    vram_unsafe_set((uint16_t)(0x2000 + 27 * 32 + c), BG_WALL); /* bottom rail */
  }
  for (r = 3; r < 27; r++)
    for (c = 0; c < 32; c++)
      vram_unsafe_set((uint16_t)(0x2000 + r * 32 + c), (c == 15) ? BG_NET : BG_FLOOR);
  for (r = 28; r < 30; r++)
    for (c = 0; c < 32; c++)
      vram_unsafe_set((uint16_t)(0x2000 + r * 32 + c), BG_FLOOR);
  ppu_scroll(0, 0);
  oam_clear();
  ppu_on_all();
  /* Labels + scores go through the queued path now rendering is on. */
  draw_hud_labels();
  draw_hud();
}

/* ── GAME LOGIC (clay) - start a match ── */
static void start_match(uint8_t players) {
  two_player = players;
  p1y = 100; p2y = 100;
  score_p1 = 0; score_p2 = 0;
  new_record = 0;
  serve_ball(0);
  paint_court();
  state = ST_PLAY;
}

/* ── GAME LOGIC (clay) - match over: result + record bookkeeping.
 * Persistence choice: for a VERSUS sports game a raw hi-score is
 * meaningless (every match ends 5-x), so we persist the longest 1P win
 * streak against the CPU - the stat a returning player actually chases.
 * 2P matches never touch it (humans beating each other isn't a record). */
static void end_match(void) {
  if (score_p1 >= WIN_SCORE) {
    text_draw(0, 12, 14, "P1 WINS");
    if (!two_player) {
      ++streak;
      if (streak > best_streak) {
        best_streak = streak;
        new_record = 1;
        /* ── HARDWARE IDIOM (load-bearing) - persists via battery PRG-RAM
         * at $6000; works because the crt0's iNES header sets the BATTERY
         * bit. See nes_runtime.c for the magic+checksum layout. ── */
        hiscore_save(best_streak);
      }
    }
  } else if (two_player) {
    text_draw(0, 12, 14, "P2 WINS");
  } else {
    text_draw(0, 12, 14, "CPU WINS");
    streak = 0;                  /* the streak dies with the loss */
  }
  if (new_record) text_draw(0, 11, 16, "NEW RECORD");
  text_draw(0, 10, 18, "PRESS START");
  /* End-of-match whistle: two quick descending tones. */
  cue(0x0D6, 10, 8);
  cue(0x1AA, 10, 12);
  state = ST_OVER;
}

/* ── GAME LOGIC (clay) - one point scored ── */
static void score_point(uint8_t for_p1) {
  if (for_p1) ++score_p1; else ++score_p2;
  impact(5, 8, 8);
  draw_hud();                    /* queued - safe while rendering */
  if (score_p1 >= WIN_SCORE || score_p2 >= WIN_SCORE) end_match();
  else serve_ball(for_p1);       /* winner of the point receives */
}

/* ── GAME LOGIC (clay) - paddle hit: deflect by where the ball struck.
 * Centre = flat-ish, edges = steep. Max |bdy| is 2 - the CPU moves at 1,
 * so an edge hit is exactly how a human beats it. A ±1 random "spin" on
 * every return keeps rallies from repeating (see the PRNG note above). */
static void deflect(int16_t paddle_y, uint8_t power) {
  int16_t rel = (by + BALL_H / 2) - (paddle_y + PADDLE_H / 2);
  bdy = (int8_t)(rel >> 3);
  bdy += (int8_t)((random8() & 2) - 1);     /* spin: -1 or +1 */
  if (bdy > 2) bdy = 2;
  if (bdy < -2) bdy = -2;
  if (bdy == 0) bdy = (rel < 0) ? -1 : 1;   /* never return a flat ball */
  /* A smash trades angle for speed. Hit with an edge to keep spin. */
  bdx = (bdx < 0) ? -2 : 2;
  if (power && (rel > 5 || rel < -5)) {
    bdx *= 2;
    bdy = (rel < 0) ? -3 : 3;
    impact(3, 6, 4);
  }
  cue(power ? 0x0AA : 0x150, 7, 4);
}

void main(void) {
  uint8_t pad, prev_pad = 0;

  /* ── HARDWARE IDIOM (load-bearing - see TROUBLESHOOTING) ──
   * Init order: PPU off → CHR upload → palette → nametable (raw writes) →
   * OAM clear → rendering on. CHR/palette/nametable writes REQUIRE the PPU
   * off (raw $2007 traffic during rendering corrupts the address latch
   * mid-frame). The runtime's ppu_off/ppu_on_all pair owns the PPUCTRL/
   * PPUMASK bits - don't poke those registers directly alongside it. */
  ppu_off();
  chr_ram_upload(T_PADDLE * 16, tile_paddle, 16);
  chr_ram_upload(T_BALL * 16, tile_ball, 16);
  chr_ram_upload(0x1010, tile_wall, 16);
  chr_ram_upload(0x1020, tile_net, 16);
  chr_ram_upload(0x1030, tile_floor, 16);
  font_upload();                 /* '0'-'9'=$40, 'A'-'Z'=$4A, '-'=$64 (BG table) */
  sound_init();

  best_streak = hiscore_load();  /* battery SRAM - 0 on first boot */
  streak = 0;
  state = ST_TITLE;
  paint_title();

  for (;;) {
    if (state == ST_TITLE) {
      /* ── GAME LOGIC (clay) - title: A/START = 1P vs CPU, B = 2P versus ── */
      oam_clear();
      ppu_wait_nmi();
      audio_tick();
      pad = pad_poll(0);
      if ((pad & PAD_A) && !(prev_pad & PAD_A)) start_match(0);
      else if ((pad & PAD_B) && !(prev_pad & PAD_B)) start_match(1);
      else if ((pad & PAD_START) && !(prev_pad & PAD_START)) start_match(0);
      prev_pad = pad;
      continue;
    }

    if (state == ST_OVER) {
      /* Freeze the final scene; START or A returns to the title. Sprites
       * still need restaging every frame - oam_clear + the same draws -
       * because the NMI DMAs shadow OAM whether you updated it or not. */
      {
        uint8_t i;
        oam_clear();
        for (i = 0; i < PADDLE_H / 8; i++) oam_spr(PADDLE_X1, (uint8_t)(p1y + i * 8), T_PADDLE, P1_PAL);
        for (i = 0; i < PADDLE_H / 8; i++) oam_spr(PADDLE_X2, (uint8_t)(p2y + i * 8), T_PADDLE, P2_PAL);
      }
      ppu_wait_nmi();
      audio_tick();
      pad = pad_poll(0);
      if ((pad & (PAD_START | PAD_A)) && !(prev_pad & (PAD_START | PAD_A))) {
        state = ST_TITLE;
        paint_title();
      }
      prev_pad = pad;
      continue;
    }

    /* ── ST_PLAY ─────────────────────────────────────────────────────── */

    /* ── HARDWARE IDIOM (load-bearing - reshape gameplay around this; see TROUBLESHOOTING) ──
     * Stage ALL sprites BEFORE ppu_wait_nmi(). The NMI DMAs shadow OAM →
     * real OAM at the START of vblank, copying whatever shadow OAM holds AT
     * THAT MOMENT. Stage-then-wait; flipping it shows stale/empty sprites.
     * OAM slot = oam_spr call order: P1 paddle fills slots 0-2, P2 paddle
     * 3-5, ball 6 - every frame, deterministically. */
    {
      uint8_t i;
      oam_clear();
      for (i = 0; i < PADDLE_H / 8; i++)
        oam_spr(PADDLE_X1, (uint8_t)(p1y + i * 8), T_PADDLE, P1_PAL);
      for (i = 0; i < PADDLE_H / 8; i++)
        oam_spr(PADDLE_X2, (uint8_t)(p2y + i * 8), T_PADDLE, P2_PAL);
      if (bdx == 4 || bdx == -4)
        oam_spr((uint8_t)(bx - 2 * bdx), (uint8_t)(by - 2 * bdy), T_BALL, 3);
      oam_spr((uint8_t)bx, (uint8_t)by, T_BALL, BALL_PAL);
    }

    ppu_wait_nmi();
    audio_tick();

    /* ── GAME LOGIC (clay) from here down ── */
    random8();                   /* tick the noise source every play frame */

    /* P1 - port 0, up/down, 2px/frame. (prev_pad tracks through play so
     * the result screen's edge-detect doesn't eat a held button.) */
    pad = pad_poll(0);
    prev_pad = pad;
    smash = pad & PAD_A;
    smash2 = 0;
    if ((pad & PAD_UP)   && p1y > COURT_TOP)            p1y -= 2;
    if ((pad & PAD_DOWN) && p1y < COURT_BOT - PADDLE_H) p1y += 2;

    if (two_player) {
      /* P2 - port 1, same speed: a fair simultaneous-versus match. */
      uint8_t pad2 = pad_poll(1);
      smash2 = pad2 & PAD_A;
      if ((pad2 & PAD_UP)   && p2y > COURT_TOP)            p2y -= 2;
      if ((pad2 & PAD_DOWN) && p2y < COURT_BOT - PADDLE_H) p2y += 2;
    } else {
      /* CPU - chases the ball centre at 1px/frame (half player speed) with
       * a small dead zone. Beatable by design: steep deflections outrun it. */
      int16_t target = by + BALL_H / 2 - PADDLE_H / 2;
      if (p2y + 2 < target && p2y < COURT_BOT - PADDLE_H) p2y += 1;
      else if (p2y > target + 2 && p2y > COURT_TOP)       p2y -= 1;
    }

    /* Ball update (frozen during the post-point serve pause). */
    if (serve_timer > 0) {
      --serve_timer;
      continue;
    }
    bx += bdx;
    by += bdy;

    /* Rail bounce. */
    if (by < COURT_TOP)          { by = COURT_TOP;          bdy = -bdy; cue(0x100, 8, 4); }
    if (by + BALL_H > COURT_BOT) { by = COURT_BOT - BALL_H; bdy = -bdy; cue(0x100, 8, 4); }

    /* Paddle collisions (direction-gated so the ball can't double-hit). */
    if (bdx < 0
        && bx <= PADDLE_X1 + 8 && bx + BALL_W >= PADDLE_X1
        && by + BALL_H > p1y && by < p1y + PADDLE_H) {
      bdx = -bdx;
      bx = PADDLE_X1 + 8;
      deflect(p1y, smash);
    }
    if (bdx > 0
        && bx + BALL_W >= PADDLE_X2 && bx <= PADDLE_X2 + 8
        && by + BALL_H > p2y && by < p2y + PADDLE_H) {
      bdx = -bdx;
      bx = PADDLE_X2 - BALL_W;
      deflect(p2y, smash2);
    }

    /* Off either side → point. */
    if (bx < 4)   score_point(0);   /* past P1 → right side scores */
    if (bx > 244) score_point(1);   /* past P2 → P1 scores */
  }
}
