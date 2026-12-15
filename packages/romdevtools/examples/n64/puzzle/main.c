/*
 * puzzle/main.c - GEM GROVE: a 3D Nintendo 64 falling-gem puzzle.
 *
 * Columns of three gems fall into a well. Line up three or more of one colour
 * in a row, a column or a diagonal and they shatter; whatever was resting on
 * them drops, and if that makes a new line you score a chain. The fall speeds
 * up every few clears. The game ends when the well fills to the top.
 *
 * What it shows off:
 *   - a board drawn in real 3D: each gem is three Gouraud quads (a bright
 *     bevelled face, a top and a side), set in a lit stone frame, with a
 *     camera that drifts gently so the depth reads
 *   - integer grid logic kept apart from drawing: match scan in four
 *     directions, gravity, chain scoring, a state machine for the clear effect
 *
 * Controls: LEFT/RIGHT move, A cycles the three colours, DOWN drops
 * faster, B slams the column down, Z holds or swaps once per piece.
 */
#include "n64.h"

#define GW 6
#define GH 12
#define FPS 30
#define COLOURS 5

enum { TITLE, FALL, CLEAR, SETTLE, OVER };
enum { TEX_STONE };

static const color GEM[COLOURS + 1] = { 0, RGB(232, 60, 70), RGB(70, 200, 100), RGB(70, 130, 250), RGB(250, 200, 60), RGB(200, 90, 230) };

static unsigned char grid[GH][GW];          /* 0 empty, else colour 1..COLOURS; row 0 is the top */
static unsigned char mark[GH][GW];          /* gems matched this pass */
static int held[3], swapped;
static int piece[3], next_piece[3];         /* top, middle, bottom */
static int px, py;                          /* column, row of the BOTTOM gem */
static int state, timer, fall_delay, fall_count, score, best, cleared, level, chain, chain_show;
static int clock, move_repeat, drop_lock;    /* drop_lock: DOWN must be let go after each landing */
static unsigned int prev_pad;
static texel tex[TEX_SIZE * TEX_SIZE];

static Vec3 V(fix x, fix y, fix z) { Vec3 v; v.x = x; v.y = y; v.z = z; return v; }

/* ── HARDWARE IDIOM: textures are 32x32 texel arrays painted in code at boot and uploaded once ── */
/* needs: a TEX_SIZE*TEX_SIZE texel buffer; TEXEL(r,g,b) for a colour, TEXEL_CLEAR for a hole
   (cutouts); up to TEX_SLOTS textures. Call before the first frame. */
static void make_textures(void)
{
    int x, y;
    for (y = 0; y < TEX_SIZE; y++) for (x = 0; x < TEX_SIZE; x++) {       /* dark stone blocks */
        int n = (int)(n64_rand() & 15), joint = ((y & 15) == 0 || ((x + ((y >> 4) & 1) * 8) & 15) == 0);
        tex[y * TEX_SIZE + x] = joint ? TEXEL(22, 24, 44) : TEXEL(54 + n, 58 + n, 96 + n);
    }
    n64_texture(TEX_STONE, tex);
}

/* ── GAME LOGIC (clay): rules, physics and tuning - reshape freely ── */

static void roll_next(void) { int i; for (i = 0; i < 3; i++) next_piece[i] = 1 + (int)(n64_rand() % COLOURS); }

static void new_piece(void)
{
    int i;
    for (i = 0; i < 3; i++) piece[i] = next_piece[i];
    roll_next();
    swapped=0;
    px = GW / 2; py = 2; fall_count = 0; drop_lock = 1;
    state = FALL;
    if (grid[2][px] || grid[1][px] || grid[0][px]) { if (score > best) best = score; state = OVER; }
}

static void new_game(void)
{
    int r, c;
    for (r = 0; r < GH; r++) for (c = 0; c < GW; c++) grid[r][c] = 0;
    score = 0; cleared = 0; level = 1; chain = 0; chain_show = 0; fall_delay = 16;
    held[0]=0;
    roll_next(); new_piece();
}

