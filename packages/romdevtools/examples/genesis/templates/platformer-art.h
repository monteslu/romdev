/* ── GAME LOGIC (clay - reshape freely) ──────────────────────────────────────
 * Tile art. Genesis tiles are 4bpp: each u32 row = 8 pixels, one hex nibble
 * per pixel = a colour index into the tile's palette line (0 = transparent).
 * Sprites use PAL0, plane A (world) PAL1, plane B (backdrop) PAL2. */
#define T_GRASS   (TILE_USER_INDEX + 0)   /* plane A: ground surface       */
#define T_DIRT    (TILE_USER_INDEX + 1)   /* plane A: ground body          */
#define T_SLAB    (TILE_USER_INDEX + 2)   /* plane A: one-way platform     */
#define T_SKY     (TILE_USER_INDEX + 3)   /* plane B: dusk sky             */
#define T_CLOUD   (TILE_USER_INDEX + 4)   /* plane B: drifting cloud       */
#define T_PEAK    (TILE_USER_INDEX + 5)   /* plane B: mountain ridge tip   */
#define T_MOUNT   (TILE_USER_INDEX + 6)   /* plane B: mountain body        */
#define T_HUDBAND (TILE_USER_INDEX + 7)   /* plane B: flat band behind HUD */
#define T_PLAYER  (TILE_USER_INDEX + 12)   /* sprite: idle                  */
#define T_JUMP    (TILE_USER_INDEX + 16)   /* sprite: airborne              */
#define T_COIN    (TILE_USER_INDEX + 10)  /* sprite: pickup                */
#define T_SPIKE   (TILE_USER_INDEX + 11)  /* sprite: hazard                */

static const u32 tile_grass[8] = {
    0x77777777, 0x11111111, 0x11161161, 0x16661666,
    0x63666626, 0x33363223, 0x22232322, 0x22322222,
};
static const u32 tile_dirt[8] = {
    0x22232222, 0x22322223, 0x23222233, 0x33333333,
    0x22232222, 0x22322222, 0x23222232, 0x33333333,
};
static const u32 tile_slab[8] = {
    0x77777777, 0x55555555, 0x45554554, 0x64444446,
    0x03666330, 0x00300300, 0x00000000, 0x00000000,
};
static const u32 tile_sky[8] = {
    0x11111111, 0x11111111, 0x11111111, 0x11111111,
    0x11111111, 0x11111111, 0x11111111, 0x11111111,
};
static const u32 tile_cloud[8] = {
    0x11111111, 0x11222111, 0x12222221, 0x22222222,
    0x12222221, 0x11111111, 0x11111111, 0x11111111,
};
static const u32 tile_peak[8] = {
    0x11114111, 0x11144111, 0x11444311, 0x14444331,
    0x14443331, 0x44443333, 0x44344333, 0x43333333,
};
static const u32 tile_mount[8] = {
    0x33333333, 0x33333333, 0x33333333, 0x33333333,
    0x33333333, 0x33333333, 0x33333333, 0x33333333,
};
static const u32 tile_hudband[8] = {
    0x55555555, 0x55555555, 0x55555555, 0x55555555,
    0x55555555, 0x55555555, 0x55555555, 0x55555555,
};
static const u32 tile_player[32] = {
    0x00000002, 0x00000022, 0x00020442, 0x00022444,
    0x00244477, 0x00244222, 0x02442288, 0x05228887,
    0x05228887, 0x00522888, 0x00522222, 0x00554444,
    0x00052222, 0x00085555, 0x00088225, 0x00088888,
    0x20000000, 0x22000000, 0x24402000, 0x44422000,
    0x77444200, 0x22244200, 0x88224420, 0x78882250,
    0x78882250, 0x88822500, 0x22222500, 0x44445500,
    0x22225000, 0x55558000, 0x52288000, 0x88888000,
};
static const u32 tile_jump[32] = {
    0x00000002, 0x00000022, 0x00020442, 0x00022444,
    0x00244477, 0x00244222, 0x02442288, 0x75228887,
    0x45228887, 0x02522888, 0x00522222, 0x00554444,
    0x00052222, 0x00822555, 0x00888888, 0x00000000,
    0x20000000, 0x22000000, 0x24402000, 0x44422000,
    0x77444200, 0x22244200, 0x88224420, 0x78882257,
    0x78882254, 0x88822520, 0x22222500, 0x44445500,
    0x22225000, 0x55522800, 0x88888800, 0x00000000,
};
static const u32 tile_coin[8] = {
    0x00444400, 0x04744550, 0x47455455, 0x47454545,
    0x47454545, 0x04545550, 0x00444450, 0x00055500,
};
static const u32 tile_spike[8] = {
    0x00077000, 0x00076000, 0x00776000, 0x00776600,
    0x07766660, 0x07666660, 0x76688668, 0x88888888,
};
