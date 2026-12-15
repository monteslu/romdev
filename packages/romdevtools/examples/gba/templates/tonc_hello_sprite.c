/* ── tonc_hello_sprite.c - Game Boy Advance Tonc sprite + d-pad ─────
 *
 * One 8×8 sprite driven by the d-pad. The canonical Tonc-tutorial
 * pattern (every sprite chapter in gbadev.net/tonc opens with this
 * shape).
 *
 * Hardware notes:
 *   - 4bpp sprite tiles live at $06010000-$06017FFF (32 KB)
 *   - OAM (object attribute memory) at $07000000 - 128 sprites × 8 B
 *   - Each OBJ_ATTR is 8 bytes: attr0 (Y/shape/256-col), attr1
 *     (X/affine/size), attr2 (tile/priority/palette), filler
 *   - Sprite palette at $05000200-$050003FF (256 colors)
 *
 * Tonc API used:
 *   - tile4_t / TILE4              4bpp tile bitmap type
 *   - tile_mem[4][0]               first sprite tile slot
 *   - pal_obj_mem                  sprite palette memory
 *   - REG_DISPCNT                  display control
 *   - DCNT_MODE0 | DCNT_OBJ | DCNT_OBJ_1D   tile BG + sprites + linear OAM mapping
 *   - oam_init() + obj_buffer[]    shadow OAM + flush helper
 *   - obj_set_attr / obj_set_pos   sprite attribute helpers
 *   - oam_copy()                   shadow → real OAM (via DMA)
 *   - key_poll() + key_held(KEY_*)  input
 *   - VBlankIntrWait               frame heartbeat
 */

#include <tonc.h>
#include "arcade.h"

/* A simple 8×8 sprite tile - colour 1 filled square. Each row of a
 * 4bpp tile is 4 bytes (8 pixels × 4 bits = 32 bits). All-1s = every
 * pixel uses palette index 1. */
static const u32 sprite_tile[8] = {
    0x00011000, 0x00122100, 0x00122100, 0x01111110,
    0x11122111, 0x12111121, 0x00300300, 0x00200200,
};

/* ── Backdrop tiles (4bpp) ───────────────────────────────────────────
 * Two solid-colour BG tiles so we can lay a starfield across
 * the whole BG0 map. Without a filled backdrop the screen is just the
 * black backdrop colour and one tiny sprite - which reads as "blank". */
static const u32 bg_tile1[8] = {
    0x11111111, 0x11111111, 0x11111111, 0x11111111,
    0x11111111, 0x11111111, 0x11111111, 0x11111111,
};
static const u32 bg_tile2[8] = {
    0x11111111, 0x11111111, 0x11112111, 0x11123211,
    0x11112111, 0x11111111, 0x11111111, 0x11111111,
};

/* Shadow OAM. Tonc's recommended pattern: allocate your own 128-slot
 * buffer in WRAM, mutate it freely each frame, then oam_copy to push
 * the changes to OAM hardware via DMA. */
static OBJ_ATTR obj_buffer[128];