/* mark every run of 3+ in the four directions; returns how many gems are marked */
static int find_matches(void)
{
    static const signed char DIR[4][2] = { {0, 1}, {1, 0}, {1, 1}, {1, -1} };
    int r, c, d, n = 0;
    for (r = 0; r < GH; r++) for (c = 0; c < GW; c++) mark[r][c] = 0;
    for (r = 0; r < GH; r++) for (c = 0; c < GW; c++) {
        int col = grid[r][c];
        if (!col) continue;
        for (d = 0; d < 4; d++) {
            int len = 1, rr = r + DIR[d][0], cc = c + DIR[d][1], k;
            while (rr >= 0 && rr < GH && cc >= 0 && cc < GW && grid[rr][cc] == col) { len++; rr += DIR[d][0]; cc += DIR[d][1]; }
            if (len >= 3) for (k = 0; k < len; k++) mark[r + DIR[d][0] * k][c + DIR[d][1] * k] = 1;
        }
    }
    for (r = 0; r < GH; r++) for (c = 0; c < GW; c++) n += mark[r][c];
    return n;
}

/* let everything fall one row; returns 1 if anything moved */
static int gravity_step(void)
{
    int r, c, moved = 0;
    for (c = 0; c < GW; c++)
        for (r = GH - 1; r > 0; r--)
            if (!grid[r][c] && grid[r - 1][c]) { grid[r][c] = grid[r - 1][c]; grid[r - 1][c] = 0; moved = 1; }
    return moved;
}

static void after_landing(void)
{
    int n = find_matches();
    if (n) {
        chain++;
        n64_cue(440 + 90*chain); score += n * 10 * chain;
        cleared += n;
        level = 1 + cleared / 15;
        fall_delay = 16 - level; if (fall_delay < 3) fall_delay = 3;
        if (chain > 1) chain_show = 2 * FPS;
        state = CLEAR; timer = 10;
    } else { chain = 0; new_piece(); }
}

static void update(unsigned int pad)
{
    unsigned int edge = pad & ~prev_pad;
    int r, c;
    if (chain_show) chain_show--;
    if (state == FALL) {
        int dx = 0;
        if (pad & (PAD_LEFT | PAD_RIGHT)) {
            /* move once on the press, then repeat after a short hold */
            if ((edge & (PAD_LEFT | PAD_RIGHT)) || ++move_repeat > 5) { dx = (pad & PAD_LEFT) ? -1 : 1; if (!(edge & (PAD_LEFT | PAD_RIGHT))) move_repeat = 3; else move_repeat = 0; }
        } else move_repeat = 0;
        if (dx && px + dx >= 0 && px + dx < GW && !grid[py][px + dx]) px += dx;
        /* Swap in place. Empty hold draws from NEXT. */
        if ((edge & PAD_Z) && !swapped) {
            int empty=!held[0];
            for (c=0;c<3;c++) {
                int old=piece[c];
                piece[c]=empty?next_piece[c]:held[c];
                held[c]=old;
            }
            if (empty) roll_next();
            swapped=1;
            n64_cue(622);
        }
        if (edge & PAD_ACTION) { int t = piece[2]; n64_cue(392); piece[2] = piece[1]; piece[1] = piece[0]; piece[0] = t; }
        if (edge & PAD_ALT) {
            while (py+1<GH && !grid[py+1][px]) { py++; score++; }
            fall_count=fall_delay;
            n64_cue(196);
        }
        if (!(pad & PAD_DOWN)) drop_lock = 0;
        if (++fall_count >= ((pad & PAD_DOWN) && !drop_lock ? 1 : fall_delay)) {
            fall_count = 0;
            if (py + 1 < GH && !grid[py + 1][px]) py++;
            else {                                      /* landed: write the three gems into the grid */
                grid[py][px] = (unsigned char)piece[2]; grid[py - 1][px] = (unsigned char)piece[1]; grid[py - 2][px] = (unsigned char)piece[0];
                after_landing();
            }
        }
    } else if (state == CLEAR) {
        if (--timer <= 0) {
            for (r = 0; r < GH; r++) for (c = 0; c < GW; c++) if (mark[r][c]) { grid[r][c] = 0; mark[r][c] = 0; }
            state = SETTLE; timer = 0;
        }
    } else if (state == SETTLE) {
        if (++timer >= 2) { timer = 0; if (!gravity_step()) after_landing(); }
    }
}

