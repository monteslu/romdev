/* ── tonc_hello.c - Game Boy Advance libtonc starter (TTE) ──────────
 *
 * The title uses OBJ letters and the instructions use TTE on BG1.
 * BG0 carries the star tiles. Press A or B to play over the melody.
 *
 * Build the forked directory (including arcade.h and gba_sfx.c):
 *   build({output:"run",platform:"gba",path:"/path/to/project"})
 *
 * (defaults to runtime:"libtonc" - pass {runtime:"libgba"} to use
 *  devkitPro's libgba instead, or {runtime:"none"} for bare gcc.)
 *
 * The bundled libtonc runtime gives you the canonical Tonc-book API:
 *   - <tonc.h>          umbrella header
 *   - REG_DISPCNT, DCNT_MODE0, DCNT_BG0, etc. display registers
 *   - tte_init_chr4c_default()      TTE setup (4bpp char-mode text)
 *   - tte_set_pos(x, y)             cursor positioning
 *   - tte_write(str)                draw text (no format)
 *   - tte_printf(fmt, ...)          formatted output (varargs)
 *   - tonccpy / toncset             VRAM-safe memcpy/memset (16/32-bit)
 *   - REG_KEYS, KEY_A/B/SELECT/START etc.
 *   - VBlankIntrWait()              frame heartbeat
 *
 * NOTE: One omission: libtonc's `tte_iohook` (auto-routing of printf /
 *    iprintf through TTE via libsysbase) is NOT bundled - same
 *    reason as libgba's console.c. Use `tte_write` / `tte_printf`
 *    directly (which is what every Tonc tutorial actually does
 *    anyway). The Tonc book never says `iprintf` - it says
 *    `tte_printf`. Following that pattern keeps your code portable.
 */

#include "arcade.h"

/* BG0 uses a solid sky and a four-point star. */
static const u32 tile_solid1[8] = {
    0x11111111, 0x11111111, 0x11111111, 0x11111111,
    0x11111111, 0x11111111, 0x11111111, 0x11111111,
};
static const u32 tile_solid2[8] = {
    0x11111111, 0x11111111, 0x11112111, 0x11123211,
    0x11112111, 0x11111111, 0x11111111, 0x11111111,
};

int main(void) {
    /* BG0 uses char block 0 and screen block 28, clear of TTE. */
    pal_bg_mem[0] = CLR_BLACK;
    pal_bg_mem[1] = RGB15(2, 3, 9);   /* deep sky blue   */
    pal_bg_mem[3] = RGB15(21,26,31);
    pal_bg_mem[2] = RGB15(9, 12, 19);    /* darker navy     */
    tonccpy(&tile_mem[0][1], tile_solid1, sizeof(tile_solid1));
    tonccpy(&tile_mem[0][2], tile_solid2, sizeof(tile_solid2));
    REG_BG0CNT = BG_CBB(0) | BG_SBB(28) | BG_REG_32x32 | BG_4BPP | BG_PRIO(3);
    {
        SCR_ENTRY *map = se_mem[28];
        for (int ty = 0; ty < 32; ty++)
            for (int tx = 0; tx < 32; tx++)
                map[ty * 32 + tx] = SE_BUILD(1 + (((tx*13 + ty*5 + tx*ty) % 29) < 2), 0, 0, 0);
    }

    /* Initialise TTE in 4-bits-per-pixel chr-mode with the built-in
     * sys8 font. Cleanest API in the entire GBA ecosystem - one call
     * gets you a usable text terminal. We put it on BG1 (char-block 2,
     * screen-block 30) so it sits cleanly in front of the BG0 backdrop.
     *
     * NOTE: we deliberately do NOT call tte_init_con() - that lives
     * in the excluded tte_iohook.c (the libsysbase bridge). Without
     * it, printf/iprintf don't route through TTE - but `tte_write` /
     * `tte_printf` work directly without any libsysbase plumbing,
     * which is what the Tonc tutorial uses everywhere anyway. */
    tte_init_chr4c_default(1, BG_CBB(2) | BG_SBB(30));
    REG_BG1CNT |= BG_PRIO(0);          /* text in front of the backdrop */

    /* ── IRQ setup ── REQUIRED for VBlankIntrWait() to work ──────
     * Without this, the BIOS halts the CPU on the first
     * VBlankIntrWait() forever (it waits for an IRQ that never
     * fires). Single most common GBA-Tonc gotcha. */
    irq_init(NULL);
    irq_add(II_VBLANK, NULL);

    /* Set DISPCNT - turn on BG0 (the filled backdrop) and BG1 (TTE
     * text). DCNT_MODE0 is the tile-BG mode. */
    REG_DISPCNT = DCNT_MODE0 | DCNT_BG0 | DCNT_BG1 | DCNT_OBJ | DCNT_OBJ_1D;
    static OBJ_ATTR oam[128];
    oam_init(oam, 128);
    logo_load("HELLO TONC", 0x7fea, 0x6f20, 0x5ca3);
    logo_show(oam, 10, 1);
    oam_copy(oam_mem, oam, 128);
    sfx_init();

    tte_write("#{P:74,72}Built with romdev");
    tte_write("#{P:70,100}A B play notes");
    unsigned scroll = 0;

    /* Game loop. VBlankIntrWait() halts the CPU until next vblank -
     * saves battery on real hardware. */
    while (1) {
        VBlankIntrWait();
        key_poll();
        REG_BG0VOFS = ++scroll;
        groove("30506050502010503050605070302010", 9);
        if (key_hit(KEY_A)) sfx_tone(1, 1825, 24);
        if (key_hit(KEY_B)) sfx_tone(1, 1899, 24);
    }
    return 0;
}