int main(void) {
    int x = 120, y = 80;
    unsigned scroll = 0;

    /* ── Sprite tile data ─────────────────────────────────────────
     * Upload our tile into the FIRST sprite tile slot (object tile
     * area at char base 4, tile 0). tile_mem[4] is the OBJ char
     * base, [0] is the tile index. tonccpy is Tonc's VRAM-safe
     * memcpy (only does 16/32-bit writes - VRAM hates byte writes). */
    tonccpy(&tile_mem[4][0], sprite_tile, sizeof(sprite_tile));

    /* ── Sprite palette ───────────────────────────────────────────
     * pal_obj_mem[i] = colour i in the sprite palette. Index 0 is
     * always transparent for sprites; index 1 = bright cyan. */
    pal_obj_mem[1] = CLR_WHITE;
    pal_obj_mem[2] = CLR_CYAN;
    pal_obj_mem[3] = RGB15(31,13,4);

    /* ── OAM shadow init + place sprite 0 at (x, y) ───────────────
     * oam_init clears the 128-slot shadow buffer (hides every
     * sprite). Then we configure sprite 0 with:
     *   attr0: y + 8x8 shape (ATTR0_SQUARE) + regular (non-affine)
     *   attr1: x + tiny size (ATTR1_SIZE_8 = 8x8 within the square)
     *   attr2: tile 0, priority 0, palette 0
     */
    oam_init(obj_buffer, 128);

    /* ── IRQ setup ── REQUIRED for VBlankIntrWait() to work ──────
     * Without this, the BIOS halts the CPU on the first
     * VBlankIntrWait() forever (it waits for an IRQ that never
     * fires). Single most common GBA-Tonc gotcha. */
    irq_init(NULL);
    irq_add(II_VBLANK, NULL);

    /* Tiny boot chime so it's obvious sound is working from frame 1. */
    sfx_init();
    sfx_tone(1, 1700, 8);

    obj_set_attr(&obj_buffer[0],
        ATTR0_SQUARE,
        ATTR1_SIZE_8,
        ATTR2_PALBANK(0) | 0);
    obj_set_pos(&obj_buffer[0], x, y);

    /* ── Filled starfield backdrop on BG0 ─────────────────────
     * Lay a starfield across the whole 32x32 BG0 map so the
     * frame has real content behind the sprite instead of a flat black
     * backdrop (which reads as "blank"). BG tiles → char-block 0, map →
     * screen-block 28 (the OBJ tiles live in char-block 4, so there's no
     * clash). */
    pal_bg_mem[0] = CLR_BLACK;
    pal_bg_mem[1] = RGB15(2, 3, 9);   /* deep sky blue */
    pal_bg_mem[3] = RGB15(21,26,31);
    pal_bg_mem[2] = RGB15(9, 12, 19);    /* darker navy   */
    tonccpy(&tile_mem[0][1], bg_tile1, sizeof(bg_tile1));
    tonccpy(&tile_mem[0][2], bg_tile2, sizeof(bg_tile2));
    REG_BG0CNT = BG_CBB(0) | BG_SBB(28) | BG_REG_32x32 | BG_4BPP | BG_PRIO(3);
    {
        SCR_ENTRY *map = se_mem[28];
        int tx, ty;
        for (ty = 0; ty < 32; ty++)
            for (tx = 0; tx < 32; tx++)
                map[ty * 32 + tx] = SE_BUILD(1 + (((tx*13 + ty*5 + tx*ty) % 29) < 2), 0, 0, 0);
    }

    /* ── Display setup ───────────────────────────────────────────
     * DCNT_MODE0  - tiled mode (so BG0..3 are tile maps)
     * DCNT_BG0    - enable the starfield backdrop
     * DCNT_OBJ    - enable sprites
     * DCNT_OBJ_1D - linear OAM tile addressing (vs the 2D matrix
     *               layout that's almost always wrong) */
    REG_DISPCNT = DCNT_MODE0 | DCNT_BG0 | DCNT_OBJ | DCNT_OBJ_1D;

    /* ── Game loop ───────────────────────────────────────────────
     * key_poll() updates the key state - call it once per frame.
     * key_held(KEY_LEFT) etc. test current state. */
    while (1) {
        VBlankIntrWait();

        key_poll();
        scroll += key_held(KEY_A) ? 4 : 1;
        REG_BG0VOFS = -scroll;
        groove("10302050300020506050503020102030", 8);
        if (key_hit(KEY_A)) sfx_tone(1, 1825, 18);
        if (key_held(KEY_LEFT)  && x > 0)   x--;
        if (key_held(KEY_RIGHT) && x < 232) x++;
        if (key_held(KEY_UP)    && y > 0)   y--;
        if (key_held(KEY_DOWN)  && y < 152) y++;

        obj_set_pos(&obj_buffer[0], x, y);

        /* Flush all 128 OAM slots via DMA. Cheap; do it every frame. */
        oam_copy(oam_mem, obj_buffer, 128);
    }
    return 0;
}