/* ── HARDWARE IDIOM: frame order and surface layers ── */
/* needs: every frame goes clear -> backdrop -> solid 3D -> half-transparent 3D -> HUD ->
   n64_flip, and floors / things painted on them / blob shadows are tagged with n64_layer.
   The PS1 sorts polygons by distance (the layer nudges the sort); the N64 has a Z-buffer
   (the layer picks its decal mode). Keep both rules and the same code draws right on both. */
#define CELL FIX(1)
/* board cell (col,row) -> world: the well is centred on x = 0, row 0 at the top */
static fix cell_x(int c) { return FIX(c) - FIX(GW) / 2 + FIXF(0.5f); }
static fix cell_y(int r) { return FIX(GH - r) - FIXF(0.5f); }

/* one gem: a bevelled front face plus the top and right sides the camera can see */
static void draw_gem(fix x, fix y, fix z, int colour, fix size)
{
    color c = GEM[colour], hi = n64_mix(c, RGB(255, 255, 255), 150), lo = n64_mix(c, RGB(0, 0, 30), 130);
    color mid = n64_mix(c, RGB(255, 255, 255), 40);
    fix h = size, d = size, in = FMUL(size, FIXF(0.55f));
    n64_model(x,y,z,0);
    n64_gquad(V(-h, h, -d), V(h, h, -d), V(h, -h, -d), V(-h, -h, -d), hi, mid, lo, c);                 /* front */
    n64_gquad(V(-h, h, d), V(h, h, d), V(h, h, -d), V(-h, h, -d), mid, mid, hi, hi);                   /* top */
    n64_gquad(V(h, h, -d), V(h, h, d), V(h, -h, d), V(h, -h, -d), c, lo, lo, lo);                      /* right side */
    /* Bright and dark cuts around a raised gem. Vary the inner shape
     * by hue so even similar colours have a distinct silhouette. */
    if (colour==2 || colour==5) in=FMUL(size,FIXF(0.76f));
    n64_gquad(V(0, in, -d - FIXF(0.12f)), V(in, 0, -d - FIXF(0.12f)), V(0, -in, -d - FIXF(0.12f)), V(-in, 0, -d - FIXF(0.12f)),
              RGB(255, 255, 255), mid, c, hi);
    if (colour==3 || colour==5) {
        fix f=-d-FIXF(0.14f);
        n64_gtri(V(-in,0,f),V(in,0,f),V(0,-in,f),lo,c,hi);
    }
}

static void draw_world(void)
{
    int r, c, i;
    fix sway = FMUL(n64_sin(FIX(clock) * 2), FIXF(0.7f));          /* the camera drifts so the depth reads */
    fix half = FIX(GW) / 2;

    n64_camera(FIXF(0.9f) + sway, FIXF(6.8f), FIXF(-12.4f), 0, FIX(-1));
    n64_clear(RGB(10, 12, 30));
    n64_backdrop(0,110,RGB(111,59,155),RGB(255,176,139));
    n64_backdrop(110,240,RGB(255,176,139),RGB(73,35,105));
    n64_fog(0, 0, 0);

    /* Sunset grove. Trunks in back dissolve into the pink haze. */
    for (i=0;i<19;++i) {
        int x=(i*57)%322, w=3+i%7;
        color stem=i<10?RGB(191,105,148):RGB(87,69,119);
        n64_grect(x,0,w,240,n64_mix(stem,RGB(229,150,151),65),stem);
        for (r=0;r<5;++r) {
            int y=(r*53+i*14)%246, side=(i+r)&1 ? 1:-1;
            n64_rect(x-1,y,w+2,2,stem);
            n64_tri2d(x,y,x,y-6,x+side*22,y-14,stem);
            n64_tri2d(x,y,x,y-4,x+side*17,y+5,stem);
        }
    }
    for (i=0;i<32;++i) {
        int y=(i*43+clock)%245;
        int x=(i*113)%318+F2I(9*n64_sin(FIX(clock*2+i*31)));
        n64_tri2d(x,y,x+5,y+2,x+2,y+4,RGB(255,200,217));
    }

    /* back wall of the well: textured stone, darker toward the bottom */
    n64_model(0, 0, 0, 0);
    n64_layer(LAYER_GROUND);
    for (r = 0; r < GH / 2; r++)
        for (c = 0; c < GW / 2; c++) {
            fix x = FIX(c * 2) - half, y = FIX(r * 2);
            int a = 70 + r * 14, b = 70 + (r + 1) * 14;
            n64_tquad(TEX_STONE, V(x, y + FIX(2), FIXF(0.6f)), V(x + FIX(2), y + FIX(2), FIXF(0.6f)), V(x + FIX(2), y, FIXF(0.6f)), V(x, y, FIXF(0.6f)),
                      RGB(b, b, b), RGB(b, b, b), RGB(a, a, a), RGB(a, a, a));
        }
    n64_layer(LAYER_OBJECT);
    /* Lacquered columns with gold bands. */
    for (i=-1;i<=1;i+=2) {
        n64_model(i*(half+FIXF(0.41f)),0,0,0);
        n64_taper(FIXF(0.45f),FIXF(0.6f),FIX(GH),FIX(1),RGB(73,21,58),RGB(213,67,91));
        for (r=0;r<=GH;r+=3) {
            n64_model(i*(half+FIXF(0.41f)),FIX(r),0,0);
            n64_taper(FIXF(0.48f),FIXF(0.64f),FIXF(0.16f),FIX(1),RGB(186,96,33),RGB(255,224,125));
        }
    }
    n64_model(0,FIXF(-0.28f),0,0);
    n64_box(half+FIXF(0.86f),FIXF(0.28f),FIXF(0.7f),RGB(141,54,63));

    for (r = 0; r < GH; r++) for (c = 0; c < GW; c++) if (grid[r][c]) {
        fix size = FIXF(0.44f);
        if (mark[r][c] && state == CLEAR) size = FIXF(0.044f) * timer;            /* shrink away over 10 frames */
        draw_gem(cell_x(c), cell_y(r), 0, grid[r][c], size);
    }
    if (state == FALL) {
        int floor=py;
        while (floor+1<GH && !grid[floor+1][px]) floor++;
        if (floor>py) {
            n64_model(cell_x(px), cell_y(floor)-FIXF(0.4f), 0, 0);
            n64_box(FIXF(0.43f), FIXF(0.045f), FIXF(0.36f), RGB(112,255,234));
        }
    }
    if (state == FALL)
        for (i = 0; i < 3; i++) {
            /* slide between rows so the fall is smooth */
            fix drop = (py + 1 < GH && !grid[py + 1][px]) ? (FIX(fall_count) / fall_delay) : 0;
            if (drop > FIX(1)) drop = FIX(1);
            draw_gem(cell_x(px), cell_y(py - 2 + i) - drop, 0, piece[i], FIXF(0.44f));
        }
    /* Two ledges to the right, one for the next and one for hold. */
    n64_model(half+FIXF(3.2f),FIXF(1.5f),0,0);
    n64_taper(FIXF(0.66f),FIXF(0.7f),FIXF(0.36f),FIXF(1.32f),RGB(122,42,69),RGB(245,183,89));
    if (held[0]) for (i=0;i<3;++i)
        draw_gem(half+FIXF(3.2f),FIXF(4.35f)-FIX(i),0,held[i],FIXF(0.44f));
    n64_model(half + FIXF(3.2f), FIXF(7.2f), 0, 0); n64_box(FIXF(0.8f), FIXF(0.2f), FIXF(0.7f), RGB(245,183,89));
    for (i = 0; i < 3; i++) draw_gem(half + FIXF(3.2f), FIXF(9.9f) - FIX(i), 0, next_piece[i], FIXF(0.44f));
}

static void draw_hud(void)
{
    n64_panel(8, 8, 78, 56, RGB(16, 12, 48));
    n64_text(14, 12, "SCORE", RGB(190, 180, 255));  n64_number(14, 22, (unsigned)score, RGB(255, 255, 255));
    n64_text(14, 36, "LEVEL", RGB(190, 180, 255));  n64_number(56, 36, (unsigned)level, RGB(255, 255, 255));
    n64_text(14, 48, "BEST", RGB(190, 180, 255));   n64_number(56, 48, (unsigned)best, RGB(255, 230, 90));
    n64_panel(231,38,52,12,RGB(41,22,75));
    n64_text(245,40,"NEXT",RGB(255,247,190));
    n64_panel(231,141,52,12,RGB(41,22,75));
    n64_text(245,143,"HOLD",swapped?RGB(187,171,218):RGB(255,247,190));
    if (chain_show && chain > 1) {
        char t[8]; t[0] = 'C'; t[1] = 'H'; t[2] = 'A'; t[3] = 'I'; t[4] = 'N'; t[5] = ' '; t[6] = (char)('0' + (chain > 9 ? 9 : chain)); t[7] = 0;
        n64_text_big(8, 76, 2, t, RGB(255, 230, 90));
    }
}

/* ── GAME LOGIC (clay): the title / play / game-over state machine ── */
int main(void)
{
    n64_init();
    n64_srand(0xD809);
    make_textures();
    n64_light(FIXF(0.6f), FIX(1), FIXF(-0.8f), 120);
    new_game();
    state = TITLE; prev_pad = 0;
    {   /* a few gems on the title screen so the well is not empty */
        static const unsigned char DEMO[4][GW] = { {0,0,3,0,0,0}, {0,2,3,4,0,0}, {1,2,5,4,1,0}, {1,5,5,2,1,3} };
        int r, c;
        for (r = 0; r < 4; r++) for (c = 0; c < GW; c++) grid[GH - 4 + r][c] = DEMO[r][c];
    }
    for (;;) {
        unsigned int pad = n64_pad();
        int start = (pad & PAD_START) && !(prev_pad & PAD_START);
        clock++;
        if (state == TITLE) {
            draw_world();
            n64_logo(21,4,"GEM GROVE",RGB(255,255,233),RGB(255,148,224));
            n64_panel(54,192,212,34,RGB(10,28,54));
            n64_text(76,199,"A ROTATE    B DROP    Z HOLD",RGB(255,255,255));
            n64_text(127,213,"PRESS START",n64_mix(RGB(255,255,255),RGB(255,148,224),128+(n64_sin(FIX(n64_frame*4))>>9)));
            if (start) new_game();
        } else if (state == OVER) {
            draw_world();
            draw_hud();
            n64_panel(70, 84, 180, 70, RGB(16, 12, 48));
            n64_text_big(98, 94, 2, "WELL FULL", RGB(255, 130, 100));
            n64_text(110, 130, "PRESS START", RGB(255, 255, 255));
            if (start) new_game();
        } else {
            update(pad);
            draw_world();
            draw_hud();
        }
        /* Lead in Hz. The bass follows the first note of each bar. */
        {
            static const unsigned short song[16] = { 392, 494, 587, 740, 659, 587, 494, 0, 440, 523, 659, 0, 587, 523, 440, 370 };
            n64_music(song, 6);
        }
        prev_pad = pad;
        n64_flip();
    }
    return 0;
}
